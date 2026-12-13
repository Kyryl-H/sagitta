// Settings that come from .env. Fail fast on startup if something required is missing.

const required = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
for (const name of required) {
  if (!process.env[name]) {
    throw new Error(`${name} is not set in .env`);
  }
}

// Two different secrets: a leaked access secret can't be used to forge refresh tokens
export const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET;
export const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
export const IS_PROD = process.env.NODE_ENV === 'production';

// Access token is short: if it gets stolen, it stops working soon
export const ACCESS_TTL_SECONDS = 15 * 60;
// Refresh token keeps the user logged in for a week
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

// Bump this when terms/privacy policy text changes
export const TERMS_VERSION = '2026-12';
