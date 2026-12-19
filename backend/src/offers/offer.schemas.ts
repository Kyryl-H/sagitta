import { z } from 'zod';
import { parseUahToKop } from '../utils/money.js';
import { parseKyivDateTime } from '../utils/kyiv-time.js';
import { textField } from '../utils/validation.js';
import { OFFER_CATEGORY_VALUES } from './categories.js';

// Limits from the business rules
export const MIN_SELL_TIME_MINUTES = 15; // buyer needs time to book, pay and come
export const MAX_PICKUP_HOURS = 24;
export const MAX_PRICE_KOP = 50_000 * 100;

// Multipart forms send every field as text, so values are parsed by hand.
// Every z.unknown() here is .optional(): in zod v4 a missing key would otherwise fail
// with "expected nonoptional" before our transform can answer in Ukrainian (or return null).
export const money = (missing: string) =>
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
export const quantity = z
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

export const dateTime = (missing: string | null) =>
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
export const description = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  textField({
    required: 'Опис занадто короткий',
    max: 500,
    tooLong: 'Опис до 500 символів',
    multiline: true,
  }).optional(),
);

// Field parsers shared by creating and editing an offer
export const offerFields = {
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
  // Optional on create: by default the pickup window starts right now
  pickupFrom: dateTime(null),
  pickupUntil: dateTime('Вкажіть, до котрої можна забрати'),
};

export type OfferRuleIssue = { path: 'oldPrice' | 'pickupFrom' | 'pickupUntil'; message: string };

export type OfferRuleInput = {
  price: number;
  oldPrice: number;
  pickupFrom: Date;
  pickupUntil: Date;
  // false when editing keeps the start that was saved before (it may already be in the past)
  checkPickupFrom: boolean;
  // The latest allowed end of pickup: 24 hours from creation (the DB checks the same)
  latestUntil: Date;
  latestUntilMessage: string;
  now?: number;
};

// Cross-field rules of an offer (prices, pickup window), for both create and edit
export function offerRuleIssues(input: OfferRuleInput): OfferRuleIssue[] {
  const issues: OfferRuleIssue[] = [];
  const now = input.now ?? Date.now();
  const from = input.pickupFrom.getTime();
  const until = input.pickupUntil.getTime();

  if (input.oldPrice <= input.price) {
    issues.push({ path: 'oldPrice', message: 'Звичайна ціна має бути більшою за ціну зі знижкою' });
  }

  // 5 minutes of slack for a form that was open for a while
  if (input.checkPickupFrom && from < now - 5 * 60 * 1000) {
    issues.push({ path: 'pickupFrom', message: 'Початок видачі не може бути в минулому' });
  }

  if (until <= now) {
    issues.push({ path: 'pickupUntil', message: 'Час видачі вже минув' });
  } else if (until <= from) {
    issues.push({ path: 'pickupUntil', message: 'Кінець видачі має бути пізніше за початок' });
  } else if (until < now + MIN_SELL_TIME_MINUTES * 60 * 1000) {
    issues.push({
      path: 'pickupUntil',
      message: `Залиште покупцям щонайменше ${MIN_SELL_TIME_MINUTES} хвилин`,
    });
  } else if (until > input.latestUntil.getTime()) {
    issues.push({ path: 'pickupUntil', message: input.latestUntilMessage });
  }

  return issues;
}

export const createOfferSchema = z
  .object(offerFields)
  // Cross-field rules (prices, pickup window)
  .superRefine(
    (value, ctx) => {
      const now = Date.now();
      const issues = offerRuleIssues({
        price: value.price,
        oldPrice: value.oldPrice,
        pickupFrom: value.pickupFrom ?? new Date(now),
        pickupUntil: value.pickupUntil,
        checkPickupFrom: true,
        latestUntil: new Date(now + MAX_PICKUP_HOURS * 60 * 60 * 1000),
        latestUntilMessage: `Видача не пізніше ніж через ${MAX_PICKUP_HOURS} години`,
        now,
      });
      for (const issue of issues) {
        ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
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

// Edit: every field is optional, only the sent ones change.
// Cross-field rules need the saved offer, so they run in the service (offerRuleIssues).
type OfferFieldName = keyof typeof offerFields;

export type UpdateOfferInput = {
  title?: string;
  // null = remove the description (the form sent an empty field)
  description?: string | null;
  category?: CreateOfferInput['category'];
  price?: number;
  oldPrice?: number;
  // How many are available from now on (already booked pieces are not counted)
  quantity?: number;
  pickupFrom?: Date;
  pickupUntil?: Date;
  removePhoto: boolean;
};

const EDITABLE_FIELDS: OfferFieldName[] = [
  'title',
  'description',
  'category',
  'price',
  'oldPrice',
  'quantity',
  'pickupFrom',
  'pickupUntil',
];

export const updateOfferSchema = z
  .record(z.string(), z.unknown())
  .transform((body, ctx): UpdateOfferInput => {
    const result: Record<string, unknown> = {};

    for (const key of EDITABLE_FIELDS) {
      if (!(key in body) || body[key] === undefined) continue;
      const value = body[key];

      // An emptied description field removes the description
      if (
        key === 'description' &&
        (value === null || (typeof value === 'string' && !value.trim()))
      ) {
        result.description = null;
        continue;
      }
      // An emptied start keeps the saved one (a start can't be removed)
      if (key === 'pickupFrom' && (value === null || value === '')) continue;

      const parsed = offerFields[key].safeParse(value);
      if (parsed.success) {
        result[key] = parsed.data;
      } else {
        ctx.addIssue({ code: 'custom', path: [key], message: parsed.error.issues[0].message });
      }
    }

    const removePhoto =
      body.removePhoto === true || body.removePhoto === 'true' || body.removePhoto === 'on';
    return { ...result, removePhoto } as UpdateOfferInput;
  });
