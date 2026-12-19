// Adds photos to the demo venues and offers made by scripts/seed.ts.
// Run from backend/ right after the seed:  npm run seed && npm run seed:photos
// Cloudinary downloads each photo from Unsplash itself into izhyk/seed/ (nothing is saved
// on this computer). A photo already in Cloudinary is reused, so running it again is cheap.
// Only empty photo_url fields are filled: photos uploaded by an owner are never replaced.
// Guards: runs only on the Neon branch named in SEED_ALLOWED_BRANCH, like the seed.
import 'dotenv/config';
import { v2 as cloudinary } from 'cloudinary';
import { pool } from '../src/db/pool.js';
import { OFFER_PHOTOS, VENUE_PHOTOS } from './demo-photos.js';

// Seed photos live outside izhyk/offers and izhyk/venues, so replacing a photo in the
// dashboard never deletes them (see publicIdFromUrl in src/utils/cloudinary.ts)
const FOLDER = 'izhyk/seed';
const PARALLEL_UPLOADS = 4;

const ALLOWED_BRANCH = process.env.SEED_ALLOWED_BRANCH?.trim();
const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
if (!ALLOWED_BRANCH) {
  console.error('Set SEED_ALLOWED_BRANCH in .env to the Neon branch id of the dev database');
  process.exit(1);
}
if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
  console.error('Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env');
  process.exit(1);
}
cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
  secure: true,
});

// Uploads one Unsplash photo (or returns the copy uploaded earlier) and gives its Cloudinary URL
async function uploadFromUnsplash(photoId: string): Promise<string> {
  const source = `https://images.unsplash.com/photo-${photoId}?w=1200&q=80&fm=jpg&fit=max`;
  const result = await cloudinary.uploader.upload(source, {
    public_id: `${FOLDER}/unsplash-${photoId}`,
    overwrite: false,
    resource_type: 'image',
    transformation: [{ width: 1200, height: 1200, crop: 'limit' }],
  });
  return result.secure_url;
}

async function uploadAll(photoIds: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const failed: string[] = [];
  const queue = [...new Set(photoIds)];

  async function worker(): Promise<void> {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        urls.set(id, await uploadFromUnsplash(id));
      } catch (err) {
        failed.push(id);
        console.error(`  photo ${id} failed:`, err?.message ?? err?.error?.message ?? err);
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, worker));
  console.log(`Cloudinary: ${urls.size} photos ready, ${failed.length} failed.`);
  return urls;
}

async function main() {
  const client = await pool.connect();
  const host = new URL(process.env.DATABASE_URL).host;

  try {
    const { rows: branchRows } = await client.query<{ branch: string | null }>(
      `SELECT current_setting('neon.branch_id', true) AS branch`,
    );
    const branch = branchRows[0].branch || '(not a Neon database)';
    console.log(`Adding demo photos on ${host}, Neon branch ${branch} ...`);
    if (branch !== ALLOWED_BRANCH) {
      throw new Error(
        `branch ${branch} is not SEED_ALLOWED_BRANCH (${ALLOWED_BRANCH}). ` +
          'Demo photos go only to the dev database, never to production.',
      );
    }

    // Upload first: if Cloudinary is down, the database is not touched at all
    const urls = await uploadAll([...Object.values(VENUE_PHOTOS), ...Object.values(OFFER_PHOTOS)]);
    const venueNames = Object.keys(VENUE_PHOTOS);

    await client.query('BEGIN');
    let venuesUpdated = 0;
    for (const [name, photoId] of Object.entries(VENUE_PHOTOS)) {
      const url = urls.get(photoId);
      if (!url) continue;
      const { rowCount } = await client.query(
        `UPDATE venues SET photo_url = $1
          WHERE name = $2 AND status <> 'archived' AND photo_url IS NULL`,
        [url, name],
      );
      venuesUpdated += rowCount;
    }

    // Offers are matched by title, only inside the demo venues
    let offersUpdated = 0;
    for (const [title, photoId] of Object.entries(OFFER_PHOTOS)) {
      const url = urls.get(photoId);
      if (!url) continue;
      const { rowCount } = await client.query(
        `UPDATE offers o SET photo_url = $1
           FROM venues v
          WHERE v.id = o.venue_id AND v.name = ANY($2::text[]) AND v.status <> 'archived'
            AND o.title = $3 AND o.photo_url IS NULL`,
        [url, venueNames, title],
      );
      offersUpdated += rowCount;
    }
    await client.query('COMMIT');

    const { rows: left } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM offers o JOIN venues v ON v.id = o.venue_id
        WHERE v.name = ANY($1::text[]) AND v.status <> 'archived' AND o.photo_url IS NULL`,
      [venueNames],
    );
    console.log(`Done: ${venuesUpdated} venues and ${offersUpdated} offers got photos.`);
    if (left[0].n > 0) console.log(`${left[0].n} demo offers still have no photo.`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Demo photos stopped, the database was not changed:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
