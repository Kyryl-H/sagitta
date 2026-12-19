import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import {
  CATALOG_FIELDS,
  VISIBLE,
  toCatalogDto,
  type CatalogRow,
} from '../catalog/catalog.service.js';

// Enough for any real buyer; stops a script from filling the table
export const MAX_FAVORITES = 200;
// Offers shown under each venue on /favorites (the venue page has the rest)
const PREVIEW_OFFERS = 3;

type FavoriteVenueRow = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  opening_hours: string;
  photo_url: string | null;
  offers_count: number;
};

// Favorite venues with what can be picked up there now.
// Venues that left the catalog (archived, rejected) are hidden but stay saved.
export async function listFavorites(userId: string) {
  const { rows: venues } = await pool.query<FavoriteVenueRow>(
    `SELECT v.id, v.name, v.address, v.lat, v.lng, v.phone, v.opening_hours, v.photo_url,
            (SELECT count(*)::int FROM offers o WHERE o.venue_id = v.id AND ${VISIBLE}) AS offers_count
       FROM favorite_venues f
       JOIN venues v ON v.id = f.venue_id
      WHERE f.user_id = $1::bigint AND v.status = 'verified'
      ORDER BY f.created_at DESC`,
    [userId],
  );

  const venueIds = venues.map((venue) => venue.id);
  const { rows: offers } = venueIds.length
    ? await pool.query<CatalogRow>(
        `SELECT * FROM (
           SELECT ${CATALOG_FIELDS}, NULL::float8 AS distance_km,
                  row_number() OVER (PARTITION BY o.venue_id ORDER BY o.pickup_until, o.id) AS place
             FROM offers o
             JOIN venues v ON v.id = o.venue_id
            WHERE o.venue_id = ANY($1::bigint[]) AND ${VISIBLE}
         ) ranked
         WHERE place <= ${PREVIEW_OFFERS}
         ORDER BY pickup_until, id`,
        [venueIds],
      )
    : { rows: [] };

  return venues.map((venue) => ({
    id: venue.id,
    name: venue.name,
    address: venue.address,
    lat: venue.lat,
    lng: venue.lng,
    phone: venue.phone,
    openingHours: venue.opening_hours,
    photoUrl: venue.photo_url,
    offersCount: venue.offers_count,
    offers: offers.filter((offer) => offer.venue_id === venue.id).map(toCatalogDto),
  }));
}

// Ids only: for hearts on offer and venue pages
export async function listFavoriteIds(userId: string): Promise<string[]> {
  const { rows } = await pool.query<{ venue_id: string }>(
    'SELECT venue_id FROM favorite_venues WHERE user_id = $1::bigint ORDER BY created_at DESC',
    [userId],
  );
  return rows.map((row) => row.venue_id);
}

// Idempotent: adding a venue twice is fine. Only venues buyers can see.
export async function addFavorite(userId: string, venueId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: venue } = await client.query(
      `SELECT 1 FROM venues WHERE id = $1::bigint AND status = 'verified'`,
      [venueId],
    );
    if (!venue.length) throw new HttpError(404, 'Заклад не знайдено');

    // The user row lock makes the limit check and the insert atomic (two tabs at once)
    await client.query('SELECT 1 FROM users WHERE id = $1::bigint FOR UPDATE', [userId]);
    const { rows: count } = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM favorite_venues WHERE user_id = $1::bigint',
      [userId],
    );
    const { rowCount } = await client.query(
      `SELECT 1 FROM favorite_venues WHERE user_id = $1::bigint AND venue_id = $2::bigint`,
      [userId, venueId],
    );
    if (!rowCount && count[0].count >= MAX_FAVORITES) {
      throw new HttpError(409, `В обраному може бути до ${MAX_FAVORITES} закладів`);
    }

    await client.query(
      `INSERT INTO favorite_venues (user_id, venue_id) VALUES ($1::bigint, $2::bigint)
       ON CONFLICT DO NOTHING`,
      [userId, venueId],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Idempotent: removing a venue that is not there is fine
export async function removeFavorite(userId: string, venueId: string): Promise<void> {
  await pool.query(
    'DELETE FROM favorite_venues WHERE user_id = $1::bigint AND venue_id = $2::bigint',
    [userId, venueId],
  );
}
