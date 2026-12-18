import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  requireApiRole,
  venueAccess,
  type CurrentUser,
  type CurrentVenue,
} from '../auth/auth.middleware.js';
import { deleteImage, uploadImage, type UploadedImage } from '../utils/cloudinary.js';
import { HttpError } from '../utils/http-error.js';
import { assertImageBytes, singlePhoto } from '../utils/upload.js';
import { fieldErrors } from '../utils/validation.js';
import { createOfferSchema } from './offer.schemas.js';
import { createOffer, listVenueOffers } from './offer.service.js';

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
      photo = await uploadImage(req.file.buffer, 'izhyk/offers');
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

// GET /api/venues/:venueId/offers — offers of the venue for its dashboard
offerRouter.get('/', ...venueMember, async (req, res) => {
  const { id: venueId } = res.locals.venue as CurrentVenue;
  res.json({ offers: await listVenueOffers(venueId) });
});
