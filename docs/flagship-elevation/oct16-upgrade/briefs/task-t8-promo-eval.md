# Task T8 — R15 (P2) promotion impressions counted but never served + R16 (P2) search eval too coarse

## R15 — Observed path (verbatim)

`backend/api/src/routes/searchExtended.ts:713` area: search blends promotion candidates into organic results, then logs impressions for every candidate (`recordPromotionImpressions(db, placements.map(...))`). The blending owner returns only organic results when there are fewer than six organic entries (`promotionServing.ts:761` — `organic.length < every` cap; `:816`). A 1–5-result page can record sponsored impressions without returning an ad. The metric's contract is "served into a response".

**Required fix:** record only placement identities actually present in the response — compute which promoted items the blend emitted (`blendPromotedIntoResults` should expose which placements it served, or intersect placements with the blended output); distinguish served/visible/clicked vocabulary where the schema supports it. Keep flat-per-day charging as is (not overbilling per the report) — this is metric truthfulness.

**Acceptance:** pages with 0–5 organic items record no served ad impressions; partially filled pages record only returned slots; retry/dedup policy explicit.

## R16 — Observed path (verbatim)

CI evaluates the actual `computeSearchResults` path against 58 judged queries (`backend/api/scripts/run-search-eval.ts:37`, `backend/api/src/search/evalJudgements.ts:1`). Gap: relevance is an OR across IDs, brands and categories (`evalRunner.ts:103` — a non-bag Chanel item scores relevant for the Chanel-bag judgment); aggregate precision/recall/hit don't distinguish ordering within top-k (`evalRunner.ts:145`); count/fallback assertions don't validate requested sort order.

**Required upgrade:** product-level and graded intent relevance (extend `JudgedQuery` with per-item grades — additive fields, keep the existing 58-query corpus working), a position-sensitive metric (NDCG@k; MRR if trivially derivable), and explicit sort/facet invariants. Publish live vs fixture scores separately with corpus/judgment versions (partially present — keep and extend).

**Acceptance:** deliberately reordering relevant/irrelevant same-brand products, and violating sort order, must regress the evaluation.

## Ownership

You may modify ONLY: `backend/api/src/routes/searchExtended.ts`, `backend/api/src/lib/promotionServing.ts`, `backend/api/src/search/evalRunner.ts`, `backend/api/src/search/evalJudgements.ts`, `backend/api/scripts/run-search-eval.ts`, new test files. Do NOT touch `backend/api/src/index.ts`.

## Tests + verify

- Unit tests: 0–5-organic page records zero impressions; blend emits served-set only; eval regresses on same-brand reorder and on sort violation.
- `cd backend/api && npx vitest run <files>`; `npx tsc --noEmit`.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t8-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
