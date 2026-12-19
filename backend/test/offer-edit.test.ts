import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offerRuleIssues, updateOfferSchema } from '../src/offers/offer.schemas.js';
import { publicIdFromUrl } from '../src/utils/cloudinary.js';

const HOUR = 60 * 60 * 1000;
const now = Date.parse('2026-12-19T10:00:00Z');
const at = (hours: number) => new Date(now + hours * HOUR);

const base = {
  price: 2500,
  oldPrice: 6000,
  pickupFrom: at(-1),
  pickupUntil: at(3),
  checkPickupFrom: false,
  latestUntil: at(20),
  latestUntilMessage: 'too late',
  now,
};

test('edit rules: a saved start in the past is fine, a new one is not', () => {
  assert.deepEqual(offerRuleIssues(base), []);
  const issues = offerRuleIssues({ ...base, checkPickupFrom: true });
  assert.deepEqual(
    issues.map((i) => i.path),
    ['pickupFrom'],
  );
});

test('edit rules: prices and the 24-hour limit from creation', () => {
  assert.deepEqual(
    offerRuleIssues({ ...base, oldPrice: 2500 }).map((i) => i.path),
    ['oldPrice'],
  );
  const late = offerRuleIssues({ ...base, pickupUntil: at(21) });
  assert.deepEqual(late, [{ path: 'pickupUntil', message: 'too late' }]);
  assert.equal(offerRuleIssues({ ...base, pickupUntil: at(0.1) })[0].path, 'pickupUntil');
});

test('update schema: only sent fields, empty description removes it', () => {
  const result = updateOfferSchema.safeParse({
    title: ' Круасани ',
    description: '',
    price: '20,5',
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.data, {
    title: 'Круасани',
    description: null,
    price: 2050,
    removePhoto: false,
  });
});

test('update schema: an empty start keeps the saved one, removePhoto from a form', () => {
  const result = updateOfferSchema.safeParse({ pickupFrom: '', removePhoto: 'on' });
  assert.equal(result.success, true);
  assert.deepEqual(result.data, { removePhoto: true });
});

test('update schema: every bad field gets its own error', () => {
  const result = updateOfferSchema.safeParse({ quantity: '0', category: 'pizza', title: '' });
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues.map((i) => i.path[0]).sort(), [
    'category',
    'quantity',
    'title',
  ]);
});

test('cloudinary public id: only our folder, never other hosts', () => {
  const ours = 'https://res.cloudinary.com/demo/image/upload/v1700000000/izhyk/offers/abc123.jpg';
  assert.equal(publicIdFromUrl(ours, 'izhyk/offers'), 'izhyk/offers/abc123');
  const other = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/food.jpg';
  assert.equal(publicIdFromUrl(other, 'izhyk/offers'), null);
  assert.equal(publicIdFromUrl('https://example.com/izhyk/offers/a.jpg', 'izhyk/offers'), null);
});
