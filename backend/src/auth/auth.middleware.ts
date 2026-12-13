import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import { ACCESS_COOKIE, verifyAccessToken } from './token.js';

// What protected routes get in res.locals.user
export type CurrentUser = { id: string; role: string };

const NOT_LOGGED_IN = 'Потрібно увійти';

// Cheap check for ordinary routes: valid access JWT, no DB query.
// A token stays valid until it expires (max 15 min), even after logout or theft detection.
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const payload = verifyAccessToken(req.cookies?.[ACCESS_COOKIE] ?? '');
  if (!payload) throw new HttpError(401, NOT_LOGGED_IN);
  res.locals.user = { id: payload.sub, role: payload.role } satisfies CurrentUser;
  next();
}

// For sensitive routes (payments, role changes, admin): one extra query.
// Rejects tokens issued before token_version was bumped and uses the role from the DB,
// so revoked sessions and role changes take effect immediately.
export async function requireFreshAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const payload = verifyAccessToken(req.cookies?.[ACCESS_COOKIE] ?? '');
  if (!payload) throw new HttpError(401, NOT_LOGGED_IN);

  const { rows } = await pool.query<{ role: string; token_version: number }>(
    'SELECT role, token_version FROM users WHERE id = $1::bigint',
    [payload.sub],
  );
  const user = rows[0];
  if (!user || user.token_version !== payload.tv) throw new HttpError(401, NOT_LOGGED_IN);

  res.locals.user = { id: payload.sub, role: user.role } satisfies CurrentUser;
  next();
}

// Use after requireAuth / requireFreshAuth: requireRole('admin')
export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = res.locals.user as CurrentUser | undefined;
    if (!user || !roles.includes(user.role)) throw new HttpError(403, 'Недостатньо прав');
    next();
  };
}
