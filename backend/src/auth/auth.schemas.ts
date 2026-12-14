import { z } from 'zod';
import { normalizePhone } from '../utils/phone.js';
import { checkbox, textField } from '../utils/validation.js';

// Shared with other forms (venue onboarding)
export const phoneSchema = z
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
  name: textField({ required: "Вкажіть ім'я", max: 100, tooLong: "Ім'я занадто довге" }),
  phone: phoneSchema,
  password: z
    .string({ error: 'Вкажіть пароль' })
    .min(8, 'Пароль має містити щонайменше 8 символів')
    .max(128, 'Пароль занадто довгий'),
  // Venue owners register as "venue", the venue itself is created later (onboarding)
  role: z.enum(['buyer', 'venue']).default('buyer'),
  termsAccepted: checkbox('Потрібно погодитися з умовами та політикою'),
});

export const loginSchema = z.object({
  phone: phoneSchema,
  // Same max as on register: a 100 KB "password" would only waste argon2 time
  password: z
    .string({ error: 'Вкажіть пароль' })
    .min(1, 'Вкажіть пароль')
    .max(128, 'Пароль занадто довгий'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
