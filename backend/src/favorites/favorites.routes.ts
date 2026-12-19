import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireApiRole, type CurrentUser } from '../auth/auth.middleware.js';
import { parseIdParam } from '../utils/validation.js';
import {
  addFavorite,
  listFavoriteIds,
  listFavorites,
  removeFavorite,
} from './favorites.service.js';

// Mounted at /api/favorites. Favorites are for buyers: venues and admins have no such list.
export const favoritesRouter = Router();

const buyer = requireApiRole('buyer');

// A heart can be clicked fast, but not thousands of times
const toggleLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато змін в обраному. Спробуйте за хвилину.' },
});

// GET /api/favorites — favorite venues with up to 3 offers each (those ending soonest)
favoritesRouter.get('/', buyer, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  res.json({ venues: await listFavorites(id) });
});

// GET /api/favorites/ids — { venueIds } to fill the hearts on a page
favoritesRouter.get('/ids', buyer, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  res.json({ venueIds: await listFavoriteIds(id) });
});

// PUT /api/favorites/:venueId — add (safe to repeat)
favoritesRouter.put('/:venueId', buyer, toggleLimiter, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  await addFavorite(id, parseIdParam(req.params.venueId, 'Заклад не знайдено'));
  res.status(204).end();
});

// DELETE /api/favorites/:venueId — remove (safe to repeat)
favoritesRouter.delete('/:venueId', buyer, toggleLimiter, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  await removeFavorite(id, parseIdParam(req.params.venueId, 'Заклад не знайдено'));
  res.status(204).end();
});
