import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone } from '../src/utils/phone.js';

test('brings any Ukrainian number to +380XXXXXXXXX', () => {
  assert.equal(normalizePhone('0671234567'), '+380671234567');
  assert.equal(normalizePhone('380671234567'), '+380671234567');
  assert.equal(normalizePhone('+38 (067) 123-45-67'), '+380671234567');
  assert.equal(normalizePhone('0412 42 15 31'), '+380412421531'); // Zhytomyr landline
});

test('rejects numbers that are not Ukrainian', () => {
  for (const value of ['12345', '+1 202 555 0100', '067123456', '+3806712345678', '']) {
    assert.equal(normalizePhone(value), null, `expected null for ${value}`);
  }
});
