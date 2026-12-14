// "49", "49.9", "49,90" or 49.9 -> 4990 kopecks. Parsed as text, so no float rounding errors.
export function parseUahToKop(value: unknown): number | null {
  let text: string | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
  if (typeof value === 'string') text = value.trim().replace(',', '.');
  if (!text || !/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;

  const [uah, kop = ''] = text.split('.');
  return Number(uah) * 100 + Number(kop.padEnd(2, '0'));
}
