import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { loginSchema, registerSchema } from './auth.schemas.js';
import { loginUser, registerUser, type AuthUser } from './auth.service.js';
import { RefreshRaceError, endSession, rotateSession, startSession } from './session.service.js';
import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from './token.js';
import { HttpError } from '../utils/http-error.js';
import { pool } from '../db/pool.js';
import { normalizePhone } from '../utils/phone.js';
import { fieldErrors } from '../utils/validation.js';
import { requireFreshAuth, type CurrentUser } from './auth.middleware.js';
import { googleRouter } from './google.routes.js';

export const authRouter = Router();

// Brute-force protection: 5 login attempts per minute from one IP
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Забагато спроб входу. Спробуйте за хвилину.' },
});

// Brute-force protection per account: failed logins for one phone from any number of IPs.
// Successful logins don't count, so the owner who remembers the password is not blocked.
const loginPhoneLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `phone:${normalizePhone(String(req.body?.phone ?? '')) ?? 'invalid'}`,
  message: { error: 'Забагато невдалих спроб для цього номера. Спробуйте за 15 хвилин.' },
});

// Stops mass account creation from one IP
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Забагато реєстрацій. Спробуйте пізніше.' },
});

// Refresh is called automatically by the frontend, so the limit is softer
const refreshLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Забагато запитів. Спробуйте за хвилину.' },
});

// Only what the frontend needs, never password_hash or token_version
function publicUser(user: AuthUser) {
  return { id: user.id, name: user.name, phone: user.phone, role: user.role };
}

function userAgent(req: Request): string | undefined {
  return req.get('user-agent');
}

// POST /api/auth/register  { name, phone, password, role?, termsAccepted }
authRouter.post('/register', registerLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }

  const user = await registerUser(parsed.data);
  setAuthCookies(res, await startSession(user, userAgent(req)));
  res.status(201).json({ user: publicUser(user) });
});

// POST /api/auth/login  { phone, password }
authRouter.post('/login', loginLimiter, loginPhoneLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }

  const user = await loginUser(parsed.data);
  setAuthCookies(res, await startSession(user, userAgent(req)));
  res.json({ user: publicUser(user) });
});

// POST /api/auth/refresh — frontend calls it when an API request returns 401
authRouter.post('/refresh', refreshLimiter, async (req, res) => {
  try {
    const tokens = await rotateSession(req.cookies?.[REFRESH_COOKIE], userAgent(req));
    setAuthCookies(res, tokens);
    res.status(204).end();
  } catch (err) {
    // Another tab has just rotated this token: its response already set fresh cookies,
    // clearing them here would log the user out. Frontend should just retry its request.
    if (err instanceof RefreshRaceError) throw err;
    // Bad or stolen refresh token: drop cookies so the browser stops sending them
    clearAuthCookies(res);
    throw err;
  }
});

// POST /api/auth/logout — revokes this session and removes cookies, safe to call twice
authRouter.post('/logout', async (req, res) => {
  await endSession(req.cookies?.[REFRESH_COOKIE]);
  clearAuthCookies(res);
  res.status(204).end();
});

// GET /api/auth/me — current user; fresh check, so a revoked session gets 401 at once
authRouter.get('/me', requireFreshAuth, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  const { rows } = await pool.query<AuthUser>(
    'SELECT id, name, phone, role, token_version FROM users WHERE id = $1::bigint',
    [id],
  );
  if (!rows[0]) throw new HttpError(401, 'Потрібно увійти');
  res.json({ user: publicUser(rows[0]) });
});

// /api/auth/google — sign in with Google (google.routes.ts)
authRouter.use('/google', googleRouter);
