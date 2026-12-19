import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  requireApiRole,
  venueAccess,
  type CurrentUser,
  type CurrentVenue,
} from '../auth/auth.middleware.js';
import { HttpError } from '../utils/http-error.js';
import {
  deleteImage,
  publicIdFromUrl,
  uploadImage,
  type UploadedImage,
} from '../utils/cloudinary.js';
import { isPhotoUsed } from '../utils/photo-usage.js';
import { assertImageBytes, singlePhoto } from '../utils/upload.js';
import { fieldErrors } from '../utils/validation.js';
import { createVenueSchema, updateVenueSchema } from './venue.schemas.js';
import { createVenue, getVenue, listMyVenues, updateVenue } from './venue.service.js';
import { offerRouter } from '../offers/offer.routes.js';
import { menuRouter } from '../menu/menu.routes.js';
import { venueReservationRouter } from '../reservations/reservation.routes.js';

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

const VENUE_PHOTO_FOLDER = 'izhyk/venues';

// A photo upload costs Cloudinary quota: edits are limited per account
const editVenueLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато змін закладу за годину. Спробуйте пізніше.' },
});

// PATCH /api/venues/:venueId — owner (or admin) edits details and photo; multipart or JSON:
// name, address, lat + lng, phone, openingHours, payoutIban ("" removes), photo (file), removePhoto
// Auth and access go before multer, so strangers can't make us buffer their files.
venueRouter.patch(
  '/:venueId',
  requireApiRole('venue', 'admin'),
  venueAccess('owner'),
  editVenueLimiter,
  singlePhoto,
  async (req, res) => {
    const parsed = updateVenueSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
    }

    let photo: UploadedImage | null = null;
    if (req.file) {
      assertImageBytes(req.file.buffer);
      photo = await uploadImage(req.file.buffer, VENUE_PHOTO_FOLDER);
    }

    const { id, memberRole } = res.locals.venue as CurrentVenue;
    let result;
    try {
      result = await updateVenue(id, parsed.data, photo?.url ?? null, memberRole);
    } catch (err) {
      if (photo) await deleteImage(photo.publicId);
      throw err;
    }

    // The old photo goes from Cloudinary only if it is ours and nothing else shows it
    if (result.replacedPhotoUrl) {
      const publicId = publicIdFromUrl(result.replacedPhotoUrl, VENUE_PHOTO_FOLDER);
      if (publicId && !(await isPhotoUsed(result.replacedPhotoUrl))) await deleteImage(publicId);
    }
    res.json({ venue: { ...result.venue, memberRole } });
  },
);

// /api/venues/:venueId/offers — products of the venue
venueRouter.use('/:venueId/offers', offerRouter);

// /api/venues/:venueId/menu — the venue's usual items for "Post all"
venueRouter.use('/:venueId/menu', menuRouter);

// Bookings of the venue: list, code lookup, hand out, "can't hand out"
venueRouter.use('/:venueId/reservations', venueReservationRouter);
