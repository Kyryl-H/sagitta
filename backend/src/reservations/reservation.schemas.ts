import { z } from 'zod';

// A buyer can hold at most this many unpaid + paid bookings at once,
// so nobody locks a whole venue's stock with bookings they never pay for
export const MAX_LIVE_RESERVATIONS = 3;
// Pieces in one booking
export const MAX_QUANTITY = 20;
// Minutes to pay before the booking is released (also limited by the DB check)
export const PAY_MINUTES = 15;

// Platform commission: 10% of the order, at least 5 UAH, never more than the order itself
export function commissionKop(totalKop: number): number {
  return Math.min(totalKop, Math.max(500, Math.round(totalKop * 0.1)));
}

const id = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,18}$/, 'Пропозицію не знайдено'));

export const createReservationSchema = z.object({
  offerId: id,
  quantity: z.coerce
    .number({ error: 'Вкажіть кількість' })
    .int('Кількість має бути цілим числом')
    .min(1, 'Мінімум 1 шт.')
    .max(MAX_QUANTITY, `Не більше ${MAX_QUANTITY} шт. в одній броні`),
});
export type CreateReservationInput = z.infer<typeof createReservationSchema>;

// The 4-digit pickup code the buyer shows at the venue
export const pickupCodeSchema = z.object({
  code: z
    .string({ error: 'Введіть код' })
    .trim()
    .regex(/^\d{4}$/, 'Код складається з 4 цифр'),
});

export const VENUE_SCOPES = ['active', 'today', 'all'] as const;
export type VenueScope = (typeof VENUE_SCOPES)[number];
