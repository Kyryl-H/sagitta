import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import {
  MAX_PICKUP_HOURS,
  offerRuleIssues,
  type CreateOfferInput,
  type UpdateOfferInput,
} from './offer.schemas.js';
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

const OFFER_NOT_FOUND = 'Товар не знайдено';

// Bookings that still wait for payment or pickup: they keep their price and pickup time
const LIVE_RESERVATIONS_SQL = `SELECT count(*)::int AS count
   FROM reservations
  WHERE offer_id = $1::bigint AND status IN ('pending_payment', 'active')`;

// A saved start counts as unchanged if the form sent the same minute
// (datetime-local has no seconds, the DB value has them)
function sameMinute(a: Date, b: Date): boolean {
  return Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);
}

type LockedOfferRow = OfferRow & { raw_status: string; created_at: Date };

export type UpdateOfferResult = {
  offer: ReturnType<typeof toOfferDto>;
  // The photo that is no longer used by this offer (to delete from Cloudinary), or null
  replacedPhotoUrl: string | null;
};

// Edits an active offer of the venue. Only the sent fields change.
// newPhotoUrl: a photo already uploaded for this edit (replaces the old one).
export async function updateOffer(
  venueId: string,
  offerId: string,
  input: UpdateOfferInput,
  newPhotoUrl: string | null,
): Promise<UpdateOfferResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the row: a booking (or a second edit) can't change qty_left in between
    const { rows } = await client.query<LockedOfferRow>(
      `SELECT ${OFFER_FIELDS}, o.status::text AS raw_status
         FROM offers o
        WHERE o.id = $1::bigint AND o.venue_id = $2::bigint
          FOR UPDATE`,
      [offerId, venueId],
    );
    const current = rows[0];
    if (!current) throw new HttpError(404, OFFER_NOT_FOUND);
    if (current.raw_status !== 'active') {
      throw new HttpError(409, 'Товар уже знято з продажу, редагувати його не можна');
    }
    if (current.pickup_until.getTime() <= Date.now()) {
      throw new HttpError(409, 'Час видачі вже минув. Додайте товар заново.');
    }

    const booked = current.qty_total - current.qty_left;
    const pickupFrom =
      input.pickupFrom && !sameMinute(input.pickupFrom, current.pickup_from)
        ? input.pickupFrom
        : current.pickup_from;
    const pickupUntil = input.pickupUntil ?? current.pickup_until;
    const next = {
      title: input.title ?? current.title,
      description: input.description === undefined ? current.description : input.description,
      category: input.category ?? current.category,
      price: input.price ?? current.price_kop,
      oldPrice: input.oldPrice ?? current.old_price_kop,
      qtyLeft: input.quantity ?? current.qty_left,
      pickupFrom,
      pickupUntil,
    };

    const issues = offerRuleIssues({
      price: next.price,
      oldPrice: next.oldPrice,
      pickupFrom: next.pickupFrom,
      pickupUntil: next.pickupUntil,
      checkPickupFrom: next.pickupFrom !== current.pickup_from,
      latestUntil: new Date(current.created_at.getTime() + MAX_PICKUP_HOURS * 60 * 60 * 1000),
      latestUntilMessage: `Видача не пізніше ніж через ${MAX_PICKUP_HOURS} години після додавання товару`,
    });
    const fields: Record<string, string> = {};
    for (const issue of issues) fields[issue.path] ??= issue.message;

    // Booked pieces stay reserved: the new total is booked + available
    if (booked + next.qtyLeft > 999) {
      fields.quantity = `Разом із заброньованими (${booked}) — не більше 999`;
    }

    // Buyers who already booked were promised this pickup time: it may only grow
    const { rows: liveRows } = await client.query<{ count: number }>(LIVE_RESERVATIONS_SQL, [
      offerId,
    ]);
    if (liveRows[0].count > 0) {
      if (next.pickupFrom.getTime() > current.pickup_from.getTime()) {
        fields.pickupFrom = 'Є бронювання: початок видачі можна лише зробити раніше';
      }
      if (next.pickupUntil.getTime() < current.pickup_until.getTime()) {
        fields.pickupUntil = 'Є бронювання: час видачі можна лише подовжити';
      }
    }

    if (Object.keys(fields).length > 0) {
      throw new HttpError(400, 'Перевірте поля форми', fields);
    }

    const photoUrl = newPhotoUrl ?? (input.removePhoto ? null : current.photo_url);

    const { rows: updated } = await client.query<OfferRow>(
      `UPDATE offers AS o
          SET title = $3, description = $4, category = $5, photo_url = $6,
              price_kop = $7, old_price_kop = $8,
              qty_total = $9::int + $10::int, qty_left = $10::int,
              pickup_from = $11, pickup_until = $12
        WHERE o.id = $1::bigint AND o.venue_id = $2::bigint
       RETURNING ${OFFER_FIELDS}`,
      [
        offerId,
        venueId,
        next.title,
        next.description,
        next.category,
        photoUrl,
        next.price,
        next.oldPrice,
        booked,
        next.qtyLeft,
        next.pickupFrom,
        next.pickupUntil,
      ],
    );

    await client.query('COMMIT');
    return {
      offer: toOfferDto(updated[0]),
      replacedPhotoUrl:
        current.photo_url && current.photo_url !== photoUrl ? current.photo_url : null,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Takes the offer off sale: buyers no longer see it, bookings made before stay valid.
// Calling it twice is fine: an already withdrawn offer is returned as is.
export async function withdrawOffer(venueId: string, offerId: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query<LockedOfferRow>(
      `SELECT ${OFFER_FIELDS}, o.status::text AS raw_status
         FROM offers o
        WHERE o.id = $1::bigint AND o.venue_id = $2::bigint
          FOR UPDATE`,
      [offerId, venueId],
    );
    const current = rows[0];
    if (!current) throw new HttpError(404, OFFER_NOT_FOUND);

    let row: OfferRow = current;
    if (current.raw_status === 'active') {
      if (current.pickup_until.getTime() <= Date.now()) {
        throw new HttpError(409, 'Час видачі вже минув, товар і так не продається');
      }
      const { rows: updated } = await client.query<OfferRow>(
        `UPDATE offers AS o SET status = 'withdrawn'
          WHERE o.id = $1::bigint
         RETURNING ${OFFER_FIELDS}`,
        [offerId],
      );
      row = updated[0];
    } else if (current.raw_status !== 'withdrawn') {
      throw new HttpError(409, 'Товар уже не продається');
    }

    const { rows: liveRows } = await client.query<{ count: number }>(LIVE_RESERVATIONS_SQL, [
      offerId,
    ]);

    await client.query('COMMIT');
    return { offer: toOfferDto(row), liveReservations: liveRows[0].count };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// True if another offer still shows this photo (e.g. a copy made by "repeat yesterday")
export async function isPhotoUsed(photoUrl: string): Promise<boolean> {
  const { rows } = await pool.query('SELECT 1 FROM offers WHERE photo_url = $1 LIMIT 1', [
    photoUrl,
  ]);
  return rows.length > 0;
}
