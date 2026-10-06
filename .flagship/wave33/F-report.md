# wave33 · Task F — O27 multi-region pool scoping + similarityMethod honesty

Scope: finding O27 (`wave26/review-G.md` M1 + L1, lines 30–59) — "the
multi-region visual-search candidate pool is still bounded by region-1
colour/category facets, and `similarityMethod` claims `media_embedding`
response-wide even when candidates come from facet fallbacks."

Backend only (`backend/api`), plus additive wire-type declarations in the
web visual-search service so consumers can see the new fields. No DB/
Docker. Not committed, per instructions.

## Verdict: partially stale (pool half), confirmed (method half)

### Candidate-pool half — already repaired in the W26 rework, residual = undocumented intent

The M1 repair the review asked for ("union facet values across regions")
is already landed end-to-end:

- **Wire contract** — `routes/visualSearch.ts:62-71,96-99`: plural
  `categories`/`brands`/`facets.colors` fields, each ≤ `MAX_OBJECT_REGIONS`.
- **Pool builder** — `visualSearch.ts:511-578`: `dedupeTerms` merges
  singular + plural into one term list; >1 term emits
  `= ANY($n::text[])` / `ILIKE ANY(...)` — OR within a dimension, never
  an intersect. The existing test `unions plural facet/category/brand
  terms (M1)` pins it.
- **Web client** — `web/src/lib/hooks/visual-search-queries.ts:114-159`
  (`requestFields`) detects attributes per committed region and sends the
  union; the live post-filter (`passesDetectedConstraints`,
  `engine/visualFilters.ts:67-93`) and the fixture matcher
  (`matchListingsAcrossRegions`) apply the same OR semantics, so fixture
  and live agree.
- **Mobile** sends only singular `region` — single-object contract,
  unaffected.

**Residual that remained:** a multi-region request carrying only singular
`category`/`facets.color`/`brand` still narrows the whole pool to those
terms — the server cannot distinguish "member-chosen filter" from
"region-1 auto-derived chip". Per the query contract (`facets` are
member-visible retrieval-scoped selections rendered as active chips),
shared-pool application **is the product intent**; per-object detected
values are the plural fields' job. This is now stated explicitly in the
`regions` schema doc (`visualSearch.ts:118-127`) and pinned by a new test
asserting a singular `facets.color` on a 2-region request produces
exactly one single-term `ILIKE` — no server-invented union, no per-region
faceting.

No server-side change was needed for the pool itself; faking per-region
facets from feature vectors server-side would be dishonest (the facet
match is text-over-listings, not image-derived).

### similarityMethod half — confirmed, fixed per-candidate

`visualSearch.ts` stamped `similarityMethod: 'media_embedding'` /
`retrievalMeta.method` whenever the embedding leg scored ≥1 of up-to-60
candidates — uncovered rows kept histogram scores and unscored rows were
facet-pool members, all under the `media_embedding` label. The prose
`note` already disclosed coverage ("N of M candidates have embeddings"),
but a consumer reading `method` alone overstated it.

Fix (additive, no enum change — see compatibility below):

- **Per-item `matchMethod`** on every result row
  (`visualSearch.ts:153-174` type, `:835-838` init, `:872-895` scoring,
  `:1109-1114` serialization):
  - `'media_embedding'` — an embedding cosine contributed (pure or the
    0.65/0.35 blend).
  - `'heuristic_color_features'` — colour-histogram score only; no bound
    'ready' embedding for the listing.
  - `'filter_only'` — surfaced on the shared facets alone (no visual
    score), or the whole response ran without image scoring.
- **`embeddingRanking.candidateCount`** (`visualSearch.ts:1008-1012`) —
  the denominator for `scoredCandidates`, so coverage is a computable
  fraction instead of prose ("1 of 60"). Also stamped on
  `skipped_region_scope` (0 of N — honest denominator).
- **Docs** — `retrievalMeta.ts` `media_embedding` entry and the route's
  similarityMethod comment now state the response-level method is a
  pool-level claim and `matchMethod` is the per-candidate truth.
