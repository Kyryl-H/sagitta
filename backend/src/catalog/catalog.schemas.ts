import { z } from 'zod';
import { OFFER_CATEGORY_VALUES } from '../offers/categories.js';
import { DISTRICT_CODES } from './districts.js';

// Query strings are always text: "50.25", not 50.25.
// Up to 15 decimals: String(position.coords.latitude) in the browser often gives 13-15.
const NUMBER = /^-?\d{1,3}(\.\d{1,15})?$/;

// ?category=a&category=b arrives as an array: answer in Ukrainian before the field's own checks
function single<T extends z.ZodType>(schema: T) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (Array.isArray(value)) {
        ctx.addIssue({ code: 'custom', message: 'Вкажіть одне значення' });
        return z.NEVER;
      }
      return value;
    })
    .pipe(schema);
}

const optionalNumber = (min: number, max: number, message: string) =>
  single(
    z
      .string()
      .optional()
      .transform((value, ctx) => {
        if (value === undefined || value.trim() === '') return null;
        const text = value.trim();
        const number = Number(text);
        if (!NUMBER.test(text) || number < min || number > max) {
          ctx.addIssue({ code: 'custom', message });
          return z.NEVER;
        }
        return number;
      }),
  );

const optionalInt = (min: number, max: number, fallback: number, message: string) =>
  single(
    z
      .string()
      .optional()
      .transform((value, ctx) => {
        if (value === undefined || value.trim() === '') return fallback;
        if (!/^\d{1,4}$/.test(value.trim()) || +value < min || +value > max) {
          ctx.addIssue({ code: 'custom', message });
          return z.NEVER;
        }
        return Number(value);
      }),
  );

// GET /api/offers?lat=&lng=  or  ?district=polova, plus optional filters
export const catalogQuerySchema = z
  .object({
    lat: optionalNumber(-90, 90, 'Невірна широта'),
    lng: optionalNumber(-180, 180, 'Невірна довгота'),
    district: single(z.enum(DISTRICT_CODES, { error: 'Невідомий район' }).optional()),
    category: single(z.enum(OFFER_CATEGORY_VALUES, { error: 'Невідома категорія' }).optional()),
    radiusKm: optionalNumber(0.5, 30, 'Радіус від 0,5 до 30 км'),
    limit: optionalInt(1, 100, 30, 'limit від 1 до 100'),
    offset: optionalInt(0, 5000, 0, 'offset від 0 до 5000'),
  })
  .superRefine((value, ctx) => {
    // A point needs both coordinates
    if ((value.lat === null) !== (value.lng === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['lat'],
        message: 'Потрібні обидві координати: lat і lng',
      });
    }
  });

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;
