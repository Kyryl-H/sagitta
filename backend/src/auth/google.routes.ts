import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import {
  GOOGLE_AUTH_ENABLED,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  IS_PROD,
  JWT_REFRESH_SECRET,
} from '../config.js';
import { HttpError } from '../utils/http-error.js';
import { safeNextPath } from './auth.middleware.js';
import { createGoogleUser, findUserByGoogleSub, type AuthUser } from './auth.service.js';
import { startSession } from './session.service.js';
import { setAuthCookies } from './token.js';
import {
  OAUTH_STATE_TTL_SECONDS,
  codeChallenge,
  deriveStateKey,
  googleDisplayName,
  googleErrorPath,
  randomToken,
  sameToken,
  signOAuthState,
  verifyOAuthState,
  type GoogleIntent,
  type GoogleRole,
  type OAuthState,
} from './google-state.js';

// Mounted at /api/auth/google.
// GET /api/auth/google?intent=login|register&role=buyer|venue&next=/path&terms=1 -> Google
// GET /api/auth/google/callback -> our session cookies -> back to the site
export const googleRouter = Router();

const STATE_COOKIE = 'google_oauth';
const STATE_KEY = deriveStateKey(JWT_REFRESH_SECRET);
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

// The cookie is only needed by the callback; lax: it must survive the top-level redirect from Google
const stateCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: IS_PROD,
  path: '/api/auth/google',
};

const googleLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Забагато спроб входу. Спробуйте за хвилину.' },
});

let client: OAuth2Client | null = null;
function googleClient(): OAuth2Client {
  client ??= new OAuth2Client({
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    redirectUri: GOOGLE_REDIRECT_URI,
  });
  return client;
}

function readIntent(value: unknown): GoogleIntent {
  return value === 'register' ? 'register' : 'login';
}

function readRole(value: unknown): GoogleRole {
  return value === 'venue' ? 'venue' : 'buyer';
}

// Only paths inside the site (same rules as for ?next= on the login page)
function readNext(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const next = safeNextPath(value);
  return next === '/' && value !== '/' ? null : next;
}

function homeFor(user: AuthUser): string {
  return user.role === 'venue' ? '/venue' : '/';
}

// Step 1: send the user to Google's account chooser
googleRouter.get('/', googleLimiter, (req, res) => {
  const intent = readIntent(req.query.intent);
  const role = readRole(req.query.role);
  const next = readNext(req.query.next);

  if (!GOOGLE_AUTH_ENABLED) {
    res.redirect(googleErrorPath(intent, role, 'unavailable', next));
    return;
  }
  // A new account needs accepted terms: the checkbox on the registration form
  if (intent === 'register' && req.query.terms !== '1') {
    res.redirect(googleErrorPath(intent, role, 'terms', next));
    return;
  }

  const state: OAuthState = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(),
    intent,
    role,
    next,
  };
  res.cookie(STATE_COOKIE, signOAuthState(state, STATE_KEY), {
    ...stateCookieOptions,
    maxAge: OAUTH_STATE_TTL_SECONDS * 1000,
  });

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state: state.state,
    nonce: state.nonce,
    code_challenge: codeChallenge(state.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  res.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`);
});

type GoogleProfile = {
  sub: string;
  email: string;
  name: string;
};

// Code -> tokens (with the PKCE verifier) -> ID token checked by Google's public keys
async function fetchGoogleProfile(code: string, saved: OAuthState): Promise<GoogleProfile> {
  const { tokens } = await googleClient().getToken({
    code,
    codeVerifier: saved.verifier,
    redirect_uri: GOOGLE_REDIRECT_URI,
  });
  if (!tokens.id_token) throw new Error('Google returned no ID token');

  const ticket = await googleClient().verifyIdToken({
    idToken: tokens.id_token,
    audience: GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();
  if (!payload?.sub) throw new Error('ID token without sub');
  if (!payload.nonce || !sameToken(payload.nonce, saved.nonce)) {
    throw new Error('ID token nonce mismatch');
  }
  // Only addresses Google has confirmed: otherwise anyone could claim someone else's email
  if (!payload.email || payload.email_verified !== true) {
    throw new HttpError(403, 'unverified_email');
  }
  return { sub: payload.sub, email: payload.email.toLowerCase(), name: googleDisplayName(payload) };
}

function failTo(res: Response, saved: Pick<OAuthState, 'intent' | 'role' | 'next'>, code: string) {
  res.redirect(googleErrorPath(saved.intent, saved.role, code, saved.next));
}

// Step 2: Google sends the user back here
googleRouter.get('/callback', googleLimiter, async (req: Request, res: Response) => {
  const saved = verifyOAuthState(req.cookies?.[STATE_COOKIE], STATE_KEY);
  // One use only, whatever happens next
  res.clearCookie(STATE_COOKIE, stateCookieOptions);

  if (!saved) {
    failTo(res, { intent: 'login', role: 'buyer', next: null }, 'expired');
    return;
  }
  if (!sameToken(req.query.state, saved.state)) {
    failTo(res, saved, 'expired');
    return;
  }
  // The user pressed "Cancel" on Google's screen (or Google refused)
  if (req.query.error) {
    failTo(res, saved, req.query.error === 'access_denied' ? 'cancelled' : 'failed');
    return;
  }
  if (typeof req.query.code !== 'string' || !req.query.code) {
    failTo(res, saved, 'failed');
    return;
  }

  let profile: GoogleProfile;
  try {
    profile = await fetchGoogleProfile(req.query.code, saved);
  } catch (err) {
    if (err instanceof HttpError) {
      failTo(res, saved, err.message);
      return;
    }
    console.error('Google sign-in failed:', err?.message);
    failTo(res, saved, 'failed');
    return;
  }

  let user = await findUserByGoogleSub(profile.sub);
  let isNew = false;
  if (!user) {
    // Logging in with a Google account we don't know: the user picks a role and accepts terms first
    if (saved.intent === 'login') {
      failTo(res, { ...saved, intent: 'register' }, 'no_account');
      return;
    }
    try {
      user = await createGoogleUser({
        googleSub: profile.sub,
        email: profile.email,
        name: profile.name,
        role: saved.role,
      });
      isNew = true;
    } catch (err) {
      if (err instanceof HttpError) {
        failTo(res, saved, err.message);
        return;
      }
      throw err;
    }
  }

  setAuthCookies(res, await startSession(user, req.get('user-agent')));

  // A new venue owner creates the venue first, like after the usual registration
  if (isNew && user.role === 'venue') {
    res.redirect('/venue/onboarding');
    return;
  }
  res.redirect(saved.next ?? homeFor(user));
});