- Scoring refactor kept byte-identical semantics: the `embSim`/`histScore`
  branch is unchanged math; `matchMethod` rides alongside.

## Contract compatibility

**Fully additive — nothing removed or re-valued.** `similarityMethod` /
`retrievalMeta.method` keep their values (`media_embedding` still means
"embedding leg scored ≥1"), so both first-party consumers are untouched:

- Web `liveMatchNote` (`web/src/components/visualsearch/visualSearchEngine.ts:242-266`)
  maps `method === 'media_embedding'` to the server's `note`, which
  already names the coverage.
- Mobile `honestNoteText` (`frontend/src/hooks/visualsearch/useVisualSearchResults.ts:254-266`)
  falls through to `resultNote` for `media_embedding` — same honest copy.
- `embeddingRanking.candidateCount` and per-item `matchMethod` are new
  optional fields; mobile's `ApiListingRow` (shared row type) ignores
  them safely. Web's `services/visualSearch.ts` declares both
  (`candidateCount`, `matchMethod`) so a future per-row label is typed.

Rejected alternative: a new response-level enum value (e.g.
`'media_embedding_partial'`) — would silently drop web/mobile onto the
generic `note` branch and break any `=== 'media_embedding'` telemetry;
per-item truth + a numeric denominator is strictly more informative and
breaks nothing.

## Files changed

- `backend/api/src/routes/visualSearch.ts` — `ItemMatchMethod` type,
  per-row `matchMethod` tracking through both scoring branches,
  `embeddingRanking.candidateCount`, item serialization, doc comments
  (`regions` shared-facet intent, method semantics).
- `backend/api/src/lib/retrievalMeta.ts` — `media_embedding` doc now
  states the pool-level semantics + per-item `matchMethod` coverage.
- `backend/api/src/__tests__/visualSearchRoute.test.ts` — 4 new tests
  (below).
- `web/src/lib/api/services/visualSearch.ts` — additive wire types:
  `matchMethod` on items/results rows, `candidateCount` on
  `VisualSearchEmbeddingRanking`, doc update on `method`.

## Tests

New coverage in `visualSearchRoute.test.ts` (now 33 tests):

- `stamps per-item matchMethod honestly when the pool mixes legs (O27)` —
  3-row pool, embedding leg covers `l1` only: `l1.matchMethod ===
  'media_embedding'`, `l2 === 'heuristic_color_features'`, `l3` (no
  primary image, never scoreable) `=== 'filter_only'` with null score;
  `scoredCandidates: 1`, `candidateCount: 3`.
- `stamps heuristic_color_features per item when only the colour leg ran`
  — method and per-item agree.
- `stamps filter_only per item when no image scoring ran` — fallback
  branch stamps `filter_only` per row.
- `applies singular facet fields as shared pool filters on multi-region
  requests (O27 intent)` — 2-region request + `facets.color: 'Navy'` →
  exactly one single-term `ILIKE` in the candidate SQL, no `ANY()` —
  pinning the documented shared-filter contract.

## Verification

- `npx tsc --noEmit` (backend/api) — clean.
- `npx vitest run src/__tests__/visualSearchRoute.test.ts` — **33/33 pass**
  (was 29; +4 O27 tests). Log confirms mixed legs:
  `method: "media_embedding"` with `candidateCount: 3`,
  `embeddingScoredCandidates: 1`.
- Not committed — per task instructions.

## Honest limits

- `matchMethod: 'media_embedding'` covers both pure-embedding and blended
  items; the blend weight is a constant (`EMBEDDING_BLEND_WEIGHT = 0.65`)
  disclosed in the `note`, not re-labelled per item — a finer split
  (`'media_embedding_blend'`) was judged noise.
- Unscored pool members show `matchMethod: 'filter_only'` — accurate
  (they arrived via filters) though they appear in a "visual" response;
  `similarityScore: null` already signals no visual rank.
- Web/mobile UIs don't render `matchMethod` yet — the fields exist for
  consumers; a per-row badge is a follow-up UI decision, not required for
  contract honesty.
