import argon2 from 'argon2';
import { pool } from '../db/pool.js';
import { TERMS_VERSION } from '../config.js';
import { HttpError } from '../utils/http-error.js';
import { withHashSlot } from '../utils/hash-limiter.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';

export type AuthUser = {
  id: string; // bigint comes from pg as string
  name: string;
  phone: string;
  role: string;
  token_version: number;
};

const USER_FIELDS = 'id, name, phone, role, token_version';

// Hash used when the phone is not found, so a wrong phone takes as long as a wrong password
// (otherwise response time tells an attacker which numbers are registered)
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = argon2.hash('not-a-real-password');
  return dummyHash;
}

export async function registerUser(input: RegisterInput): Promise<AuthUser> {
  const passwordHash = await withHashSlot(() => argon2.hash(input.password));

  try {
    const { rows } = await pool.query<AuthUser>(
      `INSERT INTO users (phone, password_hash, role, name, terms_accepted_at, terms_version)
       VALUES ($1, $2, $3, $4, now(), $5)
       RETURNING ${USER_FIELDS}`,
      [input.phone, passwordHash, input.role, input.name, TERMS_VERSION],
    );
    return rows[0];
  } catch (err) {
    // 23505 = unique_violation (users_phone_uq)
    if (err.code === '23505') {
      throw new HttpError(409, 'Цей номер уже зареєстровано', {
        phone: 'Цей номер уже зареєстровано',
      });
    }
    throw err;
  }
}

export async function loginUser(input: LoginInput): Promise<AuthUser> {
  const { rows } = await pool.query<AuthUser & { password_hash: string }>(
    `SELECT ${USER_FIELDS}, password_hash FROM users WHERE phone = $1`,
    [input.phone],
  );
  const user = rows[0];

  const hash = user ? user.password_hash : await getDummyHash();
  const passwordOk = await withHashSlot(() => argon2.verify(hash, input.password));

  // Same message for wrong phone and wrong password on purpose
  if (!user || !passwordOk) {
    throw new HttpError(401, 'Невірний телефон або пароль');
  }

  const { password_hash, ...safeUser } = user;
  return safeUser;
}
