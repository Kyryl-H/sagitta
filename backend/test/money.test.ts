import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUahToKop } from '../src/utils/money.js';

test('parses prices in hryvnias to kopecks', () => {
  assert.equal(parseUahToKop('49'), 4900);
  assert.equal(parseUahToKop('49.9'), 4990);
  assert.equal(parseUahToKop('49,90'), 4990);
  assert.equal(parseUahToKop(' 120 '), 12000);
  assert.equal(parseUahToKop('0.01'), 1);
});

test('accepts numbers without float rounding errors', () => {
  assert.equal(parseUahToKop(49.9), 4990);
  assert.equal(parseUahToKop(0.29), 29); // 0.29 * 100 = 28.999999999999996 with float math
});

test('rejects invalid prices', () => {
  for (const value of ['1.234', '-5', 'abc', '', '1 000', '1e3', null, undefined, {}]) {
    assert.equal(parseUahToKop(value), null, `expected null for ${JSON.stringify(value)}`);
  }
});
