import { z } from 'zod';
import { OFFER_CATEGORY_VALUES } from '../offers/categories.js';
import { dateTime, description, money, quantity } from '../offers/offer.schemas.js';
import { textField } from '../utils/validation.js';

// Fields of a menu item. Same parsers as offers: forms are multipart, everything comes as text.
const menuItemFields = {
  title: textField({ required: 'Вкажіть назву', max: 120, tooLong: 'Назва до 120 символів' }),
  description,
  category: z.enum(OFFER_CATEGORY_VALUES, { error: 'Оберіть категорію' }),
  // The usual price: an offer posted from the menu shows it crossed out
  regularPrice: money('Вкажіть звичайну ціну'),
  // Suggested quantity for "Post all"; can be changed before posting
  defaultQuantity: quantity,
};

export const createMenuItemSchema = z.object({
  ...menuItemFields,
  // Not given = 1
  defaultQuantity: z.preprocess(
    (value) => (value === undefined || value === null || value === '' ? 1 : value),
    quantity,
  ),
});

export type CreateMenuItemInput = z.infer<typeof createMenuItemSchema>;

export type UpdateMenuItemInput = {
  title?: string;
  description?: string | null; // null = remove
  category?: CreateMenuItemInput['category'];
  regularPrice?: number;
  defaultQuantity?: number;
  removePhoto: boolean;
};

const EDITABLE = ['title', 'description', 'category', 'regularPrice', 'defaultQuantity'] as const;

// Edit: only sent fields change; an emptied description removes it
export const updateMenuItemSchema = z
  .record(z.string(), z.unknown())
  .transform((body, ctx): UpdateMenuItemInput => {
    const result: Record<string, unknown> = {};

    for (const key of EDITABLE) {
      if (!(key in body) || body[key] === undefined) continue;
      const value = body[key];

      if (
        key === 'description' &&
        (value === null || (typeof value === 'string' && !value.trim()))
      ) {
        result.description = null;
        continue;
      }

      const parsed = menuItemFields[key].safeParse(value);
      if (parsed.success) {
        result[key] = parsed.data;
      } else {
        ctx.addIssue({ code: 'custom', path: [key], message: parsed.error.issues[0].message });
      }
    }

    const removePhoto =
      body.removePhoto === true || body.removePhoto === 'true' || body.removePhoto === 'on';
    return { ...result, removePhoto } as UpdateMenuItemInput;
  });

// ---------- "Post all": offers from ticked menu items ----------

export const MAX_BULK_ITEMS = 100;

// JSON body: { items: [{ menuItemId, quantity, price? }], discountPercent, pickupFrom?, pickupUntil }
// price (optional) overrides the discount for one item.
const bulkItem = z.object({
  menuItemId: z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = String(value);
    if (!/^[1-9]\d{0,17}$/.test(text)) {
      ctx.addIssue({ code: 'custom', message: 'Невідома позиція меню' });
      return z.NEVER;
    }
    return text;
  }),
  quantity,
  price: money('Вкажіть ціну').optional(),
});

export const bulkOffersSchema = z
  .object({
    items: z
      .array(bulkItem, { error: 'Оберіть позиції меню' })
      .min(1, 'Оберіть хоча б одну позицію')
      .max(MAX_BULK_ITEMS, `За раз — до ${MAX_BULK_ITEMS} позицій`),
    discountPercent: z
      .union([z.number(), z.string()], { error: 'Вкажіть знижку' })
      .transform((value, ctx) => {
        const number = typeof value === 'string' ? Number(value.trim()) : value;
        if (!Number.isInteger(number) || number < 10 || number > 90) {
          ctx.addIssue({ code: 'custom', message: 'Знижка — ціле число від 10 до 90%' });
          return z.NEVER;
        }
        return number;
      }),
    pickupFrom: dateTime(null),
    pickupUntil: dateTime('Вкажіть, до котрої можна забрати'),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.items.forEach((item, index) => {
      if (seen.has(item.menuItemId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'menuItemId'],
          message: 'Позиція вибрана двічі',
        });
      }
      seen.add(item.menuItemId);
    });
  });

export type BulkOffersInput = z.infer<typeof bulkOffersSchema>;

// Discounted price in kopecks, rounded down to whole hryvnias when that still leaves at least 1 ₴:
// 85 ₴ at -50% = 42 ₴, not 42,50 ₴ (prices on shelves are round). The caller checks the 1 ₴ minimum.
export function discountedPrice(regularKop: number, discountPercent: number): number {
  const exact = Math.floor((regularKop * (100 - discountPercent)) / 100);
  const rounded = Math.floor(exact / 100) * 100;
  return rounded >= 100 ? rounded : exact;
}
