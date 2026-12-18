import { Router } from 'express';
import {
  requireApiRole,
  venueAccess,
  type CurrentUser,
  type CurrentVenue,
} from '../auth/auth.middleware.js';
import { HttpError } from '../utils/http-error.js';
import { fieldErrors } from '../utils/validation.js';
import { createVenueSchema } from './venue.schemas.js';
import { createVenue, getVenue, listMyVenues } from './venue.service.js';
import { offerRouter } from '../offers/offer.routes.js';

export const venueRouter = Router();

// POST /api/venues — venue owner adds a point, it waits for moderation (status "pending")
venueRouter.post('/', requireApiRole('venue'), async (req, res) => {
  const parsed = createVenueSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }

  const { id: userId } = res.locals.user as CurrentUser;
  const venue = await createVenue(userId, parsed.data);
  res.status(201).json({ venue });
});

// GET /api/venues/mine — venues of the current user with their moderation status
// (declared before /:venueId so "mine" is not treated as an id)
venueRouter.get('/mine', requireApiRole('venue', 'admin'), async (req, res) => {
  const { id: userId } = res.locals.user as CurrentUser;
  res.json({ venues: await listMyVenues(userId) });
});

// GET /api/venues/:venueId — full data for the venue dashboard, members only
venueRouter.get('/:venueId', requireApiRole('venue', 'admin'), venueAccess(), async (req, res) => {
  const { id, memberRole } = res.locals.venue as CurrentVenue;
  res.json({ venue: { ...(await getVenue(id, memberRole)), memberRole } });
});

// /api/venues/:venueId/offers — products of the venue
venueRouter.use('/:venueId/offers', offerRouter);
