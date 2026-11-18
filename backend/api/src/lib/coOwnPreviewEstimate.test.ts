import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateCoOwnFills, isValidCoOwnReferencePrice } from './coOwnPreviewEstimate.js';

test('rejects invalid asset reference prices instead of treating them as zero', () => {
  for (const price of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(isValidCoOwnReferencePrice(price), false);
  }
  assert.equal(isValidCoOwnReferencePrice(12.5), true);
});

test('uses the primary pool price when it is the worst price in a mixed buy fill', () => {
  const estimate = estimateCoOwnFills({
    side: 'buy', units: 5,
    restingRows: [{ remaining_units: 2, unit_price_gbp: '10' }],
    primaryUnits: 3, primaryPriceGbp: 12,
  });
  assert.deepEqual(estimate, {
    filledUnits: 5, remainingUnits: 0, grossNotional: 56,
    avgFillPrice: 11.2, worstPrice: 12, slippageBeyondDepth: false,
  });
});

test('keeps explicit zero prices when the book and primary pool have no fills', () => {
  const estimate = estimateCoOwnFills({
    side: 'buy', units: 2, restingRows: [], primaryUnits: 0, primaryPriceGbp: 9,
  });
  assert.ok(estimate);
  assert.equal(estimate.filledUnits, 0);
  assert.equal(estimate.avgFillPrice, 0);
  assert.equal(estimate.worstPrice, 0);
  assert.equal(estimate.grossNotional, 0);
});

test('fails closed for a malformed price on a row that would be consumed', () => {
  const estimate = estimateCoOwnFills({
    side: 'buy', units: 1,
    restingRows: [{ remaining_units: 1, unit_price_gbp: 'not-a-price' }],
    primaryUnits: 0, primaryPriceGbp: 9,
  });
  assert.equal(estimate, null);
});

test('skips nonpositive remainder rows before parsing their price', () => {
  const estimate = estimateCoOwnFills({
    side: 'buy', units: 1,
    restingRows: [{ remaining_units: 0, unit_price_gbp: 'not-a-price' }],
    primaryUnits: 0, primaryPriceGbp: 9,
  });
  assert.ok(estimate);
  assert.equal(estimate.filledUnits, 0);
  assert.equal(estimate.worstPrice, 0);
});

test('fails closed when a finite price produces a nonfinite monetary total', () => {
  const estimate = estimateCoOwnFills({
    side: 'buy', units: 2,
    restingRows: [{ remaining_units: 2, unit_price_gbp: Number.MAX_VALUE }],
    primaryUnits: 0, primaryPriceGbp: 9,
  });
  assert.equal(estimate, null);
});
