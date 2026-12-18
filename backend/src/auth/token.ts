import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import {
  ACCESS_TTL_SECONDS,
  IS_PROD,
  JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET,
  REFRESH_TTL_SECONDS,
} from '../config.js';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

// Access token: who the user is and what role, checked on every request without DB.
// tv = users.token_version at issue time: sensitive routes compare it with the DB,
// so a token issued before "log out everywhere" / theft detection stops working at once.
export type AccessPayload = {
  sub: string;
  role: string;
  tv: number;
};

// Refresh token: jti points to a row in refresh_tokens, tv = users.token_version
export type RefreshPayload = {
  sub: string;
  jti: string;
  tv: number;
};

export function signAccessToken(user: { id: string; role: string; token_version: number }): string {
  return jwt.sign({ role: user.role, tv: user.token_version }, JWT_ACCESS_SECRET, {
    subject: String(user.id),
    expiresIn: ACCESS_TTL_SECONDS,
  });
}

export function signRefreshToken(user: { id: string; token_version: number }, jti: string): string {
  return jwt.sign({ tv: user.token_version }, JWT_REFRESH_SECRET, {
    subject: String(user.id),
    jwtid: jti,
    expiresIn: REFRESH_TTL_SECONDS,
  });
}

// Both return null for expired or tampered tokens
export function verifyAccessToken(token: string): AccessPayload | null {
  try {
    // Pin the algorithm explicitly instead of relying on library defaults
    return jwt.verify(token, JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessPayload;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): RefreshPayload | null {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as RefreshPayload;
  } catch {
    return null;
  }
}

// Same options for set and clear, otherwise the browser won't remove the cookie.
// Path "/" for both: EJS pages also need them (page middleware can refresh on the server).
const cookieOptions = {
  httpOnly: true, // not readable from JS, protects tokens from XSS
  sameSite: 'lax' as const, // not sent with cross-site POST, protects from CSRF
  secure: IS_PROD, // https only on Render
  path: '/',
};

export function setAuthCookies(res: Response, tokens: { access: string; refresh: string }): void {
  res.cookie(ACCESS_COOKIE, tokens.access, { ...cookieOptions, maxAge: ACCESS_TTL_SECONDS * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refresh, {
    ...cookieOptions,
    maxAge: REFRESH_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, cookieOptions);
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
}
