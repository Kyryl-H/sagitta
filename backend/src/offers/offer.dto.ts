import { OFFER_CATEGORIES, type OfferCategory } from './categories.js';

// Status as buyers and venues see it, computed on read (alias "o" = offers):
// an active offer past its pickup time is "expired" right away, without waiting for the cron job (#30);
// an active offer with nothing left is "sold_out". The boundary matches the catalog filter
// (pickup_until > now() is still visible), so an offer is never both listed and "expired".
export const OFFER_STATUS_SQL = `CASE
    WHEN o.status = 'active' AND o.pickup_until <= now() THEN 'expired'
    WHEN o.status = 'active' AND o.qty_left = 0 THEN 'sold_out'
    ELSE o.status::text
  END`;

export type OfferStatus = 'active' | 'sold_out' | 'expired' | 'withdrawn' | 'donated';

// Columns every offer DTO needs
export type OfferBaseRow = {
  id: string;
  title: string;
  description: string | null;
  category: OfferCategory;
  photo_url: string | null;
  price_kop: number;
  old_price_kop: number;
  qty_left: number;
  pickup_from: Date;
  pickup_until: Date;
};

// Fields shared by the venue dashboard, the catalog and the offer page.
// Money stays in kopecks (integers); the frontend formats it as "49,90 грн".
export function offerPublicFields(row: OfferBaseRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    categoryLabel: OFFER_CATEGORIES[row.category],
    photoUrl: row.photo_url,
    priceKop: row.price_kop,
    oldPriceKop: row.old_price_kop,
    discountPercent: Math.round((1 - row.price_kop / row.old_price_kop) * 100),
    qtyLeft: row.qty_left,
    pickupFrom: row.pickup_from,
    pickupUntil: row.pickup_until,
  };
}
