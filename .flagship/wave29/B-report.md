# Wave 29 · Track B — Price histogram buckets for the range slider

W28-B shipped the dual-thumb slider but honestly skipped buckets (no
endpoint). This lands the real backend histogram and draws it behind the
track — nothing is derived from the loaded page or fabricated client-side.

## Endpoint

`GET /search/price-histogram` — registered in
`backend/api/src/routes/searchExtended.ts:1031` (dedicated route; the
codebase favours per-facet endpoints — `/search/trending`,
`/search/analytics` — over a `?priceHistogram=` flag on the result path).

**Params** (union of the `/listings` and `/search/listings` filter surface,
`priceHistogramQuerySchema` at searchExtended.ts:495):

- `q`, `category`, `categories` (CSV), `subcategory`, `brand`, `brands`
  (CSV), `size`, `sizes` (CSV), `condition`, `conditions` (CSV)
- `priceMin`/`priceMax` **or** `minPrice`/`maxPrice` (both bound spellings
  accepted; `priceMin > priceMax` → `400 INVALID_PRICE_RANGE`, same contract
  line as `GET /listings`)
- `includeSold`, `sustainableOnly`
- `buckets` — requested count, default 20; the plan clamps to ≤ 30
  (`PRICE_HISTOGRAM_MAX_BUCKETS`) regardless of the request

**Response** (200):

```json
{
  "ok": true,
  "currency": "GBP",
  "minPence": 500,
  "maxPence": 42000,
  "bucketWidthPence": 1384,
  "buckets": [{ "startPence": 500, "endPence": 1883, "count": 41 }],
  "fallback": true,          // only when the trgm leg served the set
  "fromCache": false,
  "responseTimeMs": 12
}
```

Empty filtered set → `{ ok: true, minPence: null, maxPence: null,
bucketWidthPence: null, buckets: [] }`. Degenerate domain (min == max,
single price point) reports `minPence`/`maxPence` but `buckets: []` — the
honest "no distribution" signal; clients render the plain slider.

## Backend design

- `backend/api/src/lib/priceHistogram.ts` (new) — pure, unit-tested bucket
  math: integer-pence boundaries, width `ceil(positions / wanted)`, count
  `ceil(positions / width)`, last bucket clamps to `maxPence`, ≤ 30 cap,
  null plan for empty/degenerate domains.
- `computePriceHistogram` (searchExtended.ts:671) runs the same WHERE
  grammar as the parent endpoints per match leg: `q ≥ 2` → search mode
  (FTS+infix primary leg, then the trgm/substring zero-result leg at the
  same thresholds — a trgm-served distribution is disclosed via
  `fallback: true`); `q < 2`/absent → the `/listings` ILIKE predicate.
  Structured facets mirror each parent's grammar (search exact-matches
  brand/size/condition, browse substring-matches). Category aliases resolve
  through `categoryAliasTerms(Many)`; suspended sellers are excluded via
  `reachExcludedSql('u')`. Two aggregates per leg: `MIN/MAX/COUNT` then
  per-bucket `COUNT` bound to the planned integer width — one source of
  truth for the boundary math.
- `backend/api/src/lib/searchCache.ts` — `getCachedPriceHistogram` /
  `setCachedPriceHistogram` with the same TTL + stale-while-revalidate
  grammar as the results cache; identical requests hit Redis
  (route test proves the second call never reaches the pool).

## Web design

- `services/listings.ts:177` `fetchPriceHistogram` + `client.ts:396`
  `data.priceHistogram` — live-mode only; fixture surfaces resolve null.
- `hooks/queries.ts:109` `usePriceHistogram(scope, filters, enabled)` —
  React Query, 250 ms debounced key, `staleTime 30 s`, failure resolves
  `null` (progressive enhancement — never errors the facet). The request
  carries the surface scope + facet state **minus the price bounds** so the
  domain can't collapse while a bound is applied.
- `RangeSlider.tsx` — additive optional `histogram` prop only; all
  keyboard/pointer/commit semantics untouched. Bars render `aria-hidden`
  behind the track (`pointer-events-none`), thin `flex-1` bars with `gap-px`
  (1px), `bg-text-muted` at `opacity-25`, buckets overlapping the live
  `[lo, hi]` selection at `opacity-60`; heights normalise to the tallest
  bucket with a 15% sliver floor, zero-count buckets draw nothing.
- `PriceRangeField.tsx` — `histogramScope` opt-in prop; when wired it maps
  server pence buckets to the slider's pound domain and expands the track
  min/max to the histogram domain (eBay grammar: thumbs can sit inside a
  narrower applied range). No histogram → byte-identical plain slider.
- Scope threaded through `FilterSheet` ← `RefinementRail`/`RefinedResults`
  ← `CategoryClient`/`BrowseClient` (search passes `{query, category}`;
  category/browse pass `{category, subcategory}`). URL and commit
  behaviour unchanged.

## Files changed

Backend:
- `backend/api/src/lib/priceHistogram.ts` (new)
- `backend/api/src/lib/priceHistogram.test.ts` (new — 8 unit tests)
- `backend/api/src/lib/searchCache.ts` (histogram cache beside results cache)
- `backend/api/src/routes/searchExtended.ts` (schema, `histogramWhere`,
  `computePriceHistogram`, `GET /search/price-histogram`)
- `backend/api/src/routes/priceHistogram.test.ts` (new — 7 route tests)

Web:
- `web/src/lib/api/services/listings.ts`, `web/src/lib/api/client.ts`,
  `web/src/lib/hooks/queries.ts`
- `web/src/components/ui/RangeSlider.tsx` (additive `histogram` prop)
- `web/src/components/filters/PriceRangeField.tsx`,
  `web/src/components/filters/FilterSheet.tsx`
- `web/src/components/search/RefinementRail.tsx`,
  `web/src/components/search/RefinedResults.tsx`,
  `web/src/components/search/CategoryClient.tsx`,
  `web/src/components/search/BrowseClient.tsx`

Report: `.flagship/wave29/B-report.md` (this file, shell heredoc).
Not touched: `frontend/`, `web/scripts/anti-patterns.mjs`, `globals.css`
(the `.range-slider` rules are pre-existing W28 work — bars use Tailwind
utilities only). No commits.

## Verification

- `node --import tsx --test src/lib/priceHistogram.test.ts
  src/routes/priceHistogram.test.ts` — **15/15 pass**: empty set,
  single-price/degen domain, 1p-wide domain, contiguous integer-pence
  coverage, >30 collapse to cap, every price indexes a bucket, structured
  filters + FTS predicates reach the aggregate, trgm fallback disclosure,
  queryless browse predicate, inverted-range 400, cache hit.
- `web` `npm run typecheck` — clean (exit 0).
- `web` `npm run anti-patterns` — **12/12 enforced detectors clean, 0
  violations** (2 report-only warnings unchanged).
- `backend/api` `npm run typecheck` — all errors confined to
  `src/routes/orderSaleReceipt.ts` (untracked file from another wave's
  live-lot-clip work); zero errors in this change's files.
- Pre-existing failure noted: `searchExtended.test.ts` "promoted-slot fetch"
  — its selector `find(c.text.includes("FROM listing_promotions p"))` now
  matches the shop-boost sweep INSERT (promotionServing.ts:527) before the
  candidate SELECT (line 701). Uncommitted work from another wave; unrelated
  to this change — the test exercises `/search/listings` only.
