import { Router } from 'express';
import { requireFreshRole, type CurrentUser, type VenueStatus } from '../auth/auth.middleware.js';
import { HttpError } from '../utils/http-error.js';
import { fieldErrors, parseIdParam } from '../utils/validation.js';
import { rejectVenueSchema } from '../venues/venue.schemas.js';
import { listVenuesForModeration, rejectVenue, verifyVenue } from '../venues/venue.service.js';

export const adminRouter = Router();

// Admin actions are sensitive: token and role are checked against the DB on every request
adminRouter.use(requireFreshRole('admin'));

const STATUSES: readonly VenueStatus[] = ['pending', 'verified', 'rejected', 'archived'];
const VENUE_NOT_FOUND = 'Заклад не знайдено';

// GET /api/admin/venues?status=pending — moderation queue with owner contacts
adminRouter.get('/venues', async (req, res) => {
  const status = String(req.query.status ?? 'pending') as VenueStatus;
  if (!STATUSES.includes(status)) {
    throw new HttpError(400, 'Невідомий статус');
  }
  res.json({ venues: await listVenuesForModeration(status) });
});

// POST /api/admin/venues/:venueId/verify — venue appears in the catalog
adminRouter.post('/venues/:venueId/verify', async (req, res) => {
  const { id: adminId } = res.locals.user as CurrentUser;
  res.json({
    venue: await verifyVenue(parseIdParam(req.params.venueId, VENUE_NOT_FOUND), adminId),
  });
});

// POST /api/admin/venues/:venueId/reject { reason } — owner sees the reason in "my venues"
adminRouter.post('/venues/:venueId/reject', async (req, res) => {
  const venueId = parseIdParam(req.params.venueId, VENUE_NOT_FOUND);
  const parsed = rejectVenueSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }
  res.json({ venue: await rejectVenue(venueId, parsed.data.reason) });
});
