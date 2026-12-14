import { z } from 'zod';
import { normalizePhone } from '../utils/phone.js';

const phone = z
  .string({ error: 'Вкажіть номер телефону' })
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Номер має бути у форматі +380XXXXXXXXX' });
      return z.NEVER;
    }
    return normalized;
  });

export const registerSchema = z.object({
  name: z
    .string({ error: "Вкажіть ім'я" })
    .trim()
    .min(1, "Вкажіть ім'я")
    .max(100, "Ім'я занадто довге"),
  phone,
  password: z
    .string({ error: 'Вкажіть пароль' })
    .min(8, 'Пароль має містити щонайменше 8 символів')
    .max(128, 'Пароль занадто довгий'),
  // Venue owners register as "venue", the venue itself is created later (onboarding)
  role: z.enum(['buyer', 'venue']).default('buyer'),
  // Checkbox can come as true, "true" or "on"
  termsAccepted: z.preprocess(
    (value) => value === true || value === 'true' || value === 'on',
    z.literal(true, { error: 'Потрібно погодитися з умовами та політикою' }),
  ),
});

export const loginSchema = z.object({
  phone,
  // Same max as on register: a 100 KB "password" would only waste argon2 time
  password: z
    .string({ error: 'Вкажіть пароль' })
    .min(1, 'Вкажіть пароль')
    .max(128, 'Пароль занадто довгий'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

// { phone: 'message', password: 'message' } so the form can show errors next to fields
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!result[key]) result[key] = issue.message;
  }
  return result;
}
