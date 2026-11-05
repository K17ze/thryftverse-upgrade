/**
 * Buyer order LIST must state units.
 *
 * A previous frontend pass found the gap and correctly refused to fabricate it: the
 * order DETAIL endpoint already returned `quantity` from `quote_snapshot`, but the
 * `GET /users/:userId/orders` list projection did not, so a 3x order looked
 * identical to a 1x order until the buyer opened it.
 *
 * The fix is the same frozen-snapshot read the detail route uses
 * (`orderQuantityFromSnapshot`), so the two endpoints cannot disagree and no new
 * column or migration is involved. This guard pins the projection line; the frontend
 * half is covered by the rendered purchase-history test.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { orderQuantityFromSnapshot } from '../lib/orderPricing.js';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const indexSource = readFileSync(path.join(SRC, 'index.ts'), 'utf8');

test('the route helper defaults a snapshot-less legacy order to one unit', () => {
  // Behaviour of the shared helper the list route now calls — legacy rows keep
  // reading as single-unit instead of rendering a fabricated multi-unit count.
  assert.equal(orderQuantityFromSnapshot(null), 1);
  assert.equal(orderQuantityFromSnapshot({}), 1);
  assert.equal(orderQuantityFromSnapshot({ quantity: 3 }), 3);
  assert.equal(orderQuantityFromSnapshot({ quantity: 0 }), 1, 'zero is not a purchasable count');
});

test('the buyer order list projects quantity from the frozen snapshot', () => {
  const routeStart = indexSource.indexOf("app.get('/users/:userId/orders'");
  assert.ok(routeStart > 0, 'the buyer order list route must exist');
  const routeSource = indexSource.slice(routeStart, indexSource.indexOf('\n  app.', routeStart + 10));

  assert.match(
    routeSource,
    /quantity:\s*orderQuantityFromSnapshot\(row\.quote_snapshot\)/,
    'the list row must carry the same quantity the detail endpoint reads',
  );
  // The underlying column has to be selected, or the projection silently reads
  // undefined on every row.
  assert.match(routeSource, /o\.quote_snapshot/);
});

test('both order endpoints read quantity from the same helper', () => {
  // Detail + list: one definition of "how many units", never a second parser.
  const uses = indexSource.match(/orderQuantityFromSnapshot\(/g) ?? [];
  assert.ok(uses.length >= 2, `expected detail and list to share the helper; saw ${uses.length} uses`);
});
