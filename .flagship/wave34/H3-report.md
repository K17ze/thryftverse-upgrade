# Wave 34 — H3: Mobile visual-search contract & honesty disclosures

**Branch:** `feat/product-detail-contract-media-device-closure`
**Scope:** Mobile `frontend/` only. Closes the wave-33 audit Surface-1 gaps P1 (per-item `matchMethod` dropped) and P2 (`refinementGuides`, `embeddingRanking`, `matchCount` unused). Source of truth for the contract: `web/src/lib/api/services/visualSearch.ts` + `backend/api/src/routes/visualSearch.ts`.

---

## Contract fields now consumed

| Wire field | Before | Now |
|---|---|---|
| Per-row `matchMethod` | Silently discarded (`items?: ApiListingRow[]`) | Collected pre-mapping into `VisualSearchResult.matchMethodById: Record<string,string>` — same id→annotation pattern web uses for `objectIndexById` (`listingsApi.ts:~500-520`) |
| Per-row `objectIndex` / `objectScores` | Discarded | `objectIndex` collected into `objectIndexById` for contract completeness; `objectScores` typed on the row. **Not surfaced in UI** — multi-object `regions[]` framing is a separate track |
| `embeddingRanking.{status,scoredCandidates,candidateCount,method,degraded,degradedReason}` | Not typed, dropped | `VisualSearchEmbeddingRanking` mirrors web's interface exactly; mapped through `VisualSearchResult.embeddingRanking` |
| `refinementGuides.{categories,brands,colors}` | Not typed, dropped | `VisualSearchRefinementGuides` mirrors web; mapped through and forwarded to the filters hook |
| `matchCount` | Typed but never reached the UI | Stored in the results hook and used by the Results header |

`VisualSearchResult` remains additive-only — every new field is optional.

## UI surface per disclosure

- **Per-item provenance (O27)** — `useVisualSearchResults` counts displayed items by retrieval leg (`matchMethodBreakdown`). `provenanceText` renders only when an item's truth is *weaker* than the pool claim: `"N item(s) by colour-match estimate"` under a `media_embedding` pool, `"N item(s) matched on filters only"` under any visual pool. Deliberately a quiet aggregate line inside the existing honest-note block — **no per-tile badges** (restraint; a badge rail on the shared `PinterestMasonryGrid`/`ProductDiscoveryTile` would also step outside the visualsearch surface for no honesty gain). Strong items are never badged.
- **Embedding coverage (W26-G)** — `coverageText` = `"N of M items scored by visual match"` when `embeddingRanking.status === 'scored'` and `candidateCount` is known. Skipped/failed legs (`no_serving_lineage`, `skipped_region_scope`, …) add no line — the method note's "heuristic, not AI" phrasing already covers them. To keep one-statement-per-fact, the `media_embedding` method note is composed short ("Results matched by image embeddings[, blended with colour similarity].") when the coverage line carries the fraction — the blend is claimed only when a displayed item actually carries a heuristic score; the backend `note` remains the fallback whenever coverage can't be computed.
- **`matchCount`** — Results header kicker reads `"48 of 132 items"` when the full-scope total exceeds the rendered set; plain `"N items"` otherwise. Never claims more than what's on screen.
- **`refinementGuides`** — `useVisualSearchResults` forwards the serve's guides via the new `onRetrievalGuides` callback; `useVisualSearchFilters.applyServerGuides` stores them. `availableCategories`/`brandSuggestions` prefer pool-grounded values when guides are present (per-dimension replace — a dimension the serve reports empty stays hidden rather than falling back to ungrounded cache values) and revert to the cache-derived rails when guides are `null`. Cold-cache sessions now get chips grounded in what actually matched.

## Provenance rule (S20-02 extended)

All new disclosures follow the same rule as `facets`/`queryScope`: they describe the API's own candidate set only. A cached substitution, network failure, explicit error, image change or reset clears `matchMethodById`/`matchCount`/`embeddingRanking` and calls `onRetrievalGuides(null)` — a stale pool's claims can never linger under a different displayed collection.

## Files changed

- `frontend/src/services/listingsApi.ts` — `VisualSearchRefinementGuides`, `VisualSearchEmbeddingRanking` interfaces (web-mirrored); `VisualSearchResult` + wire typing + pre-map collection of `matchMethodById`/`objectIndexById`.
- `frontend/src/hooks/visualsearch/useVisualSearchResults.ts` — new state + `matchMethodBreakdown`/`coverageText`/`provenanceText`/`matchCount` returns; `onRetrievalGuides` param; `media_embedding` honest-note branch; clears on all non-API paths.
- `frontend/src/hooks/visualsearch/useVisualSearchFilters.ts` — `serverGuides` state + `applyServerGuides`; guides-first categories/brands with cache fallback.
- `frontend/src/components/visualsearch/VisualSearchResults.tsx` — `matchCount`-aware kicker; `honestNoteBody`/`honestNoteMeta` quiet disclosure line under the method note.
- `frontend/src/components/visualsearch/visualSearchStyles.ts` — `honestNoteBody`, `honestNoteMeta` (muted meta type — no new card/badge chrome).
- `frontend/src/screens/VisualSearchScreen.tsx` — wiring only.
- Tests: `src/__tests__/visualSearchResults.test.tsx` (+4), `src/__tests__/stateTruthfulnessRepairs.test.tsx` (+1).

## Test evidence

- `npx tsc --noEmit` — clean.
- `npx eslint` on all touched files — 0 errors (pre-existing warnings only: i18n literal-string notices, an unused `Space` import that predates this change).
- `npx vitest run src/__tests__/visualSearchResults.test.tsx` — 8/8 pass.
- `npx vitest run src/__tests__/stateTruthfulnessRepairs.test.tsx` — 24/24 pass.

New coverage:
1. Embedding pool: coverage `"12 of 60 items scored by visual match"`, provenance `"1 item by colour-match estimate · 1 item matched on filters only"`, `matchCount` 132, guides forwarded verbatim, short method note (no duplicated fraction).
2. Cached substitution: every API disclosure + guides cleared, status `partial`.
3. Heuristic pool with 2 filter-only rows: `"2 items matched on filters only"`.
4. `skipped_region_scope` leg: no coverage line.
5. Filters hook: cold cache → guides replace rails; `null` restores cache fallback.

## What remains (not in scope)

- **Multi-object `regions[]` framing** — separate track. `objectIndexById` is carried for contract parity but no region-picker or per-object tile badge exists on mobile.
- **Detected-attribute chips from the photo** (web runs `attributeDetector` client-side) — still absent.
- **Union facets** (`categories[]`/`brands[]`/`colors[]`) — mobile still sends singular values.
- `refinementGuides.colors` — carried but not rendered; colour chips keep the `facetCounts` (opposite-facet-scope) semantics, which are the honest counts for a facet-select rail.
- Gallery-pick forced 1:1 crop (P2 from wave-33) — untouched.
