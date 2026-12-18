// The app works in Zhytomyr, but the server on Render runs in UTC.
// <input type="datetime-local"> sends "2026-12-14T19:00" without a time zone,
// so such values are read as Kyiv time, not server time.
const KYIV_TZ = 'Europe/Kyiv';

const kyivFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: KYIV_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

// How far Kyiv is ahead of UTC at this moment (+2h in winter, +3h in summer)
function kyivOffsetMs(date: Date): number {
  const parts: Record<string, string> = {};
  for (const part of kyivFormatter.formatToParts(date)) parts[part.type] = part.value;
  const asUtc = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

export function parseKyivDateTime(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();

  // Full ISO with Z or +02:00: the zone is explicit, trust it
  if (WITH_ZONE.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const match = LOCAL.exec(text);
  if (!match) return null;
  const [, y, mo, d, h, mi, s = '0'] = match;
  if (+h > 23 || +mi > 59 || +s > 59) return null;

  const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  // Reject impossible dates like 2026-02-31 (Date.UTC would roll them over)
  const check = new Date(naive);
  if (check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d) return null;

  // Second pass handles the night when clocks change
  let utc = naive - kyivOffsetMs(new Date(naive));
  utc = naive - kyivOffsetMs(new Date(utc));
  return new Date(utc);
}
