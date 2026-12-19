import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import { parseIdParam } from '../utils/validation.js';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearAuthCookies,
  setAuthCookies,
  verifyAccessToken,
} from './token.js';
import { RefreshRaceError, rotateSession } from './session.service.js';

// What API routes get in res.locals.user (tv = token_version from the access token)
export type CurrentUser = { id: string; role: string; tv: number };

// What EJS pages get in res.locals.user (null for guests)
export type PageUser = { id: string; name: string; phone: string | null; role: string };

export type VenueMemberRole = 'owner' | 'manager' | 'staff';
export type VenueStatus = 'pending' | 'verified' | 'rejected' | 'archived';

// What venue routes get in res.locals.venue
export type CurrentVenue = {
  id: string;
  memberRole: VenueMemberRole | 'admin';
  status: VenueStatus;
};

const NOT_LOGGED_IN = 'Потрібно увійти';
const FORBIDDEN = 'Недостатньо прав';
const VENUE_NOT_FOUND = 'Заклад не знайдено';

function readAccessToken(req: Request) {
  return verifyAccessToken(req.cookies?.[ACCESS_COOKIE] ?? '');
}

// =====================================================================
// API middleware (JSON answers, the frontend handles 401 via /refresh)
// =====================================================================

// Cheap check for ordinary routes: valid access JWT, no DB query.
// A token stays valid until it expires (max 15 min), even after logout or theft detection.
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const payload = readAccessToken(req);
  if (!payload) throw new HttpError(401, NOT_LOGGED_IN);
  res.locals.user = { id: payload.sub, role: payload.role, tv: payload.tv } satisfies CurrentUser;
  next();
}

// Checks the access token against the DB: rejects tokens issued before token_version
// was bumped and takes the role from the DB, so revoked sessions and role changes apply at once
async function loadFreshUser(req: Request): Promise<CurrentUser> {
  const payload = readAccessToken(req);
  if (!payload) throw new HttpError(401, NOT_LOGGED_IN);

  const { rows } = await pool.query<{ role: string; token_version: number }>(
    'SELECT role, token_version FROM users WHERE id = $1::bigint',
    [payload.sub],
  );
  const user = rows[0];
  if (!user || user.token_version !== payload.tv) throw new HttpError(401, NOT_LOGGED_IN);

  return { id: payload.sub, role: user.role, tv: payload.tv };
}

// For sensitive routes (payments, role changes): one extra query
export async function requireFreshAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  res.locals.user = await loadFreshUser(req);
  next();
}

// Fresh check + role from the DB: requireFreshRole('admin') for the admin panel
export function requireFreshRole(...roles: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = await loadFreshUser(req);
    if (!roles.includes(user.role)) throw new HttpError(403, FORBIDDEN);
    res.locals.user = user;
    next();
  };
}

// Logged in AND has one of the roles: requireApiRole('venue'), requireApiRole('admin')
export function requireApiRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const payload = readAccessToken(req);
    if (!payload) throw new HttpError(401, NOT_LOGGED_IN);
    if (!roles.includes(payload.role)) throw new HttpError(403, FORBIDDEN);
    res.locals.user = { id: payload.sub, role: payload.role, tv: payload.tv } satisfies CurrentUser;
    next();
  };
}

