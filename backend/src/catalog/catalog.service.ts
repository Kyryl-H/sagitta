import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import {
  OFFER_STATUS_SQL,
  offerPublicFields,
  type OfferBaseRow,
  type OfferStatus,
} from '../offers/offer.dto.js';
import type { CatalogQuery } from './catalog.schemas.js';
import { findDistrict } from './districts.js';
import { likePattern } from '../utils/sql.js';

// Great-circle distance in km between the venue and the point ($1 lat, $2 lng).
// For a city this is precise enough, and no PostGIS is needed.
const DISTANCE_KM = `CASE WHEN $1::float8 IS NULL THEN NULL ELSE
  6371 * 2 * asin(sqrt(
    power(sin(radians(v.lat - $1::float8) / 2), 2) +
    cos(radians($1::float8)) * cos(radians(v.lat)) * power(sin(radians(v.lng - $2::float8) / 2), 2)
  )) END`;

// Shared with favorites (favorites.service.ts)
export const CATALOG_FIELDS = `o.id, o.title, o.description, o.category, o.photo_url, o.price_kop, o.old_price_kop,
  o.qty_left, o.pickup_from, o.pickup_until,
  v.id AS venue_id, v.name AS venue_name, v.address AS venue_address, v.lat AS venue_lat, v.lng AS venue_lng`;

// What a buyer may see: offer is active, not expired, not sold out, venue passed moderation
export const VISIBLE = `o.status = 'active' AND o.qty_left > 0 AND o.pickup_until > now() AND v.status = 'verified'`;

export type CatalogRow = OfferBaseRow & {
  venue_id: string;
  venue_name: string;
  venue_address: string;
  venue_lat: number;
  venue_lng: number;
  distance_km: number | null;
};

export function toCatalogDto(row: CatalogRow) {
  return {
    ...offerPublicFields(row),
    distanceKm: row.distance_km === null ? null : Math.round(row.distance_km * 10) / 10,
    venue: {
      id: row.venue_id,
      name: row.venue_name,
      address: row.venue_address,
      lat: row.venue_lat,
      lng: row.venue_lng,
    },
  };
}

// Point from geolocation wins; otherwise the center of the chosen district; otherwise no distance.
// `origin` carries its coordinates, so the map can center on the point distances are counted from.
function resolveOrigin(query: CatalogQuery) {
  if (query.lat !== null && query.lng !== null) {
    return {
      lat: query.lat,
      lng: query.lng,
      origin: { type: 'point' as const, lat: query.lat, lng: query.lng },
    };
  }

  if (query.district) {
    const district = findDistrict(query.district);

    return {
      lat: district.lat,
      lng: district.lng,
      origin: {
        type: 'district' as const,
        district: district.code,
        name: district.name,
        lat: district.lat,
        lng: district.lng,
      },
    };
  }

  return { lat: null, lng: null, origin: null };
}

// Start of a Kyiv calendar day as timestamptz: 0 = today, 1 = tomorrow.
// The server runs in UTC, so "today" must be counted in Europe/Kyiv.
const kyivDayStart = (days: number) =>
  `(((now() AT TIME ZONE 'Europe/Kyiv')::date + ${days})::timestamp AT TIME ZONE 'Europe/Kyiv')`;

// "Pick up today / tomorrow": the pickup window overlaps that Kyiv day.
// Visible offers already end in the future, so for today only the start needs checking.
const PICKUP_SQL = `($8::text = 'any'
  OR ($8::text = 'today' AND o.pickup_from < ${kyivDayStart(1)})
  OR ($8::text = 'tomorrow' AND o.pickup_from < ${kyivDayStart(2)} AND o.pickup_until > ${kyivDayStart(1)}))`;

// Whitelisted ORDER BY: it's never built from user input
const ORDER_BY = {
  nearest: 'distance_km ASC NULLS LAST, pickup_until ASC, id',
  ending: 'pickup_until ASC, id',
  cheapest: 'price_kop ASC, id',
  discount: 'price_kop::float8 / old_price_kop ASC, id',
} as const;

