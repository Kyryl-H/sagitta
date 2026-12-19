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

// How many proxies sit in front of the app. Only these may set X-Forwarded-For,
// otherwise a client can fake its IP and dodge rate limits.
// Locally there is no proxy, so the header is ignored. On Render: 1 (override with TRUST_PROXY).
export const TRUST_PROXY_HOPS = process.env.TRUST_PROXY
  ? Number(process.env.TRUST_PROXY)
  : IS_PROD
    ? 1
    : 0;
if (!Number.isInteger(TRUST_PROXY_HOPS) || TRUST_PROXY_HOPS < 0) {
  throw new Error('TRUST_PROXY must be a non-negative integer');
}

// Public address of the site, for absolute links in pages (og:image, og:url, canonical).
// Required in production; locally defaults to the dev server.
const publicUrl = process.env.PUBLIC_URL?.trim() || (IS_PROD ? '' : 'http://localhost:3000');
if (!/^https?:\/\/[^/\s]+/.test(publicUrl)) {
  throw new Error('PUBLIC_URL must be set to the site address, e.g. https://example.com');
}
export const SITE_URL = publicUrl.replace(/\/+$/, '');

// Access token is short: if it gets stolen, it stops working soon
export const ACCESS_TTL_SECONDS = 15 * 60;
// Refresh token keeps the user logged in for a week
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

// Bump this when terms/privacy policy text changes
export const TERMS_VERSION = '2026-12';

// Sign in with Google (Google Auth Platform -> Clients). Optional: without the keys
// the "Continue with Google" button is hidden and /api/auth/google answers with an error.
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
export const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
export const GOOGLE_AUTH_ENABLED = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
// Must be listed in the client's "Authorized redirect URIs" exactly like this
export const GOOGLE_REDIRECT_URI = `${SITE_URL}/api/auth/google/callback`;

// Online payment, WayForPay. Test mode uses the public test merchant from the WayForPay docs
// (account test_merch_n1); its secret is public too, so it lives in .env like a real one would.
// Without both values booking answers 503 "Оплата тимчасово недоступна".
export const WAYFORPAY_MERCHANT_ACCOUNT = process.env.WAYFORPAY_MERCHANT_ACCOUNT?.trim() ?? '';
export const WAYFORPAY_SECRET_KEY = process.env.WAYFORPAY_SECRET_KEY?.trim() ?? '';
export const PAYMENTS_ENABLED = Boolean(WAYFORPAY_MERCHANT_ACCOUNT && WAYFORPAY_SECRET_KEY);
// Domain the merchant works on (part of the signed payment form)
export const WAYFORPAY_DOMAIN = new URL(SITE_URL).host;