// For routes with :venueId, after requireAuth / requireApiRole.
// Passes only members of this venue and admins (admin role is re-checked in the DB).
// venueAccess() = any member, venueAccess('owner') = only the owner, etc.
// Puts { id, memberRole, status } into res.locals.venue.
export function venueAccess(...memberRoles: VenueMemberRole[]) {
  const allowed: VenueMemberRole[] = memberRoles.length
    ? memberRoles
    : ['owner', 'manager', 'staff'];

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = res.locals.user as CurrentUser | undefined;
    if (!user) throw new HttpError(401, NOT_LOGGED_IN);

    const venueId = parseIdParam(req.params.venueId, VENUE_NOT_FOUND);

    // One query: the user's current role/token_version, the venue and the membership
    const { rows } = await pool.query<{
      user_role: string;
      token_version: number;
      status: VenueStatus | null;
      member_role: VenueMemberRole | null;
    }>(
      `SELECT u.role AS user_role, u.token_version, v.status, m.role AS member_role
         FROM users u
         LEFT JOIN venues v ON v.id = $1::bigint
         LEFT JOIN venue_members m ON m.venue_id = v.id AND m.user_id = u.id
        WHERE u.id = $2::bigint`,
      [venueId, user.id],
    );
    const row = rows[0];
    if (!row) throw new HttpError(401, NOT_LOGGED_IN);

    // Admin by the JWT: trust it only if the DB agrees (like requireFreshAuth),
    // a demoted admin is treated as a regular user right away
    if (user.role === 'admin') {
      if (row.token_version !== user.tv) throw new HttpError(401, NOT_LOGGED_IN);
      if (row.user_role === 'admin') {
        if (!row.status) throw new HttpError(404, VENUE_NOT_FOUND);
        res.locals.venue = {
          id: venueId,
          memberRole: 'admin',
          status: row.status,
        } satisfies CurrentVenue;
        next();
        return;
      }
    }

    // Same answer for "no such venue" and "not your venue": don't reveal other venues' ids
    if (!row.status || !row.member_role) throw new HttpError(404, VENUE_NOT_FOUND);
    if (!allowed.includes(row.member_role)) throw new HttpError(403, FORBIDDEN);

    res.locals.venue = {
      id: venueId,
      memberRole: row.member_role,
      status: row.status,
    } satisfies CurrentVenue;
    next();
  };
}

// =====================================================================
// Page middleware (EJS): redirects instead of JSON, refreshes on the server
// =====================================================================

type PageAuth = { user: PageUser | null; retry: boolean };

// Finds the user for a page. An expired access token is renewed here with the
// refresh token, so the user doesn't get kicked to /login every 15 minutes.
async function resolvePageUser(req: Request, res: Response): Promise<PageAuth> {
  let payload = readAccessToken(req);

  if (!payload && req.cookies?.[REFRESH_COOKIE]) {
    try {
      const tokens = await rotateSession(req.cookies[REFRESH_COOKIE], req.get('user-agent'));
      setAuthCookies(res, tokens);
      payload = verifyAccessToken(tokens.access);
    } catch (err) {
      // Another tab refreshed a moment ago: its cookies are already set, just reload
      if (err instanceof RefreshRaceError) return { user: null, retry: true };
      // Session is over or the token was stolen: continue as a guest
      if (err instanceof HttpError && err.status === 401) {
        clearAuthCookies(res);
        return { user: null, retry: false };
      }
      throw err;
    }
  }

  if (!payload) return { user: null, retry: false };

  // Pages need the name for the header anyway, so this query also checks token_version
  const { rows } = await pool.query<PageUser & { token_version: number }>(
    'SELECT id, name, phone, role, token_version FROM users WHERE id = $1::bigint',
    [payload.sub],
  );
  const row = rows[0];

  // Account is gone or "log out everywhere" happened after the token was issued
  if (!row || row.token_version !== payload.tv) {
    clearAuthCookies(res);
    return { user: null, retry: false };
  }

  return { user: { id: row.id, name: row.name, phone: row.phone, role: row.role }, retry: false };
}

// Only relative paths inside our site, so ?next= can't send users to another domain
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

// For public pages (home, catalog, offer): guests see the page, logged-in users see more.
// Templates always get `user` (PageUser or null).
export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { user, retry } = await resolvePageUser(req, res);
  if (retry && req.method === 'GET') {
    res.redirect(req.originalUrl);
    return;
  }
  res.locals.user = user;
  next();
}

// For private pages: requirePageRole() = any logged-in user,
// requirePageRole('venue') = venue owners only. Guests go to /login?next=<this page>.
export function requirePageRole(...roles: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const { user, retry } = await resolvePageUser(req, res);
    if (retry && req.method === 'GET') {
      res.redirect(req.originalUrl);
      return;
    }
    if (!user) {
      res.redirect(`/login?next=${encodeURIComponent(safeNextPath(req.originalUrl))}`);
      return;
    }
    // Pages: a user with the wrong role just goes home instead of seeing a JSON error
    if (roles.length && !roles.includes(user.role)) {
      res.redirect('/');
      return;
    }

    res.locals.user = user;
    next();
  };
}