export async function listCatalog(query: CatalogQuery) {
  const { lat, lng, origin } = resolveOrigin(query);

  // "Nearest" needs a point; without one the most useful order is "ends soonest"
  const sort =
    query.sort === 'nearest' || !query.sort ? (origin ? 'nearest' : 'ending') : query.sort;

  // One extra row tells us if there is a next page
  const { rows } = await pool.query<CatalogRow>(
    `WITH c AS (
       SELECT ${CATALOG_FIELDS}, ${DISTANCE_KM} AS distance_km
         FROM offers o
         JOIN venues v ON v.id = o.venue_id
        WHERE ${VISIBLE}
          AND ($3::offer_category IS NULL OR o.category = $3::offer_category)
          AND ($7::text IS NULL OR o.title ILIKE $7 ESCAPE '\\' OR v.name ILIKE $7 ESCAPE '\\')
          AND ${PICKUP_SQL}
     )
     SELECT * FROM c
      WHERE $4::float8 IS NULL OR distance_km <= $4::float8
      ORDER BY ${ORDER_BY[sort]}
      LIMIT $5 OFFSET $6`,
    [
      lat,
      lng,
      query.category ?? null,
      origin ? query.radiusKm : null,
      query.limit + 1,
      query.offset,
      query.q ? likePattern(query.q) : null,
      query.pickup,
    ],
  );

  const hasMore = rows.length > query.limit;

  return {
    offers: rows.slice(0, query.limit).map(toCatalogDto),
    origin,
    sort,
    hasMore,
  };
}

// Offer page: also shows sold out / expired offers, but only from verified venues
export async function getCatalogOffer(offerId: string) {
  const { rows } = await pool.query<
    CatalogRow & {
      status: OfferStatus;
      venue_phone: string;
      venue_opening_hours: string;
      venue_photo_url: string | null;
    }
  >(
    `SELECT ${CATALOG_FIELDS}, NULL::float8 AS distance_km,
            ${OFFER_STATUS_SQL} AS status,
            v.phone AS venue_phone, v.opening_hours AS venue_opening_hours, v.photo_url AS venue_photo_url
       FROM offers o
       JOIN venues v ON v.id = o.venue_id
      WHERE o.id = $1::bigint AND v.status = 'verified'`,
    [offerId],
  );

  const row = rows[0];

  if (!row) {
    throw new HttpError(404, 'Товар не знайдено');
  }

  const dto = toCatalogDto(row);

  return {
    ...dto,
    status: row.status,
    venue: {
      ...dto.venue,
      phone: row.venue_phone,
      openingHours: row.venue_opening_hours,
      photoUrl: row.venue_photo_url,
    },
  };
}

type PublicVenueRow = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  opening_hours: string;
  photo_url: string | null;
};

// Venue page for buyers: public contacts and what can be picked up now.
// Not verified (pending, rejected, archived) looks the same as missing: 404.
export async function getPublicVenue(venueId: string) {
  const [venueResult, offersResult] = await Promise.all([
    pool.query<PublicVenueRow>(
      `SELECT v.id, v.name, v.address, v.lat, v.lng, v.phone, v.opening_hours, v.photo_url
         FROM venues v
        WHERE v.id = $1::bigint AND v.status = 'verified'`,
      [venueId],
    ),
    pool.query<CatalogRow>(
      `SELECT ${CATALOG_FIELDS}, NULL::float8 AS distance_km
         FROM offers o
         JOIN venues v ON v.id = o.venue_id
        WHERE o.venue_id = $1::bigint AND ${VISIBLE}
        ORDER BY o.pickup_until ASC, o.id
        LIMIT 100`,
      [venueId],
    ),
  ]);

  const venue = venueResult.rows[0];

  if (!venue) {
    throw new HttpError(404, 'Заклад не знайдено');
  }

  return {
    venue: {
      id: venue.id,
      name: venue.name,
      address: venue.address,
      lat: venue.lat,
      lng: venue.lng,
      phone: venue.phone,
      openingHours: venue.opening_hours,
      photoUrl: venue.photo_url,
    },
    offers: offersResult.rows.map(toCatalogDto),
  };
}
