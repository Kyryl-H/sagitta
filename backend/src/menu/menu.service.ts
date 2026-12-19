import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import { MAX_PICKUP_HOURS, offerRuleIssues, type OfferRuleIssue } from '../offers/offer.schemas.js';
import { OFFER_FIELDS, toOfferDto, type OfferRow } from '../offers/offer.service.js';
import {
  discountedPrice,
  type BulkOffersInput,
  type CreateMenuItemInput,
  type UpdateMenuItemInput,
} from './menu.schemas.js';

// A real menu of leftovers is short; the limit stops a script from filling the table
export const MAX_MENU_ITEMS = 200;

const MENU_FIELDS = `m.id, m.venue_id, m.title, m.description, m.category, m.photo_url,
  m.regular_price_kop, m.default_quantity, m.created_at, m.updated_at`;

// An offer from this menu item that buyers can still book right now
const ACTIVE_OFFER_SQL = `(
  SELECT json_build_object('id', o.id::text, 'qtyLeft', o.qty_left, 'pickupUntil', o.pickup_until)
    FROM offers o
   WHERE o.menu_item_id = m.id AND o.status = 'active' AND o.qty_left > 0 AND o.pickup_until > now()
   ORDER BY o.pickup_until DESC
   LIMIT 1
) AS active_offer`;

type MenuItemRow = {
  id: string;
  venue_id: string;
  title: string;
  description: string | null;
  category: string;
  photo_url: string | null;
  regular_price_kop: number;
  default_quantity: number;
  created_at: Date;
  updated_at: Date;
  active_offer?: { id: string; qtyLeft: number; pickupUntil: string } | null;
};

