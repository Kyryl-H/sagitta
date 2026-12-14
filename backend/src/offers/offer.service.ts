import { pool } from '../db/pool.js';
import type { CreateOfferInput } from './offer.schemas.js';

// "expired" is computed on read: an active offer whose pickup time has passed
// shows as expired right away, without waiting for the cron job (#30)
const OFFER_FIELDS = `o.id, o.venue_id, o.title, o.description, o.category, o.photo_url,
  o.price_kop, o.old_price_kop, o.qty_total, o.qty_left, o.pickup_from, o.pickup_until,
  CASE WHEN o.status = 'active' AND o.pickup_until < now() THEN 'expired' ELSE o.status::text END AS status,
  o.created_at`;

type OfferRow = {
  id: string;
  venue_id: string;
  title: string;
  description: string | null;
  category: string;
  photo_url: string | null;
  price_kop: number;
  old_price_kop: number;
  qty_total: number;
  qty_left: number;
  pickup_from: Date;
  pickup_until: Date;
  status: string;
  created_at: Date;
};

// Money stays in kopecks (integers); the frontend formats it as "49,90 грн"
export function toOfferDto(row: OfferRow) {
  return {
    id: row.id,
    venueId: row.venue_id,
    title: row.title,
    description: row.description,
    category: row.category,
    photoUrl: row.photo_url,
    priceKop: row.price_kop,
    oldPriceKop: row.old_price_kop,
    discountPercent: Math.round((1 - row.price_kop / row.old_price_kop) * 100),
    qtyTotal: row.qty_total,
    qtyLeft: row.qty_left,
    pickupFrom: row.pickup_from,
    pickupUntil: row.pickup_until,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function createOffer(venueId: string, userId: string, input: CreateOfferInput, photoUrl: string | null) {
  const { rows } = await pool.query<OfferRow>(
    `INSERT INTO offers AS o (venue_id, title, description, category, photo_url, price_kop, old_price_kop,
                              qty_total, qty_left, pickup_from, pickup_until, created_by)
     VALUES ($1::bigint, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11::bigint)
     RETURNING ${OFFER_FIELDS}`,
    [
      venueId,
      input.title,
      input.description ?? null,
      input.category,
      photoUrl,
      input.price,
      input.oldPrice,
      input.quantity,
      input.pickupFrom,
      input.pickupUntil,
      userId,
    ],
  );
  return toOfferDto(rows[0]);
}

// Venue dashboard: all offers of the venue, newest first (active ones on top)
export async function listVenueOffers(venueId: string) {
  const { rows } = await pool.query<OfferRow>(
    `SELECT ${OFFER_FIELDS}
       FROM offers o
      WHERE o.venue_id = $1::bigint
      ORDER BY (o.status = 'active' AND o.pickup_until >= now()) DESC, o.created_at DESC
      LIMIT 200`,
    [venueId],
  );
  return rows.map(toOfferDto);
}
