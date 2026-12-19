import { z } from 'zod';
import { phoneSchema } from '../auth/auth.schemas.js';
import { isValidUaIban, normalizeIban } from '../utils/iban.js';
import { checkbox, textField } from '../utils/validation.js';

// MVP works only in Zhytomyr: a point outside this box is almost surely a misclick on the map
export const ZHYTOMYR_BOUNDS = {
  minLat: 50.18,
  maxLat: 50.33,
  minLng: 28.52,
  maxLng: 28.8,
};

// The map sends a number or a numeric string. Anything else (empty, null, array, "50,25") -> null
function toCoordinate(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value.trim());
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

// null and "" mean "not given" (optional on onboarding, required later before the first payout)
// .optional(): in zod v4 a missing key would otherwise fail as "nonoptional"
const payoutIban = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') {
      ctx.addIssue({ code: 'custom', message: 'Перевірте IBAN' });
      return z.NEVER;
    }
    if (!value.trim()) return null;
    const iban = normalizeIban(value);
    if (!isValidUaIban(iban)) {
      ctx.addIssue({ code: 'custom', message: 'Перевірте IBAN: UA і 27 цифр' });
      return z.NEVER;
    }
    return iban;
  });

// Field parsers shared by onboarding (create) and editing
const venueFields = {
  name: textField({
    required: 'Вкажіть назву закладу',
    max: 100,
    tooLong: 'Назва занадто довга',
  }),
  address: textField({
    required: 'Вкажіть адресу',
    min: 5,
    max: 200,
    tooLong: 'Адреса занадто довга',
  }),
  phone: phoneSchema,
  openingHours: textField({ required: 'Вкажіть години роботи', min: 3, max: 100 }),
  payoutIban,
};

// Point on the map: both numbers, inside Zhytomyr. null = the error is already in `message`.
function checkLocation(
  latValue: unknown,
  lngValue: unknown,
): { lat: number; lng: number } | { message: string } {
  const lat = toCoordinate(latValue);
  const lng = toCoordinate(lngValue);
  if (lat === null || lng === null) return { message: 'Оберіть точку на карті' };
  const b = ZHYTOMYR_BOUNDS;
  if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) {
    return { message: 'Точка має бути в межах Житомира' };
  }
  return { lat, lng };
}

export const createVenueSchema = z
  .object({
    ...venueFields,
    // Checked together below, so every map error lands under one key: "location"
    lat: z.unknown().optional(),
    lng: z.unknown().optional(),
    qualityAccepted: checkbox('Потрібно підтвердити вимоги до якості продукції'),
  })
  .superRefine(
    (value, ctx) => {
      const location = checkLocation(value.lat, value.lng);
      if ('message' in location) {
        ctx.addIssue({ code: 'custom', path: ['location'], message: location.message });
      }
    },
    {
      // zod v4 skips object-level checks once a field fails hard (phone, IBAN, checkbox).
      // Run anyway, so the map error shows together with the others, not after they are fixed.
      when: (payload) =>
        typeof payload.value === 'object' &&
        payload.value !== null &&
        !Array.isArray(payload.value),
    },
  )
  // Runs only when everything above passed, so both coordinates are valid numbers here
  .transform((value) => ({
    ...value,
    lat: toCoordinate(value.lat) as number,
    lng: toCoordinate(value.lng) as number,
  }));

export const rejectVenueSchema = z.object({
  reason: textField({ required: 'Вкажіть причину відмови', min: 3, max: 500, multiline: true }),
});

export type CreateVenueInput = z.infer<typeof createVenueSchema>;

// ---------- Editing (venue owner) ----------

export type UpdateVenueInput = {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  openingHours?: string;
  payoutIban?: string | null; // null = remove
  removePhoto: boolean;
};

const EDITABLE = ['name', 'address', 'phone', 'openingHours', 'payoutIban'] as const;

// multipart/form-data or JSON; only sent fields change. lat and lng go together ("location").
export const updateVenueSchema = z
  .record(z.string(), z.unknown())
  .transform((body, ctx): UpdateVenueInput => {
    const result: Record<string, unknown> = {};

    for (const key of EDITABLE) {
      if (!(key in body) || body[key] === undefined) continue;
      const parsed = venueFields[key].safeParse(body[key]);
      if (parsed.success) {
        result[key] = parsed.data;
      } else {
        ctx.addIssue({ code: 'custom', path: [key], message: parsed.error.issues[0].message });
      }
    }

    if (body.lat !== undefined || body.lng !== undefined) {
      const location = checkLocation(body.lat, body.lng);
      if ('message' in location) {
        ctx.addIssue({ code: 'custom', path: ['location'], message: location.message });
      } else {
        result.lat = location.lat;
        result.lng = location.lng;
      }
    }

    const removePhoto =
      body.removePhoto === true || body.removePhoto === 'true' || body.removePhoto === 'on';
    return { ...result, removePhoto } as UpdateVenueInput;
  });
