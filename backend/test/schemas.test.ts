import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldErrors, textField } from '../src/utils/validation.js';
import { createOfferSchema } from '../src/offers/offer.schemas.js';
import { catalogQuerySchema } from '../src/catalog/catalog.schemas.js';

const inHours = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

test('textField trims text and rejects control characters', () => {
  const name = textField({ required: 'Вкажіть назву', max: 10 });
  assert.equal(name.parse('  Круасан '), 'Круасан');
  assert.equal(name.safeParse('Кафе\u0000').success, false); // Postgres can't store \u0000
  assert.equal(name.safeParse('   ').success, false);
  assert.equal(name.safeParse('дуже довга назва').success, false);
});

test('offer: valid form gives kopecks and a default pickup start', () => {
  const result = createOfferSchema.safeParse({
    title: 'Круасани',
    category: 'bakery',
    price: '25,50',
    oldPrice: '60',
    quantity: '6',
    pickupUntil: inHours(3),
  });
  assert.equal(result.success, true);
  assert.equal(result.data.price, 2550);
  assert.equal(result.data.oldPrice, 6000);
  assert.equal(result.data.quantity, 6);
  assert.ok(result.data.pickupFrom instanceof Date); // optional field defaults to "now"
});

test('offer: old price must be higher than the discounted one', () => {
  const result = createOfferSchema.safeParse({
    title: 'Круасани',
    category: 'bakery',
    price: '60',
    oldPrice: '25',
    quantity: '6',
    pickupUntil: inHours(3),
  });
  assert.equal(result.success, false);
  assert.ok('oldPrice' in fieldErrors(result.error));
});

test('offer: rejects hex/exponent quantity and a pickup time in the past', () => {
  const result = createOfferSchema.safeParse({
    title: 'Круасани',
    category: 'bakery',
    price: '25',
    oldPrice: '60',
    quantity: '0x10',
    pickupUntil: inHours(-1),
  });
  assert.equal(result.success, false);
  assert.ok('quantity' in fieldErrors(result.error));
});

test('offer: pickup window is limited to 24 hours', () => {
  const result = createOfferSchema.safeParse({
    title: 'Круасани',
    category: 'bakery',
    price: '25',
    oldPrice: '60',
    quantity: '6',
    pickupUntil: inHours(30),
  });
  assert.equal(result.success, false);
  assert.ok('pickupUntil' in fieldErrors(result.error));
});

test('catalog: district query with defaults', () => {
  const result = catalogQuerySchema.safeParse({ district: 'polova' });
  assert.equal(result.success, true);
  assert.equal(result.data.district, 'polova');
  assert.equal(result.data.limit, 30);
  assert.equal(result.data.offset, 0);
});

test('catalog: accepts full-precision geolocation', () => {
  const result = catalogQuerySchema.safeParse({
    lat: '50.25471234567891',
    lng: '28.658712345678912',
  });
  assert.equal(result.success, true);
});

test('catalog: rejects half a point, unknown values and repeated params', () => {
  assert.equal(catalogQuerySchema.safeParse({ lat: '50.25' }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ district: 'moon' }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ category: 'pizza' }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ category: ['bakery', 'dessert'] }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ limit: '1000' }).success, false);
});
