# W26-G repair — adversarial-review findings resolution

Repair pass over `review-G.md`. All fixes landed in visual-search files
only; nothing committed.

## Per-finding resolution

### M1 (medium) — multi-object pool constrained to object-1 facets — FIXED

Root cause: detected chips were derived from `committedRegions[0]` only, and
`requestFields` promoted them to single-value hard SQL filters
(`l.category = $n`, `l.brand ILIKE`, `FACET_SEARCHABLE_EXPR ILIKE`) applied
before per-region scoring.

Fix — union semantics end-to-end (widen, never narrow):

- **Wire contract (additive, backward-compatible):** new optional plural
  fields `categories[]`, `brands[]` (max 4 each) and `facets.colors[]` in
  `visualSearchBodySchema` (visualSearch.ts:53-71, 84-96). Singular fields
  unchanged — mobile/first-party single-region payloads are byte-identical.
- **Backend pooling (visualSearch.ts:480-502, 532-559, 608-615):**
  `dedupeTerms()` merges singular + plural fields into one trimmed,
  case-insensitive-deduped term list. One term emits the original
  single-value predicate verbatim; ≥2 terms emit `l.category = ANY($n::text[])`,
  `l.brand ILIKE ANY($n::text[])`, `FACET_SEARCHABLE_EXPR ILIKE ANY($n::text[])`.
  OR-within-dimension / AND-across-dimensions — a region-2 red bag now
  enters the pool even when region 1 is a blue jacket. The style-facet
  count scope applies the same union via `applyColorFacets`; the colour
  scope still excludes the colour dimension entirely (standard
  faceted-search convention preserved).
- **Web request derivation (visual-search-queries.ts:106-160, 374-410,
  470-508):** `requestFields` now takes one `DetectedAttribute[]` per
  committed region and unions colour/category/brand across them
  (manual member-chosen values still win outright). `analyze` computes
  per-region `attrSets` via `detectAttributes(fileName, extractFeatures(
  decoded, region))`; `rematch` recomputes them when the decoded bitmap is
  held, falling back to `[attributes]` otherwise. Single-region requests
  emit `category`/`brand`/`facets.color` exactly as before.
- **Post-filter parity:** `passesDetectedConstraints`
  (engine/visualFilters.ts:59-102) now accepts per-region attribute sets —
  a dimension constrains only when some object detected it, and a listing
  passes on ANY object's term. `filterServeItems` passes the same union
  the wire carried, so secondary-object hits are not re-filtered away.
- **Fixture parity (visualSearchEngine.ts:122-230):**
  `matchListingsAcrossRegions` now derives per-region attribute sets
  (`detectAttributes(fileName, regionFeatures)`) and runs a single
  union-constrained pass — colour exclusion only when the named colour is
  far from EVERY region (still lenient on colour-less listings), category/
  brand via the union `passesDetectedConstraints`. Scoring = best
  per-region score; `objectIndexById` records the surfacing object. The
  ≤1-region path delegates to `matchListings` unchanged.

### L1 (low) — method 'media_embedding' on ≥1 covered candidate — RESOLVED (documented + strengthened)

`similarityMethod`/`retrievalMeta.method` keep `'media_embedding'` when the
leg scored ≥1 candidate — it names the strongest leg that actually produced
ranked scores; flipping to `heuristic_color_features` on partial coverage
would under-claim a real blend (a worse dishonesty). Coverage is now
non-overstated on two surfaces: `embeddingRanking.scoredCandidates` (exact
count) and the `note` copy, which states `"N of M candidates have
embeddings; the rest keep their heuristic rank"` (visualSearch.ts:997-1007).
Pinned by the uncovered-candidate test asserting `scoredCandidates === 1`
of a 2-row pool.

### L2 (low) — test gaps — FIXED

- Uncovered-candidate pure-histogram fairness: new test builds a 2-row pool
  with `similarityByListing` covering only `l1` → `l2` keeps exactly
  `0.87` (no zero-vector penalty), `l1` blends to `0.65·0.9 + 0.35·0.87`
  (test.ts ~800-830).
- `embedderConfigured === false` asserted on the heuristic path and the
  `media_embedding` path.
- `embeddingRanking.status === 'skipped_region_scope'` asserted on the
  multi-object test.
- Embedding-only path (query features null + leg 'scored') pinned: pure
  `embSim` score and no blend claim in `note`.

### L3 (low) — RegionPicker scrim + duplicated draft rect — FIXED

`singleFocus` is now `draftShown` only when `regions.length === 0`, or
`regions[0]` when exactly one committed region and no draft
(VisualSearchRegionPicker.tsx:165-177). Drafting a 2nd+ region no longer
renders the exclusion scrim. The second dashed-rect block now gates on
`draft && regions.length > 0` (:287-300), so the draft rect renders exactly
once in every state (scrim branch covers only the zero-region first-frame
case — stale comment corrected).

### L4 (low) — `regions: []` rejects — FIXED

`.min(1)` removed from the `regions` schema (visualSearch.ts:113-116); the
existing `payload.regions.length > 0` check in `effectiveRegions` already
treats `[]` as absent → falls through to `region`/whole-image. Max-4 cap
retained. New test asserts `[]` doesn't reject and `region` still applies.

### L6 (low) — lineage query failure misreported as no_serving_lineage — FIXED

`resolveServingEmbeddingLineage` gained `opts.throwOnError`
(mediaEmbeddings.ts:261-264, 305-316): default keeps the pre-existing
null-on-error contract other consumers rely on (recommendations.ts,
mediaEmbeddingPgvector.test.ts); `rankCandidatesByUploadEmbedding` passes
`throwOnError: true` so a failed lineage query propagates to the outer
catch → `EMPTY_RANKING('unavailable')` — the honest status. The catch now
also `logger.warn`s the failure instead of silently swallowing
(visualQueryEmbeddings.ts:170-178, 254-262). `'no_serving_lineage'` now
literally means the query ran and found no ready rows.

### N1 (nit) — note claims "blended" when no histogram leg ran — FIXED

The embedding note branches on `hasImageScoring`: blend copy only when the
histogram leg actually produced scores; otherwise "Results ranked by stored
image embeddings — N of M candidates have embeddings; the rest are
unranked." (visualSearch.ts:997-1007). Pinned by the new embedding-only
test (`note` must not contain 'blended').

## Not addressed (out of repair scope)

- **L5** — bound-asset coverage capped at 500 (`nearestMediaEmbeddings`
  MAX_LIMIT). Degrades honestly (`scoredCandidates` discloses); raising the
  cap is a perf decision, not a correctness fix.

## Verification

- `backend/api`: `npx tsc --noEmit` → clean.
- `npx vitest run src/__tests__/visualSearchRoute.test.ts` → **29/29 pass**
  (24 previous + 5 new: `regions: []` fallback, facet/category/brand union,
  single-value predicate parity, uncovered-candidate fairness,
  embedding-only path).
- `web`: `npx tsc --noEmit` → clean; `eslint` on all touched files → clean.
- Mobile (`frontend/`) untouched — singular `region`/`category`/`brand`/
  `facets.color` contract byte-identical.
