/**
 * priceGuidance — unit coverage of the comp math and SQL shapes behind
 * GET /listings/price-guidance (BE3): median over sold comps, the
 * live/stale freshness verdict, the eBay competitiveness-band grammar,
 * the orders→listings basis fallback rule, the attributes-param parser,
 * and the query builders the route executes verbatim.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildListingCompsQuery,
  buildOrderCompsQuery,
  chooseGuidanceBasis,
  hasAnyGuidanceFilter,
  parseAttributesParam,
  PRICE_GUIDANCE_MIN_ORDER_SAMPLES,
  PRICE_GUIDANCE_WINDOW_DAYS,
  resolveCompetitiveBand,
  resolveGuidanceFreshness,
  resolvePricePosition,
  summarizePriceSamples,
} from './priceGuidance.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-03-01T00:00:00.000Z');

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

// ── summarizePriceSamples ──────────────────────────────────────────────

test('median is the middle value on odd counts and the mean of middles on even', () => {
  const odd = summarizePriceSamples([
    { priceGbp: 10, occurredAt: null },
    { priceGbp: 30, occurredAt: null },
    { priceGbp: 20, occurredAt: null },
  ]);
  assert.equal(odd.median, 20);
  assert.equal(odd.min, 10);
  assert.equal(odd.max, 30);
  assert.equal(odd.sampleSize, 3);

  // Sold-comparables convention: even counts average the two middle
  // values, rounded to pence.
  const even = summarizePriceSamples([
    { priceGbp: '10.00', occurredAt: null },
    { priceGbp: '20.00', occurredAt: null },
    { priceGbp: '30.00', occurredAt: null },
    { priceGbp: '41.01', occurredAt: null },
  ]);
  assert.equal(even.median, 25);
  assert.equal(even.max, 41.01);
});

test('empty and dirty samples yield honest nulls, never fabricated prices', () => {
  const empty = summarizePriceSamples([]);
  assert.deepEqual(empty, {
    median: null,
    min: null,
    max: null,
    sampleSize: 0,
    newestAt: null,
  });

  // NaN / negative / garbage prices are dropped before the stats run.
  const dirty = summarizePriceSamples([
    { priceGbp: Number.NaN, occurredAt: null },
    { priceGbp: -5, occurredAt: null },
    { priceGbp: 'not-a-price', occurredAt: null },
    { priceGbp: 42, occurredAt: null },
  ]);
  assert.equal(dirty.sampleSize, 1);
  assert.equal(dirty.median, 42);
});

test('newestAt tracks the most recent comp timestamp across input shapes', () => {
  const summary = summarizePriceSamples([
    { priceGbp: 10, occurredAt: daysAgo(30) },
    { priceGbp: 12, occurredAt: '2026-02-20T00:00:00.000Z' }, // 9 days ago
    { priceGbp: 15, occurredAt: 'garbage' },
    { priceGbp: 20, occurredAt: daysAgo(60) },
  ]);
  assert.equal(summary.newestAt?.toISOString(), '2026-02-20T00:00:00.000Z');
});

// ── resolveGuidanceFreshness ───────────────────────────────────────────

test('freshness is live inside the half-window and stale beyond it', () => {
  const halfWindowDays = PRICE_GUIDANCE_WINDOW_DAYS / 2;
  assert.equal(
    resolveGuidanceFreshness(daysAgo(halfWindowDays - 1), NOW),
    'live',
  );
  assert.equal(
    resolveGuidanceFreshness(daysAgo(halfWindowDays + 1), NOW),
    'stale',
  );
  // Boundary: exactly windowDays/2 old is still inside it.
  assert.equal(
    resolveGuidanceFreshness(daysAgo(halfWindowDays), NOW),
    'live',
  );
  // No comp evidence at all is stale by definition.
  assert.equal(resolveGuidanceFreshness(null, NOW), 'stale');
  assert.equal(resolveGuidanceFreshness(new Date('bad'), NOW), 'stale');
});

// ── resolvePricePosition / resolveCompetitiveBand ─────────────────────

test('price position reports below/in/above against the observed range', () => {
  assert.equal(resolvePricePosition(5, 10, 30), 'below');
  assert.equal(resolvePricePosition(10, 10, 30), 'in');
  assert.equal(resolvePricePosition(20, 10, 30), 'in');
  assert.equal(resolvePricePosition(30, 10, 30), 'in');
  assert.equal(resolvePricePosition(31, 10, 30), 'above');
  // No range → no verdict.
  assert.equal(resolvePricePosition(10, null, 30), null);
  assert.equal(resolvePricePosition(10, 10, null), null);
  assert.equal(resolvePricePosition(Number.NaN, 10, 30), null);
});

test('competitive band walks the eBay spectrum across the range', () => {
  // Range [20, 80], median 50.
  assert.equal(resolveCompetitiveBand(19.99, 20, 50, 80), 'extremely');
  assert.equal(resolveCompetitiveBand(20, 20, 50, 80), 'very'); // at floor
  assert.equal(resolveCompetitiveBand(50, 20, 50, 80), 'very'); // at median
  assert.equal(resolveCompetitiveBand(50.01, 20, 50, 80), 'moderate');
  assert.equal(resolveCompetitiveBand(80, 20, 50, 80), 'moderate'); // at ceiling
  assert.equal(resolveCompetitiveBand(80.01, 20, 50, 80), 'low');
  // Degenerate single-point range: equal is 'very', above is 'low'.
  assert.equal(resolveCompetitiveBand(30, 30, 30, 30), 'very');
  assert.equal(resolveCompetitiveBand(29, 30, 30, 30), 'extremely');
  assert.equal(resolveCompetitiveBand(31, 30, 30, 30), 'low');
  // Missing evidence or nonsense price → null, never a fabricated band.
  assert.equal(resolveCompetitiveBand(10, null, 50, 80), null);
  assert.equal(resolveCompetitiveBand(Number.NaN, 20, 50, 80), null);
});

// ── chooseGuidanceBasis ────────────────────────────────────────────────

test('orders stay primary at ≥3 comps; listings wins only on strictly more evidence', () => {
  assert.equal(
    chooseGuidanceBasis(PRICE_GUIDANCE_MIN_ORDER_SAMPLES, 0),
    'orders',
  );
  assert.equal(chooseGuidanceBasis(10, 50), 'orders');
  // Below the order floor, more listing evidence takes over the numbers.
  assert.equal(chooseGuidanceBasis(2, 3), 'listings');
  assert.equal(chooseGuidanceBasis(0, 1), 'listings');
  // Tie or thinner listings → real sale rows keep the basis.
  assert.equal(chooseGuidanceBasis(2, 2), 'orders');
  assert.equal(chooseGuidanceBasis(2, 1), 'orders');
  assert.equal(chooseGuidanceBasis(0, 0), 'orders');
});

// ── hasAnyGuidanceFilter / parseAttributesParam ────────────────────────

test('a fully-empty filter set is detected so no fake median is served', () => {
  assert.equal(hasAnyGuidanceFilter({}), false);
  assert.equal(
    hasAnyGuidanceFilter({
      category: null,
      subcategory: null,
      brand: null,
      condition: null,
      attributes: {},
    }),
    false,
  );
  assert.equal(hasAnyGuidanceFilter({ category: 'Shoes' }), true);
  assert.equal(
    hasAnyGuidanceFilter({ attributes: { boxIncluded: true } }),
    true,
  );
});

test('attributes param accepts only a flat scalar map', () => {
  const good = parseAttributesParam(
    '{"boxIncluded":true,"colour":"black","size":10}',
  );
  assert.deepEqual(good, {
    ok: true,
    value: { boxIncluded: true, colour: 'black', size: 10 },
  });

  for (const bad of [
    'not json',
    '[1,2]',
    'null',
    '"text"',
    '{"nested":{"a":1}}',
    '{"arr":[1]}',
    '{"nothing":null}',
    '{"":1}',
  ]) {
    const parsed = parseAttributesParam(bad);
    assert.equal(parsed.ok, false, `expected rejection: ${bad}`);
  }
});

// ── SQL builders ───────────────────────────────────────────────────────

test('order comps query mirrors the sold-comparables join with a 90-day window', () => {
  const { text, params } = buildOrderCompsQuery({
    category: 'Shoes',
    brand: 'Nike',
  });
  // Same commercial-completion set + sold join as sold-comparables.
  assert.ok(/FROM orders o\s+INNER JOIN listings l ON l\.id = o\.listing_id/.test(text));
  assert.ok(text.includes("o.status IN ('paid', 'shipped', 'delivered', 'completed')"));
  assert.ok(text.includes('o.paid_at IS NOT NULL'));
  assert.ok(text.includes("l.status = 'sold'"));
  // Window is a bound interval, not a literal.
  assert.ok(/o\.paid_at >= NOW\(\) - make_interval\(days => \$1\)/.test(text));
  // Optional filters use the NULL-safe LOWER() match + JSONB containment.
  assert.ok(/LOWER\(l\.category\) = LOWER\(\$2\)/.test(text));
  assert.ok(/LOWER\(l\.subcategory\) = LOWER\(\$3\)/.test(text));
  assert.ok(/LOWER\(l\.brand\) = LOWER\(\$4\)/.test(text));
  assert.ok(/LOWER\(l\.condition\) = LOWER\(\$5\)/.test(text));
  assert.ok(/l\.attributes @> \$6::jsonb/.test(text));
  assert.ok(/ORDER BY o\.paid_at DESC\s+LIMIT \$7/.test(text));
  assert.deepEqual(params, [90, 'Shoes', null, 'Nike', null, null, 100]);
});

test('listings fallback keeps active asks unwindowed but windows sold rows', () => {
  const { text, params } = buildListingCompsQuery({
    attributes: { boxIncluded: true },
  });
  assert.ok(/FROM listings l/.test(text));
  assert.ok(/l\.status = 'active'/.test(text));
  assert.ok(
    /l\.status = 'sold'\s+AND GREATEST\(l\.created_at, l\.updated_at\)\s+>= NOW\(\) - make_interval\(days => \$1\)/.test(
      text,
    ),
  );
  assert.ok(/l\.price_gbp IS NOT NULL/.test(text));
  assert.deepEqual(params, [90, null, null, null, null, '{"boxIncluded":true}', 100]);
});
