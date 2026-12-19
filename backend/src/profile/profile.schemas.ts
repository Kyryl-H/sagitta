import { z } from 'zod';
import { textField } from '../utils/validation.js';

export const updateProfileSchema = z.object({
  name: textField({ required: "Вкажіть ім'я", max: 100, tooLong: "Ім'я занадто довге" }),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Вкажіть поточний пароль' })
      .min(1, 'Вкажіть поточний пароль')
      .max(128, 'Пароль занадто довгий'),
    // Same rules as on registration
    newPassword: z
      .string({ error: 'Вкажіть новий пароль' })
      .min(8, 'Пароль має містити щонайменше 8 символів')
      .max(128, 'Пароль занадто довгий'),
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    path: ['newPassword'],
    message: 'Новий пароль має відрізнятися від поточного',
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
