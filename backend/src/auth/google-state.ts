import { createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

// Pure helpers for "Sign in with Google" (no DB, no config): easy to unit test.

export type GoogleIntent = 'login' | 'register';
export type GoogleRole = 'buyer' | 'venue';

// What we remember between sending the user to Google and the callback.
// Kept in a short-lived signed cookie, so nothing is stored on the server.
export type OAuthState = {
  state: string; // CSRF protection: must come back in the callback URL
  nonce: string; // must come back inside the ID token (replay protection)
  verifier: string; // PKCE code_verifier: only we can exchange the code
  intent: GoogleIntent;
  role: GoogleRole;
  next: string | null;
};

export const OAUTH_STATE_TTL_SECONDS = 10 * 60;

// A separate key derived from the refresh secret: a state cookie can never pass
// as an access or refresh token, and no new secret has to be configured
export function deriveStateKey(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, '', 'izhyk-google-oauth-state', 32));
}

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

// PKCE S256: challenge = base64url(sha256(verifier))
export function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function signOAuthState(state: OAuthState, key: Buffer): string {
  return jwt.sign(state, key, {
    algorithm: 'HS256',
    audience: 'google-oauth-state',
    expiresIn: OAUTH_STATE_TTL_SECONDS,
  });
}

// null for a missing, expired or tampered cookie
export function verifyOAuthState(token: unknown, key: Buffer): OAuthState | null {
  if (typeof token !== 'string' || !token) return null;
  try {
    const payload = jwt.verify(token, key, {
      algorithms: ['HS256'],
      audience: 'google-oauth-state',
    }) as Partial<OAuthState>;
    if (
      typeof payload.state !== 'string' ||
      typeof payload.nonce !== 'string' ||
      typeof payload.verifier !== 'string' ||
      (payload.intent !== 'login' && payload.intent !== 'register') ||
      (payload.role !== 'buyer' && payload.role !== 'venue')
    ) {
      return null;
    }
    return {
      state: payload.state,
      nonce: payload.nonce,
      verifier: payload.verifier,
      intent: payload.intent,
      role: payload.role,
      next: typeof payload.next === 'string' ? payload.next : null,
    };
  } catch {
    return null;
  }
}

// Constant-time comparison for the state from the URL
export function sameToken(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Name for a new account: Google name, else given name, else the part of the email before @.
// Control characters removed and cut to 100 characters (users_name_chk).
export function googleDisplayName(profile: {
  name?: string;
  given_name?: string;
  email?: string;
}): string {
  const candidates = [profile.name, profile.given_name, profile.email?.split('@')[0]];
  for (const candidate of candidates) {
    const clean = (candidate ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (clean) return clean.slice(0, 100);
  }
  return 'Користувач';
}

// Where the auth page shows the error after a failed Google sign-in
export function googleErrorPath(
  intent: GoogleIntent,
  role: GoogleRole,
  code: string,
  next: string | null,
): string {
  const page = intent === 'login' ? '/login' : role === 'venue' ? '/register/venue' : '/register';
  const params = new URLSearchParams({ google_error: code });
  if (next) params.set('next', next);
  return `${page}?${params.toString()}`;
}
