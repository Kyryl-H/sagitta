import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bulkOffersSchema,
  createMenuItemSchema,
  discountedPrice,
  updateMenuItemSchema,
} from '../src/menu/menu.schemas.js';
import { updateVenueSchema } from '../src/venues/venue.schemas.js';
import { fieldErrors } from '../src/utils/validation.js';

const until = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

test('menu item: form values parsed, default quantity is 1', () => {
  const parsed = createMenuItemSchema.parse({
    title: ' Круасан ',
    category: 'bakery',
    regularPrice: '42,50',
    description: '',
  });
  assert.equal(parsed.title, 'Круасан');
  assert.equal(parsed.regularPrice, 4250);
  assert.equal(parsed.defaultQuantity, 1);
  assert.equal(parsed.description, undefined);
});

test('menu item edit: only sent fields, empty description removes it', () => {
  assert.deepEqual(updateMenuItemSchema.parse({ description: '', defaultQuantity: '5' }), {
    description: null,
    defaultQuantity: 5,
    removePhoto: false,
  });
  assert.equal(updateMenuItemSchema.safeParse({ regularPrice: '0' }).success, false);
});

test('discounted price: whole hryvnias when possible, never above the regular price', () => {
  assert.equal(discountedPrice(8500, 50), 4200);
  assert.equal(discountedPrice(4250, 30), 2900);
  assert.equal(discountedPrice(150, 50), 75); // below 1 ₴: the service rejects it
});

test('bulk: discount 10–90, items unique, errors keyed by row', () => {
  const ok = bulkOffersSchema.safeParse({
    items: [
      { menuItemId: '1', quantity: 3 },
      { menuItemId: 2, quantity: '5', price: '20' },
    ],
    discountPercent: '50',
    pickupUntil: until,
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data?.items[1].menuItemId, '2');
  assert.equal(ok.data?.items[1].price, 2000);

  const bad = bulkOffersSchema.safeParse({
    items: [
      { menuItemId: '1', quantity: 3 },
      { menuItemId: '1', quantity: 0 },
    ],
    discountPercent: 95,
    pickupUntil: until,
  });
  assert.equal(bad.success, false);
  const fields = fieldErrors(bad.error);
  assert.ok(fields['items.1']);
  assert.ok(fields.discountPercent);

  assert.equal(
    bulkOffersSchema.safeParse({ items: [], discountPercent: 50, pickupUntil: until }).success,
    false,
  );
});

test('venue edit: lat and lng go together and stay in Zhytomyr', () => {
  assert.deepEqual(updateVenueSchema.parse({ openingHours: 'Пн–Нд 8–20' }), {
    openingHours: 'Пн–Нд 8–20',
    removePhoto: false,
  });
  assert.deepEqual(updateVenueSchema.parse({ lat: '50.25', lng: 28.66 }), {
    lat: 50.25,
    lng: 28.66,
    removePhoto: false,
  });
  const onlyLat = updateVenueSchema.safeParse({ lat: '50.25' });
  assert.equal(fieldErrors(onlyLat.error!).location, 'Оберіть точку на карті');
  const kyiv = updateVenueSchema.safeParse({ lat: 50.45, lng: 30.52 });
  assert.equal(fieldErrors(kyiv.error!).location, 'Точка має бути в межах Житомира');
  assert.deepEqual(updateVenueSchema.parse({ payoutIban: '' }), {
    payoutIban: null,
    removePhoto: false,
  });
});
