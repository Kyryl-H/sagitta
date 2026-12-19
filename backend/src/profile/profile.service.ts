import argon2 from 'argon2';
import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import { withHashSlot } from '../utils/hash-limiter.js';
import type { AuthUser } from '../auth/auth.service.js';
import type { ChangePasswordInput } from './profile.schemas.js';

type ProfileRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  role: string;
  has_password: boolean;
  has_google: boolean;
  created_at: Date;
};

const PROFILE_FIELDS = `id, name, phone, email, role,
  password_hash IS NOT NULL AS has_password, google_sub IS NOT NULL AS has_google, created_at`;

function toProfileDto(row: ProfileRow) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    role: row.role,
    // What the profile page can offer: change password only with one, "signed in with Google"
    hasPassword: row.has_password,
    hasGoogle: row.has_google,
    createdAt: row.created_at,
  };
}

export async function getProfile(userId: string) {
  const { rows } = await pool.query<ProfileRow>(
    `SELECT ${PROFILE_FIELDS} FROM users WHERE id = $1::bigint`,
    [userId],
  );
  if (!rows[0]) throw new HttpError(401, 'Потрібно увійти');
  return toProfileDto(rows[0]);
}

export async function updateProfileName(userId: string, name: string) {
  const { rows } = await pool.query<ProfileRow>(
    `UPDATE users SET name = $2 WHERE id = $1::bigint RETURNING ${PROFILE_FIELDS}`,
    [userId, name],
  );
  if (!rows[0]) throw new HttpError(401, 'Потрібно увійти');
  return toProfileDto(rows[0]);
}

// Ends every session of the user: refresh tokens revoked, access tokens stop passing
// fresh checks at once (token_version) and expire within 15 minutes everywhere else
async function revokeAllSessions(client: { query: typeof pool.query }, userId: string) {
  await client.query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1::bigint AND revoked_at IS NULL',
    [userId],
  );
}

// Changes the password and signs out every other device.
// Returns the user with the new token_version, so the caller starts a new session here.
export async function changePassword(
  userId: string,
  input: ChangePasswordInput,
): Promise<AuthUser> {
  const { rows } = await pool.query<{ password_hash: string | null }>(
    'SELECT password_hash FROM users WHERE id = $1::bigint',
    [userId],
  );
  if (!rows[0]) throw new HttpError(401, 'Потрібно увійти');

  const hash = rows[0].password_hash;
  if (!hash) {
    throw new HttpError(409, 'У цього акаунта немає пароля: ви входите через Google');
  }

  const ok = await withHashSlot(() => argon2.verify(hash, input.currentPassword));
  if (!ok) {
    throw new HttpError(400, 'Перевірте поля форми', {
      currentPassword: 'Неправильний поточний пароль',
    });
  }

  const newHash = await withHashSlot(() => argon2.hash(input.newPassword));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: updated } = await client.query<AuthUser>(
      `UPDATE users SET password_hash = $2, token_version = token_version + 1
        WHERE id = $1::bigint
        RETURNING id, name, phone, role, token_version`,
      [userId, newHash],
    );
    await revokeAllSessions(client, userId);
    await client.query('COMMIT');
    return updated[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// "Sign out of all devices", this one included
export async function logoutEverywhere(userId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1::bigint', [
      userId,
    ]);
    await revokeAllSessions(client, userId);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
