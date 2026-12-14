import { v2 as cloudinary } from 'cloudinary';
import { HttpError } from './http-error.js';

let configured = false;

// Configured on first use: the server still starts without Cloudinary keys,
// only photo upload answers 503 until they are set.
function ensureConfigured(): void {
  if (configured) return;
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new HttpError(503, 'Завантаження фото зараз недоступне');
  }
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

export type UploadedImage = { url: string; publicId: string };

// Uploads from memory (no temp files on disk). Big photos are shrunk to max 1200 px on Cloudinary.
export function uploadImage(buffer: Buffer, folder: string): Promise<UploadedImage> {
  ensureConfigured();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        transformation: [{ width: 1200, height: 1200, crop: 'limit' }],
      },
      (err, result) => {
        if (err || !result) {
          console.error('Cloudinary upload failed:', err?.message);
          reject(new HttpError(502, 'Не вдалося завантажити фото, спробуйте ще раз'));
          return;
        }
        resolve({ url: result.secure_url, publicId: result.public_id });
      },
    );
    stream.end(buffer);
  });
}

// Best effort cleanup, e.g. when saving the offer failed after the photo was uploaded
export async function deleteImage(publicId: string): Promise<void> {
  try {
    ensureConfigured();
    await cloudinary.uploader.destroy(publicId);
  } catch (err) {
    console.error('Cloudinary delete failed:', publicId, err?.message);
  }
}
