import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { fieldErrors, loginSchema, registerSchema } from './auth.schemas.js';
import { loginUser, registerUser, type AuthUser } from './auth.service.js';
import { endSession, rotateSession, startSession } from './session.service.js';
import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from './token.js';
import { HttpError } from '../utils/http-error.js';

export const authRouter = Router();

// Brute-force protection: 5 login attempts per minute from one IP
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Забагато спроб входу. Спробуйте за хвилину.' },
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
authRouter.post('/login', loginLimiter, async (req, res) => {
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
