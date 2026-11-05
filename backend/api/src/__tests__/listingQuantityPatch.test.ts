/**
 * The seller-authored half of listing availability.
 *
 * Migration 392 added `listings.quantity_available` (INTEGER NOT NULL DEFAULT 1,
 * CHECK >= 0) and `POST /listings` accepts `quantityAvailable`. That left the edit
 * path — `PATCH /listings/:id` and the seller-hub batch edit, which share
 * `listingPatchSchema` — silently stripping the field: a seller could set stock at
 * creation and never change it.
 *
 * This is a source-guard test, the same convention `offerFloor.test.ts` and the
 * quantity-create test use: the patch route lives inline in `src/index.ts` and
 * importing it boots the server and its pools, so the guard reads the real bodies.
 * It pins the three places a patchable field must exist to reach the database:
 *   1. `listingPatchSchema` (what the client may send),
 *   2. `LISTING_EDIT_PATCH_COLUMNS` (the batch-edit camelCase → column map), and
 *   3. the `add('quantity_available', …)` call in the PATCH route.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { LISTING_EDIT_PATCH_COLUMNS, listingPatchSchema } from '../lib/listingPatch.js';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const indexSource = readFileSync(path.join(SRC, 'index.ts'), 'utf8');
const patchSource = readFileSync(path.join(SRC, 'lib/listingPatch.ts'), 'utf8');

test('quantityAvailable is an accepted patch key, bounded to the column CHECK', () => {
  assert.ok(
    /quantityAvailable:\s*z\.number\(\)\.int\(\)\.min\(0\)\.max\(999\)/.test(patchSource),
    'listingPatchSchema must accept an integer quantityAvailable in 0..999',
  );
  // 0 is out-of-stock, not an error: the column CHECK only forbids negatives.
  assert.equal(listingPatchSchema.parse({ quantityAvailable: 0 }).quantityAvailable, 0);
  assert.equal(listingPatchSchema.parse({ quantityAvailable: 3 }).quantityAvailable, 3);
  assert.throws(() => listingPatchSchema.parse({ quantityAvailable: -1 }));
  assert.throws(() => listingPatchSchema.parse({ quantityAvailable: 1000 }));
  assert.throws(() => listingPatchSchema.parse({ quantityAvailable: 1.5 }));
});

test('the batch-edit column map carries quantityAvailable → quantity_available', () => {
  assert.equal(
    (LISTING_EDIT_PATCH_COLUMNS as Record<string, string>).quantityAvailable,
    'quantity_available',
  );
});

test('the PATCH route writes quantity_available from the parsed payload', () => {
  assert.ok(
    /add\('quantity_available', payload\.quantityAvailable\);/.test(indexSource),
    'PATCH /listings/:listingId must map quantityAvailable to the quantity_available column',
  );
});

test('the purchase path now decrements stock — only at payment settlement', () => {
  // Migration 392 deliberately shipped storage only. The decrement follow-up
  // has now landed, so the old "no decrement exists" guard is wrong — but the
  // property worth keeping is narrower and stronger: there is exactly ONE
  // place in index.ts that subtracts stock, it lives inside the paid-order
  // settlement helper, and POST /orders (which reserves the listing) never
  // decrements. That keeps a stray `quantity_available -` in a checkout
  // handler from quietly double-counting a sale.
  const helperStart = indexSource.indexOf('async function decrementListingStockForPaidOrder');
  assert.ok(helperStart >= 0, 'the settlement stock helper must exist');

  // The helper sits between the paid-transition function and the failure
  // path; anything outside this slice must not decrement.
  const helperEnd = indexSource.indexOf('async function markIntentFailed', helperStart);
  assert.ok(helperEnd > helperStart, 'the settlement stock helper must be locatable');
  const outsideHelper = indexSource.slice(0, helperStart) + indexSource.slice(helperEnd);
  assert.equal(
    /quantity_available\s*-\s*/i.test(outsideHelper),
    false,
    'quantity_available may only be decremented by the settlement helper',
  );

  const helper = indexSource.slice(helperStart, helperEnd);
  assert.match(helper, /quantity_available = GREATEST\(0, quantity_available - \$2\)/);
  assert.match(helper, /WHERE id = \$1/);

  // Creating the order/reservation validates stock but never moves it —
  // expiry/cancel is therefore a no-op on stock by construction.
  assert.equal(
    /quantity_available\s*-\s*/i.test(
      indexSource.slice(
        indexSource.indexOf("app.post('/orders', async"),
        indexSource.indexOf("app.patch('/orders/:orderId/checkout'"),
      ),
    ),
    false,
    'POST /orders must not decrement stock — it only reserves the listing',
  );
});
