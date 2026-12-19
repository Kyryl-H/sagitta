import { Router } from 'express';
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
import { isPhotoUsed } from '../utils/photo-usage.js';
import { assertImageBytes, singlePhoto } from '../utils/upload.js';
import { fieldErrors, parseIdParam } from '../utils/validation.js';
import { createMenuItemSchema, updateMenuItemSchema } from './menu.schemas.js';
import { createMenuItem, deleteMenuItem, listMenu, updateMenuItem } from './menu.service.js';

// Mounted at /api/venues/:venueId/menu. A venue may prepare its menu while still on moderation.
export const menuRouter = Router({ mergeParams: true });

const MENU_PHOTO_FOLDER = 'izhyk/menu';

// Any member reads the menu (staff posts offers from it); owner and manager change it.
// Auth goes before multer, so strangers can't make us buffer their files.
const anyMember = [requireApiRole('venue', 'admin'), venueAccess()];
const menuEditor = [requireApiRole('venue', 'admin'), venueAccess('owner', 'manager')];

// Every change may upload a photo to Cloudinary (free quota): limited per account
const menuLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => `user:${(res.locals.user as CurrentUser).id}`,
  message: { error: 'Забагато змін у меню за годину. Спробуйте пізніше.' },
});

// A photo nothing shows any more: delete it from Cloudinary, only if it is in our folder
async function cleanUpPhoto(photoUrl: string): Promise<void> {
  const publicId = publicIdFromUrl(photoUrl, MENU_PHOTO_FOLDER);
  if (publicId && !(await isPhotoUsed(photoUrl))) await deleteImage(publicId);
}

async function uploadIfAny(file: Express.Multer.File | undefined): Promise<UploadedImage | null> {
  if (!file) return null;
  assertImageBytes(file.buffer);
  return uploadImage(file.buffer, MENU_PHOTO_FOLDER);
}

// GET /api/venues/:venueId/menu — items with activeOffer when one is on sale now
menuRouter.get('/', ...anyMember, async (req, res) => {
  const { id: venueId } = res.locals.venue as CurrentVenue;
  res.json({ items: await listMenu(venueId) });
});

// POST /api/venues/:venueId/menu — multipart/form-data:
// title, description?, category, regularPrice, defaultQuantity?, photo? (file)
menuRouter.post('/', ...menuEditor, menuLimiter, singlePhoto, async (req, res) => {
  const parsed = createMenuItemSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }

  const photo = await uploadIfAny(req.file);
  const { id: venueId } = res.locals.venue as CurrentVenue;
  try {
    res.status(201).json({ item: await createMenuItem(venueId, parsed.data, photo?.url ?? null) });
  } catch (err) {
    if (photo) await deleteImage(photo.publicId);
    throw err;
  }
});

// PATCH /api/venues/:venueId/menu/:itemId — multipart or JSON, only sent fields change;
// photo (file) replaces the old one, removePhoto ("true") removes it
menuRouter.patch('/:itemId', ...menuEditor, menuLimiter, singlePhoto, async (req, res) => {
  const itemId = parseIdParam(req.params.itemId, 'Позицію меню не знайдено');
  const parsed = updateMenuItemSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'Перевірте поля форми', fieldErrors(parsed.error));
  }

  const photo = await uploadIfAny(req.file);
  const { id: venueId } = res.locals.venue as CurrentVenue;
  let result;
  try {
    result = await updateMenuItem(venueId, itemId, parsed.data, photo?.url ?? null);
  } catch (err) {
    if (photo) await deleteImage(photo.publicId);
    throw err;
  }

  if (result.replacedPhotoUrl) await cleanUpPhoto(result.replacedPhotoUrl);
  res.json({ item: result.item });
});

// DELETE /api/venues/:venueId/menu/:itemId — offers already posted from it stay as they are
menuRouter.delete('/:itemId', ...menuEditor, async (req, res) => {
  const itemId = parseIdParam(req.params.itemId, 'Позицію меню не знайдено');
  const { id: venueId } = res.locals.venue as CurrentVenue;
  const photoUrl = await deleteMenuItem(venueId, itemId);
  if (photoUrl) await cleanUpPhoto(photoUrl);
  res.status(204).end();
});
