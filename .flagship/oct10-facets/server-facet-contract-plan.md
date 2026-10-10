# Catalogue facet contract — next owner-level change

Read-only leaf audit completed 11 October 2026. Root integrated its immediate pagination correction; the full facet API remains unimplemented. This file records the implementation boundary so the next pass does not duplicate predicates or call page-local counts catalogue totals.

## Findings

- Text-search listing predicates: `backend/api/src/routes/searchExtended.ts`, around line 111. Brand and size arrays use case-sensitive equality. Categories use the taxonomy alias owner.
- Primary retrieval previously chose fallback from the page row count, around line 322. Root fixed this to retain primary retrieval when its full total is positive. The version gate prevents older cached broadened pages being served. Data-backed endpoint verification remains pending.
- Histogram predicate mirror begins around line 616 and selects retrieval legs around line 739. It differs from search for scalar plus plural sizes, and accepts brand/subcategory inputs the search route does not. Reusing this mirror as the new facet owner would preserve drift.
- Browse predicates in `backend/api/src/index.ts`, around line 17573, use substring matching for brand/size; plural values override scalar values. Condition and category behavior also differ from text search.
- Existing owners: `lib/taxonomyValidation.ts` and `lib/sellerReach.ts`. Preserve taxonomy alias and seller eligibility logic; do not duplicate alias tables in a new route.
- `web/src/lib/api/client.ts` selects text search for trimmed queries of at least two characters, otherwise browse. Cache keys and count scope must reflect this choice.
- Visual-search predicates and aggregate scope are separate in `routes/visualSearch.ts`. Guide pools are capped, whereas match-count/facet aggregates must precede the cap.

## Proportional implementation

1. Extract parameterized listing predicates from the actual result owners, with mode, retrieval leg, normalized filters, and one omitted facet dimension. Preserve bound SQL parameters, seller reach, taxonomy aliases, status eligibility, and the existing word/trigram policy. Keep ranking and pagination outside this builder. Results, totals, histograms, and new aggregates must consume the same owner.
2. Add a public `GET /search/facets` response with `scope: filtered_catalogue` and `countMeaning: all_other_filters`. Each group returns raw wire values, presentation labels, counts, and its retrieval leg. Aggregate before limit/offset/cursor. A group relaxes only its own dimension and retains every other supported filter and route scope.
3. Pick a group's retrieval leg from its relaxed full-set total. Disclose that different groups can use different legs; do not describe these counts as exact prospective click totals. Computing prospective counts requires primary-per-option fallback decisions rather than summing overlapping retrieval legs.
4. Preserve raw case-sensitive stored values. Browse substring counts cannot come from simple equality `GROUP BY` alone: enumerate candidates and count using the active dimension predicate. Resolve category identities through taxonomy ownership.
5. Query facets independently using the same deferred filter snapshot as results. Include mode, query, route scope, filters, and policy in the key; exclude sort/page/cursor. Keep fixture mode local. A failed live aggregate is unknown with retry, never a fallback to page counts pretending to be global.
6. Extend visual-search aggregates in the existing response using its own shared candidate predicate. Do not send private image context into the text-search facet route. Count before the guide cap and disclose the semantic difference between availability and visual similarity.

## Contract risks and acceptance

Color, sale, offers, and free-delivery filtering currently lives in the results client. Catalogue counts cannot include these without aligning the results and total predicates too; otherwise label the supported scope precisely. Count organic listing IDs once and preserve seller/privacy exclusions. Preserve removable selected values even when count reads fail. Unknown values have unknown counts, not fabricated zero.

Required cases: more than one listing page; page/sort/cursor invariance; OR within a dimension and AND across dimensions; self-relaxed group counts; Nike/Nike Golf and S/XS matching in both modes; raw-case values; taxonomy aliases; exact-positive empty later pages; genuinely zero-primary fallback; two-character queries; seller/status eligibility; visual aggregates before cap; failure/offline/retry; selected missing values; and cross-mode cache isolation.

Existing registrar tests use scripted pools and verify control flow/SQL contracts. A small PostgreSQL dataset must additionally prove aggregate semantics when the user-paused database environment becomes available. No Docker unpause or deployment is authorized by this plan.
