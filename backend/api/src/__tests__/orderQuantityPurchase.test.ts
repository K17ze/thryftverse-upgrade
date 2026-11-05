/**
 * orderQuantityPurchase — the buyer-authored half of listing stock.
 *
 * Migration 392 and `listingQuantityPatch.test.ts` pin how a seller declares
 * stock. This file pins what happens when a buyer takes some of it:
 *
 *  1. POST /orders accepts an optional integer `quantity` (default 1, 1..999)
 *     and folds it into the idempotency request hash.
 *  2. The stock gate reads `listings.quantity_available` under the SAME
 *     `FOR UPDATE` row lock the checkout transaction already takes, and
 *     rejects an over-request with 409 `INSUFFICIENT_STOCK` plus the count.
 *  3. The order total is unit price × quantity through the shared
 *     integer-pence pricing path. Postage stays one shipment; the protection
 *     fee and bundle discount scale with the extended merchandise subtotal.
 *  4. Payment settlement decrements stock by the frozen quantity EXACTLY
 *     ONCE — guarded by the `UPDATE orders ... WHERE status = 'created'`
 *     transition — and never below zero. Stock reaching zero leaves the
 *     listing 'sold' (the existing status model); leftover stock reactivates
 *     a direct marketplace listing.
 *  5. A reservation expiry/cancel never touches stock: the create path only
 *     validates, and the decrement cannot be reached without the paid row.
 *
 * The routes live inline in src/index.ts, so this follows the source-guard
 * convention of `listingQuantityAvailability.test.ts`: it reads the real
 * handler bodies and runs without a database.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeCheckoutOrderPricing,
  isDirectMarketplaceCheckoutSnapshot,
  orderQuantityFromSnapshot,
} from '../lib/orderPricing.js';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const indexSource = readFileSync(path.join(SRC, 'index.ts'), 'utf8');
const collapse = (source: string) => source.replace(/\s+/g, ' ');

/** Slice one source region; every guarded region must exist. */
function slice(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `source block start not found: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `source block end not found after ${start}: ${end}`);
  return source.slice(from, to);
}

const postOrders = slice(
  indexSource,
  "app.post('/orders', async",
  "app.patch('/orders/:orderId/checkout'",
);
const patchCheckout = slice(
  indexSource,
  "app.patch('/orders/:orderId/checkout'",
  "app.post('/orders/:orderId/pay'",
);
const settle = slice(
  indexSource,
  'async function settlePaymentIntent',
  'async function markIntentFailed',
);
const stockHelper = slice(
  indexSource,
  'async function decrementListingStockForPaidOrder',
  'async function markIntentFailed',
);

// ── POST /orders — input contract ───────────────────────────────────────────

test('POST /orders accepts optional integer quantity 1..999 defaulting to 1', () => {
  const create = collapse(postOrders);
  assert.ok(
    create.includes('quantity: z.number().int().min(1).max(999).optional()'),
    'the route must parse an optional integer quantity bounded by the listing CHECK',
  );
  assert.ok(
    create.includes('const requestedQuantity = payload.quantity ?? 1;'),
    'absent quantity must resolve to the single-unit default server-side',
  );

  // The quantity is part of the request's idempotency identity: a replay with
  // a different count must be a payload mismatch, not a silent single-unit
  // replay of an order the buyer asked to buy multiple of.
  const hash = create.slice(
    create.indexOf('const requestHash = computeRequestHash({'),
    create.indexOf('const quoteVersion = COMMERCE_CHECKOUT_QUOTE_VERSION;'),
  );
  assert.match(hash, /quantity:\s*requestedQuantity/, 'requestHash must include quantity');
});

// ── POST /orders — lock + stock check ordering ──────────────────────────────

test('the stock gate reads quantity under the listing FOR UPDATE lock', () => {
  const create = collapse(postOrders);
  const listingRead = create.indexOf(
    'SELECT id, seller_id, price_gbp, status, category, brand, shipping_payer, quantity_available FROM listings WHERE id = $1 LIMIT 1 FOR UPDATE',
  );
  assert.ok(listingRead > -1, 'the checkout listing read must select stock under FOR UPDATE');

  const gate = create.indexOf('listing.quantity_available < requestedQuantity');
  assert.ok(gate > listingRead, 'stock must be checked after/under the locked read');

  // The gate runs after the reservation-conflict branch returns an own-order
  // resume, so resuming an already-priced order is never re-judged — and
  // before any row that consumes the quantity (quote snapshot/insert).
  const conflictReturn = create.lastIndexOf("code: 'LISTING_CHECKOUT_RESERVED'");
  assert.ok(conflictReturn > -1 && gate > conflictReturn);
  const snapshotQuantity = create.indexOf('quantity: requestedQuantity,', gate);
  assert.ok(snapshotQuantity > gate, 'the priced quantity is frozen only after the gate passes');
});

test('insufficient stock rejects 409 INSUFFICIENT_STOCK carrying the available count', () => {
  const create = collapse(postOrders);
  const codeAt = create.indexOf("code: 'INSUFFICIENT_STOCK'");
  assert.ok(codeAt > -1, 'the route must expose a stable stock rejection code');
  const window = create.slice(Math.max(0, codeAt - 460), codeAt + 220);
  assert.ok(window.includes('reply.code(409)'), 'the rejection status must be 409');
  assert.ok(
    window.includes("await client.query('ROLLBACK')"),
    'the rejected transaction must roll back before replying',
  );
  assert.ok(
    window.includes('availableQuantity: listing.quantity_available'),
    'the rejection must tell the buyer how many units are actually available',
  );
  assert.ok(window.includes('requestedQuantity,'), 'the rejection echoes the requested count');

  // One gate, one code — no duplicated stock checks drifting apart.
  assert.equal((create.match(/INSUFFICIENT_STOCK/g) ?? []).length, 1);
});

// ── Pricing: unit price × quantity in integer pence ─────────────────────────

test('order totals are unit price × quantity in integer pence', () => {
  const single = computeCheckoutOrderPricing({ listSubtotalGbp: 12.34, postageFeeGbp: 4.99 });
  const triple = computeCheckoutOrderPricing({
    listSubtotalGbp: 12.34,
    quantity: 3,
    postageFeeGbp: 4.99,
  });

  assert.equal(single.quantity, 1);
  assert.equal(triple.quantity, 3);
  assert.equal(triple.listSubtotalGbp, 37.02, '3 × £12.34');
  // Buyer-protection fee is 5% + £0.70 on the extended subtotal: 5% of
  // £37.02 + £0.70 = £2.551 → round-half-up £2.55.
  assert.equal(triple.platformChargeGbp, 2.55);
  // Postage is one shipment, not a per-unit charge: the bound carrier quote
  // prices the parcel and the combined-postage group already allocates it.
  assert.equal(triple.postageFeeGbp, 4.99);
  assert.equal(triple.totalGbp, 44.56);

  // Every boundary figure is a whole number of pence — no float drift.
  for (const value of [
    triple.listSubtotalGbp,
    triple.subtotalGbp,
    triple.bundleDiscountGbp,
    triple.platformChargeGbp,
    triple.postageFeeGbp,
    triple.totalGbp,
  ]) {
    assert.equal(value, Math.round(value * 100) / 100);
  }

  // Omitting quantity is the pre-quantity single-unit contract, unchanged.
  assert.equal(single.listSubtotalGbp, 12.34);
  assert.equal(single.totalGbp, 18.65);
});

test('the bundle discount prices the quantity-extended gross subtotal', () => {
  const p = computeCheckoutOrderPricing({
    listSubtotalGbp: 10,
    quantity: 3,
    postageFeeGbp: 0,
    bundleDiscountPct: 10,
    bundleItemCount: 2,
  });
  assert.equal(p.listSubtotalGbp, 30);
  assert.equal(p.bundleDiscountGbp, 3);
  assert.equal(p.subtotalGbp, 27);
  assert.equal(p.platformChargeGbp, 2.05);
  assert.equal(p.totalGbp, 29.05);
});

// ── Frozen quantity + source semantics ──────────────────────────────────────

test('snapshot quantity defaults to a single unit for legacy and non-marketplace orders', () => {
  assert.equal(orderQuantityFromSnapshot({ quantity: 4 }), 4);
  assert.equal(orderQuantityFromSnapshot({}), 1);
  assert.equal(orderQuantityFromSnapshot(null), 1);
  assert.equal(orderQuantityFromSnapshot('nope'), 1);
  assert.equal(orderQuantityFromSnapshot({ quantity: 0 }), 1);
  assert.equal(orderQuantityFromSnapshot({ quantity: -2 }), 1);
  assert.equal(orderQuantityFromSnapshot({ quantity: 1.5 }), 1);

  assert.equal(isDirectMarketplaceCheckoutSnapshot({ source: 'direct' }), true);
  assert.equal(isDirectMarketplaceCheckoutSnapshot({ source: 'checkout_completion' }), true);
  for (const source of ['auction_win', 'accepted_offer', 'live_lot_buy_now', undefined]) {
    assert.equal(isDirectMarketplaceCheckoutSnapshot({ source }), false);
  }
});

test('the checkout serializer emits the bought quantity', () => {
  const serializer = slice(
    indexSource,
    'function serializeCheckoutOrder',
    "app.post('/orders'",
  );
  assert.ok(
    serializer.includes('quantity: orderQuantityFromSnapshot(row.quote_snapshot)'),
    'order create/replay/resume responses must carry the units bought',
  );
});

// ── Settlement: decrement exactly once, never negative ──────────────────────

test('settlement decrements stock only after the paid-order UPDATE matched a row', () => {
  const body = collapse(settle);
  const paidUpdate = body.indexOf("SET status = 'paid', updated_at = NOW()");
  const paidGate = body.indexOf("WHERE id = $1 AND status = 'created'");
  const paidRow = body.indexOf('const paidOrder = paidOrderResult.rows[0];');
  const decrement = body.indexOf('decrementListingStockForPaidOrder(client, paidOrder)');

  assert.ok(paidUpdate > -1, 'settlement must transition the order to paid');
  assert.ok(paidGate > paidUpdate, 'the transition is guarded by the created status');
  assert.ok(paidRow > paidGate, 'the decrement path needs the row the transition returned');
  assert.ok(
    decrement > paidRow,
    'the decrement must run inside the matched-paid branch — no row, no stock movement',
  );

  // Idempotent replays: a terminal intent returns before the paid transition,
  // so the decrement cannot run twice for one order.
  const terminalReturn = body.indexOf('alreadyFinal: true');
  assert.ok(terminalReturn > -1 && terminalReturn < paidUpdate);

  // Both in-file paid-transition paths call the same helper (provider
  // settlement + admin manual pay), so a manual settle cannot skip stock.
  assert.equal(
    (indexSource.match(/decrementListingStockForPaidOrder\(client, /g) ?? []).length,
    2,
    'both paid-transition paths must share the exactly-once decrement helper',
  );
});

test('the stock decrement is single, guarded, and cannot go negative', () => {
  const helper = collapse(stockHelper);
  assert.ok(
    helper.includes('quantity_available = GREATEST(0, quantity_available - $2)'),
    'the decrement is clamped at zero — the column CHECK can never be violated',
  );
  assert.ok(helper.includes('quantity_available - $2'), 'the ordered quantity is subtracted once');
  assert.equal(
    /quantity_available = quantity_available - \$2/.test(helper),
    false,
    'a bare subtraction could drive the counter negative; GREATEST is required',
  );
  assert.ok(helper.includes('orderQuantityFromSnapshot(order.quote_snapshot)'));
  assert.ok(helper.includes('WHERE id = $1'));
});

test('stock zero stays sold; leftover stock reactivates only a direct checkout', () => {
  const helper = collapse(stockHelper);
  assert.ok(
    helper.includes(
      "WHEN status = 'sold' AND $3::boolean AND quantity_available - $2 > 0 THEN 'active'",
    ),
    'the listing returns to active only when stock remains',
  );
  assert.ok(
    helper.includes(
      "WHEN status = 'sold' AND $3::boolean AND quantity_available - $2 > 0 THEN NULL",
    ),
    'the checkout pause provenance is cleared only with that reactivation',
  );
  assert.ok(
    helper.includes('isDirectMarketplaceCheckoutSnapshot(order.quote_snapshot)'),
    'auction/offer/live-lot orders keep the trigger sold semantics',
  );
  // The CASE has no other outcome: when stock does not remain, both status
  // and pause provenance keep the trigger's terminal values.
  assert.ok(helper.includes("THEN 'active' ELSE status END"), 'zero stock leaves status alone');
  assert.ok(helper.includes('THEN NULL ELSE pause_source END'), 'zero stock leaves provenance alone');
});

// ── Checkout re-bind + cancel paths ─────────────────────────────────────────

test('PATCH checkout re-bind carries quantity without multiplying it twice', () => {
  const patch = collapse(patchCheckout);
  assert.ok(
    patch.includes('const orderedQuantity = orderQuantityFromSnapshot(order.quote_snapshot);'),
    'the re-bind must read the quantity frozen at order-write',
  );
  assert.ok(patch.includes('quantity: orderedQuantity,'));
  const pricingStart = patch.indexOf('const pricing = computeCheckoutOrderPricing({');
  const pricingEnd = patch.indexOf('});', pricingStart);
  assert.ok(pricingStart > -1 && pricingEnd > pricingStart, 'the re-bind pricing call must exist');
  assert.equal(
    patch.slice(pricingStart, pricingEnd).includes('quantity:'),
    false,
    'the persisted gross subtotal already spans every unit — re-multiplying would double-charge',
  );
});

test('reservation expiry/cancel never touches stock', () => {
  // The cancel/expiry/compensation helpers live in their own module; they
  // must not know about quantity_available at all.
  const lifecycle = readFileSync(path.join(SRC, 'lib/commerceCheckoutLifecycle.ts'), 'utf8');
  assert.equal(
    /quantity_available/.test(lifecycle),
    false,
    'cancel/expiry compensation must not move stock — only settlement decrements',
  );
  // And the order-create route validates but never decrements, so a hold that
  // expires simply releases the listing with its stock intact.
  assert.equal(/quantity_available\s*-/i.test(postOrders), false);
  // The one decrement in the whole service lives in the settlement helper.
  const outsideHelper =
    indexSource.slice(0, indexSource.indexOf('async function decrementListingStockForPaidOrder'))
    + indexSource.slice(indexSource.indexOf('async function markIntentFailed'));
  assert.equal(/quantity_available\s*-\s*/i.test(outsideHelper), false);
});
