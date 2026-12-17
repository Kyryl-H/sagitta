import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogQuerySchema } from '../src/catalog/catalog.schemas.js';
import { likePattern } from '../src/catalog/catalog.service.js';

test('catalog: search is trimmed, empty search is ignored, pickup defaults to any', () => {
  const result = catalogQuerySchema.parse({ q: '  круасан ' });
  assert.equal(result.q, 'круасан');
  assert.equal(result.pickup, 'any');
  assert.equal(result.sort, undefined);
  assert.equal(catalogQuerySchema.parse({ q: '   ' }).q, null);
});

test('catalog: unknown pickup, unknown sort and too long search are rejected', () => {
  assert.equal(catalogQuerySchema.safeParse({ pickup: 'yesterday' }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ sort: 'random' }).success, false);
  assert.equal(catalogQuerySchema.safeParse({ q: 'х'.repeat(61) }).success, false);
});

test('catalog: ILIKE wildcards in search are escaped', () => {
  assert.equal(likePattern('круасан'), '%круасан%');
  assert.equal(likePattern('100%'), '%100\\%%');
  assert.equal(likePattern('a_b\\c'), '%a\\_b\\\\c%');
});
