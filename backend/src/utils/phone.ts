// Brings any Ukrainian mobile number to one format: +380XXXXXXXXX
// Accepts "0671234567", "380671234567", "+38 (067) 123-45-67" and so on.
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');

  if (digits.length === 10 && digits.startsWith('0')) {
    return `+38${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('380')) {
    return `+${digits}`;
  }
  return null;
}
