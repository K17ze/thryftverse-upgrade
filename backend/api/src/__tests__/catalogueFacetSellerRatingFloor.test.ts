/**
 * The seller-rating floor must narrow MORE than the page.
 *
 * `minSellerRating` landed on `/search/listings` with the seller standing
 * projected from a LATERAL over the published-review aggregate. `/search/facets`
 * and `/search/price-histogram` accepted the same facet params but ignored the
 * floor, so once a buyer set one, the brand/size counts and the price domain
 * described a catalogue the buyer was not looking at.
 *
 * The fix puts the floor in the SHARED predicate builder (`buildListingPredicate`),
 * which every one of those statements composes, and builds its SQL from the same
 * published-review pieces the cards project. This test pins both halves:
 *   1. the SQL the floor compiles to (shared expression, bound floor, unrated
 *      exclusion), and
 *   2. that the two facet routes actually carry the parameter into that builder.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildListingPredicate } from '../lib/listingPredicates.js';
import { publishedReviewAvgScalarSql } from '../lib/listingChatCardFacts.js';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const extendedSource = readFileSync(path.join(SRC, 'routes', 'searchExtended.ts'), 'utf8');

/** `buildListingPredicate` only touches the pool for taxonomy alias lookups, which
 *  this test does not exercise — a bare object is enough to prove the SQL. */
const noDb = {} as never;

test('the floor compiles to the shared published-review average, not a copy', async () => {
  const { conditions, args } = await buildListingPredicate(noDb, 'browse', 'browse', {
    minSellerRating: 4.5,
  });

  const floorCondition = conditions.find((condition) => condition.includes('>= $'));
  assert.ok(floorCondition, 'a floor must add a predicate');

  // Same expression the cards project: derived from listingChatCardFacts' three
  // shared pieces. If a second copy of the review rule ever appears, this fails.
  const shared = publishedReviewAvgScalarSql('l.seller_id');
  assert.ok(
    floorCondition.includes(shared),
    `the predicate must interpolate the shared expression; got: ${floorCondition}`,
  );
  assert.ok(shared.includes("COALESCE(ps.state, 'published') IN ('published', 'restored')"));
  assert.ok(shared.includes('AVG(r.rating) FILTER (WHERE NOT r.is_auto)'));

  // Unrated sellers are excluded at EVERY floor, including zero: NULL >= n is
  // unknown, so the explicit IS NOT NULL is the whole rule.
  assert.match(floorCondition, /IS NOT NULL AND/);
  assert.deepEqual(args, [4.5]);
});

test('a zero floor still excludes unrated sellers', async () => {
  const { conditions, args } = await buildListingPredicate(noDb, 'browse', 'browse', {
    minSellerRating: 0,
  });
  // The shared expression is multi-line, so match across newlines.
  const floorCondition = conditions.find((condition) => condition.includes('>= $'));
  assert.ok(floorCondition, 'a zero floor must still add a predicate');
  assert.match(floorCondition, /IS NOT NULL AND[\s\S]*>= \$/);
  assert.deepEqual(args, [0]);
});

test('no floor means no predicate and no extra bound argument', async () => {
  const baseline = await buildListingPredicate(noDb, 'browse', 'browse', {});
  const unfloored = await buildListingPredicate(noDb, 'browse', 'browse', {
    minSellerRating: undefined,
  });
  assert.deepEqual(unfloored.conditions, baseline.conditions);
  assert.deepEqual(unfloored.args, []);
  assert.equal(
    baseline.conditions.some((condition) => condition.includes('order_reviews')),
    false,
  );
});

test('both facet routes accept the floor and forward it into the predicate input', () => {
  // Schema: the histogram/facet query schema carries the same wire contract as
  // /search/listings — 0-5 coerced, blank value means "no floor" (coercing '' to 0
  // would silently drop every unrated seller).
  const schemaAt = extendedSource.indexOf('minSellerRating: z.preprocess(');
  assert.ok(schemaAt > 0, 'the facet query schema must accept minSellerRating');
  const schemaBlock = extendedSource.slice(schemaAt, schemaAt + 220);
  assert.match(schemaBlock, /z\.coerce\.number\(\)\.min\(0\)\.max\(5\)\.optional\(\)/);
  assert.match(schemaBlock, /value\.trim\(\) === '' \? undefined : value/);

  // Both handlers forward it: the facet input, the histogram filter input and the
  // histogram cache key (a distribution computed under another floor is a
  // different domain and must not be reused).
  const forwarded = extendedSource.match(/minSellerRating: p\.minSellerRating,/g) ?? [];
  assert.ok(forwarded.length >= 3, `expected facet + histogram input + cache key; saw ${forwarded.length}`);
});

test('the histogram cache type can carry the floor', () => {
  const cacheSource = readFileSync(path.join(SRC, 'lib', 'searchCache.ts'), 'utf8');
  // Structural, not adjacency-based: isolate the PriceHistogramQueryParams
  // interface and assert the floor is declared inside it. A field-ordering
  // regex would re-break on every additive filter field (the delivery wave
  // inserted freeDelivery between acceptsOffers and the floor comment);
  // the contract is "the histogram cache type carries the floor", full stop.
  const blockStart = cacheSource.indexOf('export interface PriceHistogramQueryParams');
  assert.ok(blockStart > 0, 'PriceHistogramQueryParams must exist');
  const block = cacheSource.slice(blockStart, blockStart + 1600);
  assert.match(
    block,
    /minSellerRating\?: number;/,
    'PriceHistogramQueryParams.filters must declare minSellerRating',
  );
});
