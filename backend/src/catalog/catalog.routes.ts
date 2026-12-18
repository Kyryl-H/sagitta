import { Router } from 'express';
import { HttpError } from '../utils/http-error.js';
import { fieldErrors, parseIdParam } from '../utils/validation.js';
import { OFFER_CATEGORIES } from '../offers/categories.js';
import { catalogQuerySchema } from './catalog.schemas.js';
import { getCatalogOffer, getPublicVenue, listCatalog } from './catalog.service.js';
import { DISTRICTS } from './districts.js';

// Public catalog for buyers and guests, mounted at /api
export const catalogRouter = Router();

// GET /api/offers?lat=&lng= | ?district=polova  &category=bakery&radiusKm=5&limit=30&offset=0
catalogRouter.get('/offers', async (req, res) => {
  const parsed = catalogQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new HttpError(400, 'Некоректні параметри пошуку', fieldErrors(parsed.error));
  }
  res.json(await listCatalog(parsed.data));
});

// GET /api/offers/:offerId — offer page with venue contacts
catalogRouter.get('/offers/:offerId', async (req, res) => {
  const offerId = parseIdParam(req.params.offerId, 'Товар не знайдено');
  res.json({ offer: await getCatalogOffer(offerId) });
});

// GET /api/venues/:venueId/public — venue page for buyers (the private one is /api/venues/:venueId).
// venueRouter is mounted earlier but has no /:venueId/public route, so the request reaches here.
catalogRouter.get('/venues/:venueId/public', async (req, res) => {
  const venueId = parseIdParam(req.params.venueId, 'Заклад не знайдено');
  res.json(await getPublicVenue(venueId));
});

// GET /api/districts — for the "choose your district" select
catalogRouter.get('/districts', (req, res) => {
  res.json({ districts: DISTRICTS });
});

// GET /api/categories — labels for filters and the offer form
catalogRouter.get('/categories', (req, res) => {
  res.json({
    categories: Object.entries(OFFER_CATEGORIES).map(([value, label]) => ({ value, label })),
  });
});
