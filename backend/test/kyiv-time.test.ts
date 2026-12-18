import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKyivDateTime } from '../src/utils/kyiv-time.js';

test('reads datetime-local values as Kyiv winter time (UTC+2)', () => {
  assert.equal(parseKyivDateTime('2026-12-14T19:00')?.toISOString(), '2026-12-14T17:00:00.000Z');
});

test('reads datetime-local values as Kyiv summer time (UTC+3)', () => {
  assert.equal(parseKyivDateTime('2026-07-01T12:00')?.toISOString(), '2026-07-01T09:00:00.000Z');
});

test('trusts an explicit time zone', () => {
  assert.equal(
    parseKyivDateTime('2026-12-14T19:00:00+02:00')?.toISOString(),
    '2026-12-14T17:00:00.000Z',
  );
  assert.equal(
    parseKyivDateTime('2026-12-14T17:00:00Z')?.toISOString(),
    '2026-12-14T17:00:00.000Z',
  );
});

test('rejects impossible dates and junk', () => {
  for (const value of ['2026-02-31T10:00', '2026-12-14T25:00', 'tomorrow', '', 123, null]) {
    assert.equal(parseKyivDateTime(value), null, `expected null for ${JSON.stringify(value)}`);
  }
});
