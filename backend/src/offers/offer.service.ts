import { pool } from '../db/pool.js';
import type { CreateOfferInput } from './offer.schemas.js';
import {
  OFFER_STATUS_SQL,
  offerPublicFields,
  type OfferBaseRow,
  type OfferStatus,
} from './offer.dto.js';

// status: see OFFER_STATUS_SQL (expired / sold_out are computed on read)
const OFFER_FIELDS = `o.id, o.venue_id, o.title, o.description, o.category, o.photo_url,
  o.price_kop, o.old_price_kop, o.qty_total, o.qty_left, o.pickup_from, o.pickup_until,
  ${OFFER_STATUS_SQL} AS status,
  o.created_at`;

type OfferRow = OfferBaseRow & {
  venue_id: string;
  qty_total: number;
  status: OfferStatus;
  created_at: Date;
};

// Venue dashboard DTO: public fields plus what only the venue needs
export function toOfferDto(row: OfferRow) {
  return {
    ...offerPublicFields(row),
    venueId: row.venue_id,
    qtyTotal: row.qty_total,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function createOffer(
  venueId: string,
  userId: string,
  input: CreateOfferInput,
  photoUrl: string | null,
) {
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

// Venue dashboard: all offers of the venue, newest first (still on sale on top)
export async function listVenueOffers(venueId: string) {
  const { rows } = await pool.query<OfferRow>(
    `SELECT ${OFFER_FIELDS}
       FROM offers o
      WHERE o.venue_id = $1::bigint
      ORDER BY (o.status = 'active' AND o.pickup_until > now() AND o.qty_left > 0) DESC, o.created_at DESC
      LIMIT 200`,
    [venueId],
  );
  return rows.map(toOfferDto);
}
