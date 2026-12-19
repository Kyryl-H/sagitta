import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireFreshAuth, type CurrentUser } from '../auth/auth.middleware.js';
import { startSession } from '../auth/session.service.js';
import { clearAuthCookies, setAuthCookies } from '../auth/token.js';
import { HttpError } from '../utils/http-error.js';
import { fieldErrors } from '../utils/validation.js';
import { changePasswordSchema, updateProfileSchema } from './profile.schemas.js';
import {
  changePassword,
  getProfile,
  logoutEverywhere,
  updateProfileName,
} from './profile.service.js';

// Mounted at /api/profile. Any logged-in user (buyer, venue owner, admin).
// Fresh checks: after "sign out everywhere" an old token must not change anything.
export const profileRouter = Router();

// Guessing the current password through this form is as bad as through the login form
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато спроб змінити пароль. Спробуйте за 15 хвилин.' },
});

// GET /api/profile
profileRouter.get('/', requireFreshAuth, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  res.json({ profile: await getProfile(id) });
});

// PATCH /api/profile  { name }
profileRouter.patch('/', requireFreshAuth, async (req, res) => {
  const parsed = updateProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }
  const { id } = res.locals.user as CurrentUser;
  res.json({ profile: await updateProfileName(id, parsed.data.name) });
});

// POST /api/profile/password  { currentPassword, newPassword }
// Other devices are signed out; this one gets a new session right away.
profileRouter.post('/password', requireFreshAuth, passwordLimiter, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }
  const { id } = res.locals.user as CurrentUser;
  const user = await changePassword(id, parsed.data);
  setAuthCookies(res, await startSession(user, req.get('user-agent')));
  res.status(204).end();
});

// POST /api/profile/logout-all — sign out of every device, this one included
profileRouter.post('/logout-all', requireFreshAuth, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  await logoutEverywhere(id);
  clearAuthCookies(res);
  res.status(204).end();
});
