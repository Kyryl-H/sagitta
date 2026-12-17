import { z } from 'zod';
import { parseUahToKop } from '../utils/money.js';
import { parseKyivDateTime } from '../utils/kyiv-time.js';
import { textField } from '../utils/validation.js';
import { OFFER_CATEGORY_VALUES } from './categories.js';

// Limits from the business rules
export const MIN_SELL_TIME_MINUTES = 15; // buyer needs time to book, pay and come
export const MAX_PICKUP_HOURS = 24;
const MAX_PRICE_KOP = 50_000 * 100;

// Multipart forms send every field as text, so values are parsed by hand.
// Every z.unknown() here is .optional(): in zod v4 a missing key would otherwise fail
// with "expected nonoptional" before our transform can answer in Ukrainian (or return null).
const money = (missing: string) =>
  z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === '') {
        ctx.addIssue({ code: 'custom', message: missing });
        return z.NEVER;
      }
      const kop = parseUahToKop(value);
      if (kop === null || kop < 100 || kop > MAX_PRICE_KOP) {
        ctx.addIssue({
          code: 'custom',
          message: 'Ціна від 1 до 50 000 грн, до двох знаків після коми',
        });
        return z.NEVER;
      }
      return kop;
    });

// Strings only as plain digits: Number() would also accept "0x10" (16) and "1e2" (100)
const quantity = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    let number: unknown = value;
    if (typeof value === 'string') {
      const text = value.trim();
      number = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
    }
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 999) {
      ctx.addIssue({ code: 'custom', message: 'Кількість — ціле число від 1 до 999' });
      return z.NEVER;
    }
    return number;
  });

const dateTime = (missing: string | null) =>
  z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === '') {
        if (missing === null) return null;
        ctx.addIssue({ code: 'custom', message: missing });
        return z.NEVER;
      }
      const date = parseKyivDateTime(value);
      if (!date) {
        ctx.addIssue({ code: 'custom', message: 'Невірний формат дати й часу' });
        return z.NEVER;
      }
      return date;
    });

// Empty description from a form = no description
const description = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  textField({
    required: 'Опис занадто короткий',
    max: 500,
    tooLong: 'Опис до 500 символів',
    multiline: true,
  }).optional(),
);

export const createOfferSchema = z
  .object({
    title: textField({
      required: 'Вкажіть назву товару',
      max: 120,
      tooLong: 'Назва до 120 символів',
    }),
    description,
    category: z.enum(OFFER_CATEGORY_VALUES, {
      error: 'Оберіть категорію',
    }),
    price: money('Вкажіть ціну зі знижкою'),
    oldPrice: money('Вкажіть звичайну ціну'),
    quantity,
    // Optional: by default the pickup window starts right now
    pickupFrom: dateTime(null),
    pickupUntil: dateTime('Вкажіть, до котрої можна забрати'),
  })
  // Cross-field rules (prices, pickup window)
  .superRefine(
    (value, ctx) => {
      if (value.oldPrice <= value.price) {
        ctx.addIssue({
          code: 'custom',
          path: ['oldPrice'],
          message: 'Звичайна ціна має бути більшою за ціну зі знижкою',
        });
      }

      const now = Date.now();
      const from = value.pickupFrom ? value.pickupFrom.getTime() : now;
      const until = value.pickupUntil.getTime();

      // 5 minutes of slack for a form that was open for a while
      if (from < now - 5 * 60 * 1000) {
        ctx.addIssue({
          code: 'custom',
          path: ['pickupFrom'],
          message: 'Початок видачі не може бути в минулому',
        });
      }
      if (until <= now) {
        ctx.addIssue({ code: 'custom', path: ['pickupUntil'], message: 'Час видачі вже минув' });
      } else if (until <= from) {
        ctx.addIssue({
          code: 'custom',
          path: ['pickupUntil'],
          message: 'Кінець видачі має бути пізніше за початок',
        });
      } else if (until < now + MIN_SELL_TIME_MINUTES * 60 * 1000) {
        ctx.addIssue({
          code: 'custom',
          path: ['pickupUntil'],
          message: `Залиште покупцям щонайменше ${MIN_SELL_TIME_MINUTES} хвилин`,
        });
      } else if (until > now + MAX_PICKUP_HOURS * 60 * 60 * 1000) {
        ctx.addIssue({
          code: 'custom',
          path: ['pickupUntil'],
          message: `Видача не пізніше ніж через ${MAX_PICKUP_HOURS} години`,
        });
      }
    },
    {
      // zod v4 skips object-level checks once any field fails hard (title, category...).
      // Run them anyway when the fields they use are valid, so all errors show at once.
      // A field that failed holds zod's { status: 'aborted' } marker, not a number or Date.
      when: (payload) => {
        const v = payload.value as Record<string, unknown> | null;
        if (!v || typeof v !== 'object') return false;
        return (
          typeof v.price === 'number' &&
          typeof v.oldPrice === 'number' &&
          v.pickupUntil instanceof Date &&
          (v.pickupFrom === null || v.pickupFrom instanceof Date)
        );
      },
    },
  )
  .transform((value) => ({ ...value, pickupFrom: value.pickupFrom ?? new Date() }));

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
