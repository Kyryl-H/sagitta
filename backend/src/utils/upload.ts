import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './http-error.js';

const MAX_PHOTO_MB = 5;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const WRONG_TYPE = 'Фото має бути у форматі JPG, PNG або WebP';

// Keep the file in memory: it goes straight to Cloudinary, nothing is saved on the server
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_MB * 1024 * 1024,
    files: 1,
    fields: 20,
    fieldSize: 10 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new HttpError(400, WRONG_TYPE, { photo: WRONG_TYPE }));
  },
});

// One optional photo in the "photo" field of a multipart/form-data request.
// Turns multer errors into our usual { error, fields } answers.
export function singlePhoto(req: Request, res: Response, next: NextFunction): void {
  upload.single('photo')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        const message = `Фото завелике, максимум ${MAX_PHOTO_MB} МБ`;
        next(new HttpError(413, message, { photo: message }));
        return;
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
        const message = 'Можна додати лише одне фото в поле photo';
        next(new HttpError(400, message, { photo: message }));
        return;
      }
      next(new HttpError(400, 'Некоректна форма'));
      return;
    }
    // Our own errors (e.g. wrong file type from fileFilter) keep their message and fields
    if (err instanceof HttpError) {
      next(err);
      return;
    }
    // Anything else comes from parsing a broken body (busboy: cut-off body, no boundary...):
    // that's the client's request, not a server failure
    next(new HttpError(400, 'Некоректна форма'));
  });
}

// The browser's mimetype can be faked, so check the first bytes of the file too
export function assertImageBytes(buffer: Buffer): void {
  const isJpeg =
    buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length > 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp =
    buffer.length > 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) throw new HttpError(400, WRONG_TYPE, { photo: WRONG_TYPE });
}
