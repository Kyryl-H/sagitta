import { z } from 'zod';
import { HttpError } from './http-error.js';

// { phone: 'message', password: 'message' } so the form can show errors next to fields
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    // Lists get the index: ['items', 2, 'quantity'] -> "items.2" (the row to highlight)
    const key =
      typeof issue.path[1] === 'number'
        ? `${String(issue.path[0])}.${issue.path[1]}`
        : String(issue.path[0] ?? 'form');
    if (!result[key]) result[key] = issue.message;
  }
  return result;
}

// Checkbox can come as true, "true" or "on"
export function checkbox(message: string) {
  return z.preprocess(
    (value) => value === true || value === 'true' || value === 'on',
    z.literal(true, { error: message }),
  );
}

// Postgres text can't hold \u0000 (the query fails with 500), and other control
// characters only break layouts. Multi-line fields keep tab and line breaks.
const CONTROL_CHARS_SINGLE_LINE = /[\u0000-\u001F\u007F]/;
const CONTROL_CHARS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

type TextFieldOptions = {
  required: string; // message for a missing or too short value
  max: number;
  min?: number; // default 1
  tooLong?: string;
  multiline?: boolean;
};

// Trimmed user text without control characters
export function textField({
  required,
  max,
  min = 1,
  tooLong = 'Занадто довгий текст',
  multiline = false,
}: TextFieldOptions) {
  const forbidden = multiline ? CONTROL_CHARS_MULTILINE : CONTROL_CHARS_SINGLE_LINE;
  return z
    .string({ error: required })
    .trim()
    .refine((value) => !forbidden.test(value), 'Текст містить недопустимі символи')
    .min(min, required)
    .max(max, tooLong);
}

// Route ids are bigint in the DB: anything else is "not found", never a 500 from the cast
export function parseIdParam(value: unknown, notFoundMessage: string): string {
  const id = String(value ?? '');
  if (!/^\d{1,18}$/.test(id)) throw new HttpError(404, notFoundMessage);
  return id;
}
