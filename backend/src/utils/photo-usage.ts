import { pool } from '../db/pool.js';

// True if any offer, menu item or venue still shows this photo.
// Offers posted from the menu share the menu item's photo, so a photo is deleted
// from Cloudinary only when nothing points at it any more.
export async function isPhotoUsed(photoUrl: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM offers WHERE photo_url = $1
     UNION ALL SELECT 1 FROM menu_items WHERE photo_url = $1
     UNION ALL SELECT 1 FROM venues WHERE photo_url = $1
     LIMIT 1`,
    [photoUrl],
  );
  return rows.length > 0;
}
