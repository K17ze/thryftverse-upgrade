# W26-G — Visual search: embedding infra + multi-object selection

**Status: PARTIAL (all requirements implemented; the embedding leg is wired
end-to-end but honest-dormant — see "The real gap").**

## Investigation findings (Req 1 — the embedding contract)

- `media_embeddings` stores BYTEA float32 vectors keyed by
  `(media_asset_id, model_id, model_version, preprocessing_version)` with a
  `checksum_sha256` of the exact bytes embedded (migration 145). Migration 326
  provisions `embedding_vec vector(512)` + ANN index when pgvector exists;
  `lib/mediaEmbeddings.ts` serves nearest neighbours via
  `ORDER BY embedding_vec <=> $1::vector`, degrading honestly to a bounded
  BYTEA scan.
- `resolveServingEmbeddingLineage()` elects ONE serving lineage (promotion-
  governed via `model_artifacts`, `status='ready' AND norm>0`) — the same
  contract `recommendations.ts` item_to_item uses (routes/recommendations.ts:1109-1241).
- **Coverage is not just partial — it is structurally zero today.** The only
  encoder is `generatePlaceholderEmbedding` in the worker handler, which
  returns a 512-dim zero vector; `embeddingServingStatus` forces such rows to
  `status='placeholder'` (never 'ready'). No 'ready' row exists until a real
  model (e.g. SigLIP 2) is registered, run, and promoted.
- **There is no request-time image→embedding call.** The placeholder is a
  private worker function, not an embedder service the route can call, and
  its output is unrankable anyway.

## The real gap (Req 2 — honest PARTIAL)

Embedding an ad-hoc upload is impossible server-side today: no callable
encoder exists. What I built instead is the only truthful derivation that
exists now, plus the full ranking path behind it:

- `lib/visualQueryEmbeddings.ts` (new): `rankCandidatesByUploadEmbedding`
  resolves the serving lineage → reuses the stored embedding of a
  **byte-identical** asset as the query vector (`checksum_sha256` match —
  those exact bytes were really embedded, so the vector is derived, never
  fabricated) → maps candidates to bound assets via `media_bindings` →
  ranks only the candidate pool through `nearestMediaEmbeddings` →
  per-listing best cosine similarity.
- Whole-image queries only: a cropped query has no stored vector, so region
  requests report `embeddingRanking.status: 'skipped_region_scope'` rather
  than anchoring a 'region'-scoped result to a whole-frame embedding.
- Blend: covered candidates score `0.65·cosine + 0.35·histogram`;
  uncovered candidates keep their pure histogram score (never dropped);
  embedding-only coverage still ranks. `similarityMethod`/`retrievalMeta.
  method` become `'media_embedding'` (new honest union member) only when ≥1
  candidate actually scored. `embedderConfigured` stays `false` — correctly,
  since no request-time embedder exists; the `embeddingRanking` block
  (`status`, `scoredCandidates`, `method`, `degraded`) discloses exactly why.
- When a real encoder ships, the route needs only an upload-embedding call
  in place of the checksum anchor — the lineage, ANN/exact/scan serving,
  blending, and disclosure are already correct.

## Multi-object (Req 3)

- Backend accepts `regions[]` (max 4, same 0.04 floor/bounds refine as the
  singular field); `regions` wins when both are sent; `region` unchanged —
  mobile wire contract is backward compatible.
- One query feature set per region (index-aligned, null slot on failed
  extraction). Item score = best across objects; multi-object items carry
  `objectScores[]` (per-region) and `objectIndex` (argmax). `queryScope:
  'region'` only when a crop actually ran.
- Web: `useVisualSearch` holds `regions[]`, sends `regions` for >1 /
  `region` for 1; the picker now frames numbered objects (drag/tap add, ×
  removes, cap enforced, arrow keys nudge the latest). Fixture mode matches
  per region with each region's own detected colour substituted into the
  colour constraint, merges by best rank. Result tiles badge `objectIndex+1`
  matching the frame numbers.

## refinementGuides (Req 4)

- The field did not exist anywhere (brief's line ref was stale) — added and
  populated: `refinementGuides.categories/brands/colors` = top-6 dominant
  facets over the candidate match pool (category/brand counts; colours via
  the same substring rule as `countFacetValues` evaluated in-memory).
- Web renders them as an "In these results" chip row (`value · count`) that
  toggles the corresponding single-value manual filter via `toggleGuide`
  (same commit path as the filter panel's Apply); absent guides fall back
  to the unchanged detected-chips bar.

## Files changed

- `backend/api/src/lib/visualQueryEmbeddings.ts` (new)
- `backend/api/src/routes/visualSearch.ts` (regions[], per-region scoring,
  embedding leg + blend, refinementGuides, disclosure fields)
- `backend/api/src/lib/retrievalMeta.ts` (additive `'media_embedding'`)
- `backend/api/src/__tests__/visualSearchRoute.test.ts` (mock seam + 6 new tests)
- `web/src/lib/api/services/visualSearch.ts` (regions, guides,
  embeddingRanking, objectIndexById)
- `web/src/lib/hooks/visual-search-queries.ts` (regions[], serve guides,
  toggleGuide, per-region fixture matching)
- `web/src/components/visualsearch/{visualSearchTypes,visualSearchEngine,
  VisualSearchRegionPicker,VisualSearchQueryPanel,VisualSearchRefinementBar,
  VisualSearchClient,VisualSearchResults,VisualSearchResultsGrid}.{ts,tsx}`

## Verification

- `backend/api`: `tsc --noEmit` clean; `vitest visualSearchRoute.test.ts`
  24/24 pass (6 new: per-region extraction+annotation, plural precedence,
  single-region unchanged, region cap, embedding status reporting,
  media_embedding blend math, guides derivation).
- `web`: `tsc --noEmit` clean; `eslint` on touched files clean.

## Concerns / honesty notes

- **Blocked capability**: request-time image→embedding for arbitrary uploads.
  Needed: a real encoder (model registered in `model_artifacts`, exposed as
  a callable service), plus backfill producing `status='ready'` rows. Until
  then the embedding leg serves only byte-identical uploads and reports
  `no_serving_lineage`/`no_query_embedding` truthfully.
- Checksum anchoring matches only exact bytes — a re-encoded/screenshotted
  catalogue photo won't hit. Correct but low-recall by design.
- Fixture-mode chips remain kind-keyed (one colour chip = primary region);
  per-region colours apply in matching but can't each be displayed.
- Mobile untouched; `region` singular contract intact.
