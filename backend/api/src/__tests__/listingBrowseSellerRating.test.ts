/**
 * Browse must honour the seller-rating floor, and must not lie about ratings.
 *
 * A frontend worker found the gap while wiring the facet: `/search/listings`,
 * `/search/facets` and `/search/price-histogram` all accepted `minSellerRating`,
 * but `GET /listings` — the browse route — did not. Zod silently strips unknown
 * query keys, so browse would send the floor, render "filtered", and receive an
 * unfiltered page. Worse, every browse row hard-coded `seller.rating: null`, so a
 * rating badge could never appear there even though the aggregate exists.
 *
 * This guard pins the three places the browse route has to participate in the same
 * contract: the wire schema, the shared predicate, and the row projection. The SQL
 * semantics themselves are covered by `catalogueFacetSellerRatingFloor.test.ts`
 * (both routes compose the same `buildListingPredicate`).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const indexSource = readFileSync(path.join(SRC, 'index.ts'), 'utf8');

/** The `GET /listings` handler: schema, shared predicate call, page SQL and the
 *  row mapper all sit within the first few hundred lines of it. Bounded by line
 *  count rather than by the next `app.` registration — this handler is large and
 *  the next registration is thousands of lines away. */
function browseRouteSource(): string {
  const start = indexSource.indexOf("app.get('/listings'");
  assert.ok(start >= 0, 'GET /listings must exist');
  const rest = indexSource.slice(start);
  return rest
    .split('\n')
    .slice(0, 420)
    .join('\n')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
}

test('the browse query schema accepts the floor with the shared strict semantics', () => {
  const route = browseRouteSource();
  assert.match(route, /minSellerRating:\s*z\.preprocess\(/, 'schema must declare minSellerRating');
  // Blank wire value must mean "no floor": coercing '' to 0 would silently drop
  // every unrated seller instead of applying nothing.
  assert.match(route, /value\.trim\(\) === '' \? undefined : value/);
  assert.match(route, /z\.coerce\.number\(\)\.min\(0\)\.max\(5\)\.optional\(\)/);
});

test('the browse route forwards the floor into the shared predicate', () => {
  const route = browseRouteSource();
  assert.match(
    route,
    /minSellerRating:\s*params\.minSellerRating/,
    'the parsed floor must reach buildListingPredicate, or the route filters nothing',
  );
});

test('browse rows project the published-review standing instead of a hard null', () => {
  const route = browseRouteSource();
  // The aggregate is joined from the SAME shared builder the search cards use —
  // a second copy of the published/restored rule would drift.
  assert.match(route, /publishedReviewJoinSql\('l\.seller_id'\)/);
  assert.match(route, /seller_reviews\.avg_rating AS seller_rating/);
  assert.match(route, /seller_reviews\.review_count AS seller_feedback_count/);

  // The mapper rounds to the one decimal the card shows and keeps null for
  // unrated sellers — never a fabricated 0.0, which reads as "terrible seller".
  assert.match(route, /row\.seller_rating == null\s*\?\s*null\s*:\s*Math\.round\(Number\(row\.seller_rating\) \* 10\) \/ 10/);
  assert.match(route, /reviewCount:\s*Number\(row\.seller_feedback_count \?\? 0\)/);
  assert.equal(
    /rating:\s*null,/.test(route),
    false,
    'browse must not hard-code a null rating once the aggregate is available',
  );
});

test('the browse count stays consistent with the filtered page', () => {
  // Pagination narrows a page, never the match total: the count snapshots the
  // conditions before any cursor predicate joins, so the floor is in both.
  const route = browseRouteSource();
  assert.match(route, /const countConditions = \[\.\.\.conditions\]/);
  assert.match(route, /COUNT\(DISTINCT l\.id\)/);
});
