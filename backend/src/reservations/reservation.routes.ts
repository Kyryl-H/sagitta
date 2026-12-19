import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  requireApiRole,
  venueAccess,
  type CurrentUser,
  type CurrentVenue,
} from '../auth/auth.middleware.js';
import { PAYMENTS_ENABLED } from '../config.js';
import { HttpError } from '../utils/http-error.js';
import { fieldErrors, parseIdParam } from '../utils/validation.js';
import {
  createReservationSchema,
  pickupCodeSchema,
  VENUE_SCOPES,
  type VenueScope,
} from './reservation.schemas.js';
import {
  cancelByBuyer,
  cancelByVenue,
  checkoutFor,
  createReservation,
  findByCode,
  getBuyerReservation,
  listBuyerReservations,
  listVenueReservations,
  redeem,
} from './reservation.service.js';

const NOT_FOUND = 'Бронь не знайдено';

function perUser(limit: number, windowMs: number, error: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
    message: { error },
  });
}

function paymentsOn(req: Request, res: Response, next: NextFunction): void {
  if (!PAYMENTS_ENABLED) throw new HttpError(503, 'Оплата тимчасово недоступна');
  next();
}

// ---------- Buyer: /api/reservations ----------

export const reservationRouter = Router();
const buyer = requireApiRole('buyer');

// POST /api/reservations { offerId, quantity } -> 201 { reservation, checkout }
reservationRouter.post(
  '/',
  buyer,
  paymentsOn,
  perUser(20, 60 * 60 * 1000, 'Забагато спроб забронювати. Спробуйте пізніше.'),
  async (req, res) => {
    const parsed = createReservationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'Перевірте дані броні', fieldErrors(parsed.error));
    }
    const { id } = res.locals.user as CurrentUser;
    res.status(201).json(await createReservation(id, parsed.data));
  },
);

// GET /api/reservations — my bookings, newest first
reservationRouter.get('/', buyer, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  res.json({ reservations: await listBuyerReservations(id) });
});

// GET /api/reservations/:id
reservationRouter.get('/:id', buyer, async (req, res) => {
  const { id } = res.locals.user as CurrentUser;
  res.json({ reservation: await getBuyerReservation(id, parseIdParam(req.params.id, NOT_FOUND)) });
});

// GET /api/reservations/:id/checkout — the payment form again (unpaid booking, time not over)
reservationRouter.get(
  '/:id/checkout',
  buyer,
  paymentsOn,
  perUser(60, 60 * 60 * 1000, 'Забагато спроб оплати. Спробуйте пізніше.'),
  async (req, res) => {
    const { id } = res.locals.user as CurrentUser;
    res.json({ checkout: await checkoutFor(id, parseIdParam(req.params.id, NOT_FOUND)) });
  },
);

// POST /api/reservations/:id/cancel — unpaid: just released; paid: full refund
reservationRouter.post(
  '/:id/cancel',
  buyer,
  perUser(30, 60 * 60 * 1000, 'Забагато скасувань. Спробуйте пізніше.'),
  async (req, res) => {
    const { id } = res.locals.user as CurrentUser;
    res.json({ reservation: await cancelByBuyer(id, parseIdParam(req.params.id, NOT_FOUND)) });
  },
);

// ---------- Venue: /api/venues/:venueId/reservations ----------

export const venueReservationRouter = Router({ mergeParams: true });
// Any member of the venue (owner, manager, cashier) works with bookings
const member = [requireApiRole('venue', 'admin'), venueAccess()];

// 4 digits = 10 000 codes: a strict limit makes guessing pointless
const codeLimiter = perUser(30, 60 * 1000, 'Забагато спроб коду. Зачекайте хвилину.');

// GET /api/venues/:venueId/reservations?scope=active|today|all
venueReservationRouter.get('/', ...member, async (req, res) => {
  const venue = res.locals.venue as CurrentVenue;
  const scope = String(req.query.scope ?? 'active') as VenueScope;
  if (!VENUE_SCOPES.includes(scope)) throw new HttpError(400, 'Невідомий фільтр');
  res.json({ reservations: await listVenueReservations(venue.id, scope) });
});

// POST /api/venues/:venueId/reservations/lookup { code } — who and what, before handing out
venueReservationRouter.post('/lookup', ...member, codeLimiter, async (req, res) => {
  const parsed = pickupCodeSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, 'Перевірте код', fieldErrors(parsed.error));
  const venue = res.locals.venue as CurrentVenue;
  res.json({ reservation: await findByCode(venue.id, parsed.data.code) });
});

// POST /api/venues/:venueId/reservations/:id/redeem — "Видати"
venueReservationRouter.post('/:id/redeem', ...member, async (req, res) => {
  const venue = res.locals.venue as CurrentVenue;
  const { id: staffId } = res.locals.user as CurrentUser;
  res.json({
    reservation: await redeem(venue.id, parseIdParam(req.params.id, NOT_FOUND), staffId),
  });
});

// POST /api/venues/:venueId/reservations/:id/unavailable — "Не можу видати", full refund
venueReservationRouter.post('/:id/unavailable', ...member, async (req, res) => {
  const venue = res.locals.venue as CurrentVenue;
  res.json({
    reservation: await cancelByVenue(venue.id, parseIdParam(req.params.id, NOT_FOUND)),
  });
});
