import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import { REFRESH_TTL_SECONDS } from '../config.js';
import { HttpError } from '../utils/http-error.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from './token.js';
import type { AuthUser } from './auth.service.js';

export type Tokens = { access: string; refresh: string };

// Two tabs can refresh at the same moment. If an old token comes back within
// this window we treat it as a race, not as theft.
const REUSE_GRACE_SECONDS = 10;

const SESSION_EXPIRED = 'Сесія закінчилась, увійдіть знову';

// Thrown when another request rotated the same token a moment ago (two tabs at once).
// Not theft and not a logout: the caller must keep the cookies the winner has just set.
export class RefreshRaceError extends HttpError {
  constructor() {
    super(409, 'Сесію вже оновлено, повторіть запит');
  }
}

// Saves a refresh token row and returns a fresh pair of tokens + id of the new row
async function issueTokens(
  db: PoolClient | typeof pool,
  user: AuthUser,
  userAgent?: string,
): Promise<{ tokens: Tokens; jti: string }> {
  const jti = randomUUID();
  await db.query(
    `INSERT INTO refresh_tokens (id, user_id, expires_at, user_agent)
     VALUES ($1, $2, now() + make_interval(secs => $3), $4)`,
    [jti, user.id, REFRESH_TTL_SECONDS, userAgent?.slice(0, 300) ?? null],
  );
  return {
    tokens: { access: signAccessToken(user), refresh: signRefreshToken(user, jti) },
    jti,
  };
}

// After register or login
export async function startSession(user: AuthUser, userAgent?: string): Promise<Tokens> {
  const { tokens } = await issueTokens(pool, user, userAgent);
  return tokens;
}

// POST /api/auth/refresh: old refresh token is revoked, a new pair is issued (rotation)
export async function rotateSession(
  refreshToken: string | undefined,
  userAgent?: string,
): Promise<Tokens> {
  const payload = refreshToken ? verifyRefreshToken(refreshToken) : null;
  if (!payload) throw new HttpError(401, SESSION_EXPIRED);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR UPDATE: two parallel refreshes with the same token wait for each other
    const { rows } = await client.query(
      `SELECT rt.revoked_at,
              rt.replaced_by,
              rt.revoked_at > now() - make_interval(secs => $2) AS recently_revoked,
              rt.expires_at < now() AS expired,
              u.id, u.name, u.phone, u.role, u.token_version
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
        WHERE rt.id = $1 AND rt.user_id = $3::bigint
        FOR UPDATE OF rt`,
      [payload.jti, REUSE_GRACE_SECONDS, payload.sub],
    );
    const row = rows[0];

    if (!row || row.expired || row.token_version !== payload.tv) {
      await client.query('ROLLBACK');
      throw new HttpError(401, SESSION_EXPIRED);
    }

    if (row.revoked_at) {
      // Revoked without a successor = logout (or an earlier theft reaction): the session
      // is simply over. Mass revoke here would let one stale cookie log out every device.
      if (!row.replaced_by) {
        await client.query('ROLLBACK');
        throw new HttpError(401, SESSION_EXPIRED);
      }
      // Rotated a moment ago: parallel refresh from another tab
      if (row.recently_revoked) {
        await client.query('ROLLBACK');
        throw new RefreshRaceError();
      }
      // Rotated long ago and used again -> someone copied it.
      // Kill every session of this user, the real owner will just log in again.
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [row.id],
      );
      await client.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [
        row.id,
      ]);
      await client.query('COMMIT');
      throw new HttpError(401, SESSION_EXPIRED);
    }

    const user: AuthUser = {
      id: row.id,
      name: row.name,
      phone: row.phone,
      role: row.role,
      token_version: row.token_version,
    };
    const { tokens, jti: newJti } = await issueTokens(client, user, userAgent);

    await client.query(
      'UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1',
      [payload.jti, newJti],
    );
    await client.query('COMMIT');
    return tokens;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// POST /api/auth/logout: revoke only this device's session
export async function endSession(refreshToken: string | undefined): Promise<void> {
  const payload = refreshToken ? verifyRefreshToken(refreshToken) : null;
  if (!payload) return;
  await pool.query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
    [payload.jti],
  );
}
