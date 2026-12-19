import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  requireApiRole,
  venueAccess,
  type CurrentUser,
  type CurrentVenue,
} from '../auth/auth.middleware.js';
import {
  deleteImage,
  publicIdFromUrl,
  uploadImage,
  type UploadedImage,
} from '../utils/cloudinary.js';
import { HttpError } from '../utils/http-error.js';
import { assertImageBytes, singlePhoto } from '../utils/upload.js';
import { fieldErrors, parseIdParam } from '../utils/validation.js';
import { createOfferSchema, updateOfferSchema } from './offer.schemas.js';
import { bulkOffersSchema } from '../menu/menu.schemas.js';
import { postMenuItems } from '../menu/menu.service.js';
import { isPhotoUsed } from '../utils/photo-usage.js';
import { createOffer, listVenueOffers, updateOffer, withdrawOffer } from './offer.service.js';

const OFFER_PHOTO_FOLDER = 'izhyk/offers';

// Mounted at /api/venues/:venueId/offers; mergeParams gives us req.params.venueId
export const offerRouter = Router({ mergeParams: true });

// Offers only from venues that passed moderation
function requireVerifiedVenue(req: Request, res: Response, next: NextFunction): void {
  const venue = res.locals.venue as CurrentVenue;
  if (venue.status === 'pending') {
    throw new HttpError(403, 'Заклад ще на перевірці. Товари можна додавати після підтвердження.');
  }
  if (venue.status !== 'verified') {
    throw new HttpError(403, 'Заклад неактивний, додавати товари не можна');
  }
  next();
}

// Auth and access go BEFORE multer, so strangers can't make us buffer their files
const venueMember = [requireApiRole('venue', 'admin'), venueAccess()];

// Every new offer may upload a photo to Cloudinary (free plan quota), so creation is limited
// per account, not per IP: one owner can't burn the quota from many devices.
// Counts every attempt; runs after auth, so res.locals.user is always set here.
const createOfferLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато нових товарів за годину. Спробуйте пізніше.' },
});

// POST /api/venues/:venueId/offers — multipart/form-data:
// title, description?, category, price, oldPrice, quantity, pickupFrom?, pickupUntil, photo? (file)
offerRouter.post(
  '/',
  ...venueMember,
  requireVerifiedVenue,
  createOfferLimiter,
  singlePhoto,
  async (req, res) => {
    const parsed = createOfferSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
    }

    // Upload only after the fields are valid, so we don't store photos of rejected forms
    let photo: UploadedImage | null = null;
    if (req.file) {
      assertImageBytes(req.file.buffer);
      photo = await uploadImage(req.file.buffer, OFFER_PHOTO_FOLDER);
    }

    const { id: venueId } = res.locals.venue as CurrentVenue;
    const { id: userId } = res.locals.user as CurrentUser;
    try {
      const offer = await createOffer(venueId, userId, parsed.data, photo?.url ?? null);
      res.status(201).json({ offer });
    } catch (err) {
      // Saving failed: don't leave an orphan photo in Cloudinary
      if (photo) await deleteImage(photo.publicId);
      throw err;
    }
  },
);

// "Post all" is one request for up to 100 offers, so it has its own, smaller budget
const bulkOfferLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато публікацій з меню за годину. Спробуйте пізніше.' },
});

// POST /api/venues/:venueId/offers/bulk — JSON, offers from ticked menu items in one transaction:
// { items: [{ menuItemId, quantity, price? }], discountPercent, pickupFrom?, pickupUntil }
offerRouter.post(
  '/bulk',
  ...venueMember,
  requireVerifiedVenue,
  bulkOfferLimiter,
  async (req, res) => {
    const parsed = bulkOffersSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
    }

    const { id: venueId } = res.locals.venue as CurrentVenue;
    const { id: userId } = res.locals.user as CurrentUser;
    res.status(201).json({ offers: await postMenuItems(venueId, userId, parsed.data) });
  },
);

// GET /api/venues/:venueId/offers — offers of the venue for its dashboard
offerRouter.get('/', ...venueMember, async (req, res) => {
  const { id: venueId } = res.locals.venue as CurrentVenue;
  res.json({ offers: await listVenueOffers(venueId) });
});

// Edits can upload a photo too, so they are limited per account as well (separately from creation)
const editOfferLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато змін за годину. Спробуйте пізніше.' },
});

// A photo this offer no longer shows: delete it from Cloudinary, unless it isn't ours
// or another offer still uses it (copies share the photo)
async function cleanUpPhoto(photoUrl: string): Promise<void> {
  const publicId = publicIdFromUrl(photoUrl, OFFER_PHOTO_FOLDER);
  if (publicId && !(await isPhotoUsed(photoUrl))) await deleteImage(publicId);
}

// PATCH /api/venues/:venueId/offers/:offerId — multipart/form-data or JSON, only the sent fields change:
// title, description ("" removes it), category, price, oldPrice, quantity (available from now on),
// pickupFrom, pickupUntil, photo (file, replaces the old one), removePhoto ("true")
offerRouter.patch(
  '/:offerId',
  ...venueMember,
  requireVerifiedVenue,
  editOfferLimiter,
  singlePhoto,
  async (req, res) => {
    const offerId = parseIdParam(req.params.offerId, 'Товар не знайдено');
    const parsed = updateOfferSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
    }

    let photo: UploadedImage | null = null;
    if (req.file) {
      assertImageBytes(req.file.buffer);
      photo = await uploadImage(req.file.buffer, OFFER_PHOTO_FOLDER);
    }

    const { id: venueId } = res.locals.venue as CurrentVenue;
    let result;
    try {
      result = await updateOffer(venueId, offerId, parsed.data, photo?.url ?? null);
    } catch (err) {
      // The edit was rejected: the new photo is not used anywhere
      if (photo) await deleteImage(photo.publicId);
      throw err;
    }

    if (result.replacedPhotoUrl) await cleanUpPhoto(result.replacedPhotoUrl);
    res.json({ offer: result.offer });
  },
);

// POST /api/venues/:venueId/offers/:offerId/withdraw — take the offer off sale.
// Works for any venue status: a venue must always be able to stop selling.
// liveReservations: bookings made before, they stay valid and must be handed out.
offerRouter.post('/:offerId/withdraw', ...venueMember, async (req, res) => {
  const offerId = parseIdParam(req.params.offerId, 'Товар не знайдено');
  const { id: venueId } = res.locals.venue as CurrentVenue;
  res.json(await withdrawOffer(venueId, offerId));
});
