import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidUaIban, normalizeIban } from '../src/utils/iban.js';

const VALID = 'UA213223130000026007233566001';

test('normalizes spaces, dashes and case', () => {
  assert.equal(normalizeIban('ua21 3223-1300 0002 6007 2335 6600 1'), VALID);
});

test('accepts a valid Ukrainian IBAN', () => {
  assert.equal(isValidUaIban(VALID), true);
});

test('rejects a typo (checksum) and wrong format', () => {
  assert.equal(isValidUaIban('UA213223130000026007233566002'), false); // last digit changed
  assert.equal(isValidUaIban('UA21322313000002600723356600'), false); // 26 digits
  assert.equal(isValidUaIban('PL213223130000026007233566001'), false); // not UA
});
