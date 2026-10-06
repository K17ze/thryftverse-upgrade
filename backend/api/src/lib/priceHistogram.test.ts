/**
 * planPriceBuckets / bucketBounds — the integer-pence bucket math behind
 * GET /search/price-histogram (W29-B). Pure unit coverage of the edge
 * cases the brief calls out: empty/degenerate domains, a single price
 * point, min == max, and the >30-request collapse — plus the coverage
 * invariant every layout must hold (floor((p - min) / width) can never
 * index past the last bucket, so the top price always lands inside it).
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  bucketBounds,
  planPriceBuckets,
  PRICE_HISTOGRAM_MAX_BUCKETS,
} from "./priceHistogram.js";

test("degenerate domains produce no plan — the honest 'no histogram' signal", () => {
  // min == max: a single price point has no distribution.
  assert.equal(planPriceBuckets(1200, 1200, 20), null);
  // Inverted/empty domain.
  assert.equal(planPriceBuckets(2000, 1000, 20), null);
  // Non-finite inputs can never mint a layout.
  assert.equal(planPriceBuckets(Number.NaN, 100, 20), null);
  assert.equal(planPriceBuckets(0, Number.POSITIVE_INFINITY, 20), null);
});

test("a 1p-wide domain splits into two single-pence buckets", () => {
  const plan = planPriceBuckets(100, 101, 20);
  assert.ok(plan);
  assert.equal(plan.widthPence, 1);
  assert.equal(plan.bucketCount, 2);
  assert.deepEqual(bucketBounds(plan, 0), { startPence: 100, endPence: 100 });
  assert.deepEqual(bucketBounds(plan, 1), { startPence: 101, endPence: 101 });
});

test("requested counts above the cap collapse to ≤ 30 buckets", () => {
  const plan = planPriceBuckets(0, 9000, 100);
  assert.ok(plan);
  assert.equal(plan.widthPence, Math.ceil(9001 / PRICE_HISTOGRAM_MAX_BUCKETS)); // 301
  assert.equal(plan.bucketCount, 30);
  // And the emitted layout still covers the whole domain — the last
  // bucket clamps exactly to maxPence.
  assert.equal(bucketBounds(plan, 29).endPence, 9000);
  assert.equal(bucketBounds(plan, 0).startPence, 0);
});

test("bucket count never exceeds the request or the domain width", () => {
  // More buckets requested than pence positions → one bucket per pence.
  const narrow = planPriceBuckets(500, 504, 30);
  assert.ok(narrow);
  assert.equal(narrow.bucketCount, 5);
  assert.equal(narrow.widthPence, 1);

  // A single requested bucket spans the whole domain.
  const single = planPriceBuckets(500, 504, 1);
  assert.ok(single);
  assert.equal(single.bucketCount, 1);
  assert.deepEqual(bucketBounds(single, 0), { startPence: 500, endPence: 504 });
});

test("buckets are contiguous integer-pence spans covering the domain exactly", () => {
  const plan = planPriceBuckets(500, 9499, 20);
  assert.ok(plan);
  assert.equal(plan.bucketCount, 20);
  let cursor = 500;
  for (let i = 0; i < plan.bucketCount; i += 1) {
    const { startPence, endPence } = bucketBounds(plan, i);
    assert.equal(startPence, cursor, `bucket ${i} starts where the last ended`);
    assert.ok(endPence >= startPence);
    cursor = endPence + 1;
  }
  assert.equal(cursor - 1, 9499, "last bucket ends exactly at the domain edge");
});

test("every price in the domain indexes inside the emitted buckets", () => {
  // The invariant the SQL GROUP BY relies on — a stray index would leak
  // counts off the end of the response.
  for (const [min, max, k] of [
    [0, 9000, 100],
    [500, 9499, 20],
    [1, 2, 30],
    [0, 999, 7],
    [330, 331, 30],
    [0, 5, 3],
  ] as const) {
    const plan = planPriceBuckets(min, max, k);
    assert.ok(plan, `plan exists for [${min}, ${max}]`);
    const topIndex = Math.floor((max - min) / plan.widthPence);
    assert.ok(
      topIndex <= plan.bucketCount - 1,
      `max price indexes into bucket ${topIndex} of ${plan.bucketCount}`,
    );
    assert.ok(plan.bucketCount <= Math.min(k, PRICE_HISTOGRAM_MAX_BUCKETS));
    assert.equal(bucketBounds(plan, plan.bucketCount - 1).endPence, max);
  }
});