function toMenuItemDto(row: MenuItemRow) {
  return {
    id: row.id,
    venueId: row.venue_id,
    title: row.title,
    description: row.description,
    category: row.category,
    photoUrl: row.photo_url,
    regularPriceKop: row.regular_price_kop,
    defaultQuantity: row.default_quantity,
    // Already on sale from this item: the menu shows it instead of a checkbox
    activeOffer: row.active_offer ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const NOT_FOUND = 'Позицію меню не знайдено';

export async function listMenu(venueId: string) {
  const { rows } = await pool.query<MenuItemRow>(
    `SELECT ${MENU_FIELDS}, ${ACTIVE_OFFER_SQL}
       FROM menu_items m
      WHERE m.venue_id = $1::bigint
      ORDER BY m.category, lower(m.title), m.id`,
    [venueId],
  );
  return rows.map(toMenuItemDto);
}

export async function createMenuItem(
  venueId: string,
  input: CreateMenuItemInput,
  photoUrl: string | null,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock the venue row: two fast requests can't both pass the size limit
    await client.query('SELECT 1 FROM venues WHERE id = $1::bigint FOR UPDATE', [venueId]);
    const { rows: count } = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM menu_items WHERE venue_id = $1::bigint',
      [venueId],
    );
    if (count[0].count >= MAX_MENU_ITEMS) {
      throw new HttpError(409, `У меню може бути до ${MAX_MENU_ITEMS} позицій`);
    }

    const { rows } = await client.query<MenuItemRow>(
      `INSERT INTO menu_items AS m (venue_id, title, description, category, photo_url,
                                    regular_price_kop, default_quantity)
       VALUES ($1::bigint, $2, $3, $4, $5, $6, $7)
       RETURNING ${MENU_FIELDS}`,
      [
        venueId,
        input.title,
        input.description ?? null,
        input.category,
        photoUrl,
        input.regularPrice,
        input.defaultQuantity,
      ],
    );
    await client.query('COMMIT');
    return toMenuItemDto(rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export type UpdateMenuItemResult = {
  item: ReturnType<typeof toMenuItemDto>;
  replacedPhotoUrl: string | null; // no longer shown by this item (maybe still by offers)
};

// Offers already posted from this item keep their own copy of the data
export async function updateMenuItem(
  venueId: string,
  itemId: string,
  input: UpdateMenuItemInput,
  newPhotoUrl: string | null,
): Promise<UpdateMenuItemResult> {
  const { rows: current } = await pool.query<MenuItemRow>(
    `SELECT ${MENU_FIELDS} FROM menu_items m WHERE m.id = $1::bigint AND m.venue_id = $2::bigint`,
    [itemId, venueId],
  );
  const item = current[0];
  if (!item) throw new HttpError(404, NOT_FOUND);

  const photoUrl = newPhotoUrl ?? (input.removePhoto ? null : item.photo_url);

  const { rows } = await pool.query<MenuItemRow>(
    `UPDATE menu_items AS m
        SET title = $3, description = $4, category = $5, photo_url = $6,
            regular_price_kop = $7, default_quantity = $8
      WHERE m.id = $1::bigint AND m.venue_id = $2::bigint
     RETURNING ${MENU_FIELDS}, ${ACTIVE_OFFER_SQL}`,
    [
      itemId,
      venueId,
      input.title ?? item.title,
      input.description === undefined ? item.description : input.description,
      input.category ?? item.category,
      photoUrl,
      input.regularPrice ?? item.regular_price_kop,
      input.defaultQuantity ?? item.default_quantity,
    ],
  );
  if (!rows[0]) throw new HttpError(404, NOT_FOUND);

  return {
    item: toMenuItemDto(rows[0]),
    replacedPhotoUrl: item.photo_url && item.photo_url !== photoUrl ? item.photo_url : null,
  };
}

// Returns the photo of the deleted item, so the caller can clean it up if nothing else uses it
export async function deleteMenuItem(venueId: string, itemId: string): Promise<string | null> {
  const { rows } = await pool.query<{ photo_url: string | null }>(
    'DELETE FROM menu_items WHERE id = $1::bigint AND venue_id = $2::bigint RETURNING photo_url',
    [itemId, venueId],
  );
  if (!rows[0]) throw new HttpError(404, NOT_FOUND);
  return rows[0].photo_url;
}

// ---------- "Post all" ----------

// Turns ticked menu items into offers in one transaction: all of them are posted or none.
// Shared pickup window and discount; quantity (and optionally price) per item.
export async function postMenuItems(venueId: string, userId: string, input: BulkOffersInput) {
  const now = Date.now();
  const pickupFrom = input.pickupFrom ?? new Date(now);
  const fields: Record<string, string> = {};

  // The window is the same for every item: check it once
  const windowIssues = offerRuleIssues({
    price: 1,
    oldPrice: 2,
    pickupFrom,
    pickupUntil: input.pickupUntil,
    checkPickupFrom: input.pickupFrom !== null,
    latestUntil: new Date(now + MAX_PICKUP_HOURS * 60 * 60 * 1000),
    latestUntilMessage: `Видача не пізніше ніж через ${MAX_PICKUP_HOURS} години`,
    now,
  });
  windowIssues.forEach((issue: OfferRuleIssue) => (fields[issue.path] ??= issue.message));
  if (Object.keys(fields).length) throw new HttpError(400, 'Перевірте поля форми', fields);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the ticked items (and only this venue's): a parallel "Post all" waits for us,
    // then sees our offers as already on sale
    const ids = input.items.map((item) => item.menuItemId);
    const { rows: menuRows } = await client.query<MenuItemRow>(
      `SELECT ${MENU_FIELDS}, ${ACTIVE_OFFER_SQL}
         FROM menu_items m
        WHERE m.venue_id = $1::bigint AND m.id = ANY($2::bigint[])
          FOR UPDATE OF m`,
      [venueId, ids],
    );
    const byId = new Map(menuRows.map((row) => [row.id, row]));

    const planned = input.items.map((item, index) => {
      const menuItem = byId.get(item.menuItemId);
      const key = `items.${index}`;

      if (!menuItem) {
        fields[key] = 'Позиції немає в меню цього закладу';
        return null;
      }
      if (menuItem.active_offer) {
        fields[key] = `«${menuItem.title}» уже в продажу. Змініть наявну пропозицію.`;
        return null;
      }

      const price =
        item.price ?? discountedPrice(menuItem.regular_price_kop, input.discountPercent);
      if (price < 100) {
        fields[key] = `«${menuItem.title}»: ціна зі знижкою менша за 1 грн`;
        return null;
      }
      if (price >= menuItem.regular_price_kop) {
        fields[key] = `«${menuItem.title}»: ціна має бути меншою за звичайну`;
        return null;
      }

      return { menuItem, price, quantity: item.quantity };
    });

    if (Object.keys(fields).length) throw new HttpError(400, 'Перевірте позиції', fields);

    const offers = [];
    for (const plan of planned) {
      if (!plan) continue;
      const { rows } = await client.query<OfferRow>(
        `INSERT INTO offers AS o (venue_id, menu_item_id, title, description, category, photo_url,
                                  price_kop, old_price_kop, qty_total, qty_left,
                                  pickup_from, pickup_until, created_by)
         VALUES ($1::bigint, $2::bigint, $3, $4, $5, $6, $7, $8, $9::int, $9::int, $10, $11, $12::bigint)
         RETURNING ${OFFER_FIELDS}`,
        [
          venueId,
          plan.menuItem.id,
          plan.menuItem.title,
          plan.menuItem.description,
          plan.menuItem.category,
          plan.menuItem.photo_url,
          plan.price,
          plan.menuItem.regular_price_kop,
          plan.quantity,
          pickupFrom,
          input.pickupUntil,
          userId,
        ],
      );
      offers.push(toOfferDto(rows[0]));
    }

    await client.query('COMMIT');
    return offers;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
