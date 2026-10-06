# W26-G adversarial review — Visual search: embedding infra + multi-object

Reviewer pass over `backend/api/src/lib/visualQueryEmbeddings.ts` (new),
`routes/visualSearch.ts`, `lib/retrievalMeta.ts`,
`__tests__/visualSearchRoute.test.ts`, and the web `visualsearch/` diffs.
Verified live: `npx vitest run src/__tests__/visualSearchRoute.test.ts` →
24/24 pass; `npx tsc --noEmit` (backend/api) → clean.

**Verdict: no blockers, no dishonesty found.** The embedding leg is genuinely
checksum-anchored (mediaEmbeddingHandler.ts:264 stores sha256 of the exact
bytes embedded, so a `checksum_sha256` hit means those bytes really were
embedded), dormant-zero-coverage is disclosed truthfully, the blend is
correct, and the pure-histogram path is rank-identical to pre-change.
Findings below are medium → low → nit.

---

## Findings (ordered by severity)

### M1 (medium) — Live multi-object matching is pool-constrained by the primary object's detected facets; fixture mode diverges

`useVisualSearch.analyze` derives `nextAttrs` from `committedRegions[0]`
only (web/src/lib/hooks/visual-search-queries.ts:307-309), and
`requestFields` promotes the primary object's colour chip to
`facets.color` and its category chip to `category`
(visual-search-queries.ts:92-104). Both are *retrieval-scoped* — applied
inside the candidate SQL before any per-region scoring
(routes/visualSearch.ts:435-438 `l.category = $n`, :474-481
`FACET_SEARCHABLE_EXPR ILIKE`). So for a two-object frame (e.g. navy shoe
+ tan bag), the candidate pool is already restricted to listings naming
the *primary* object's colour/category before regions 2-4 ever score —
a secondary object's differently-coloured matches can never enter the
pool. "Best match across objects" (visualSearch.ts:731-743) then only
reorders within object 1's facet scope.

Fixture mode does NOT have this constraint —
`matchListingsAcrossRegions` substitutes each region's own detected
colour into the colour constraint per pass
(web/src/components/visualsearch/visualSearchEngine.ts:148-160), so the
demo path union-matches colours that live mode cannot return.

This is *honest* in that the colour chip is visibly an active filter
(the member can remove it and the union then works), and it was the
pre-W26 contract for single region. But the default flow makes secondary
regions mostly redundant for cross-colour/cross-category picks, which is
the canonical multi-object use case. Worth at least a follow-up
decision: suppress auto-facets on multi-region requests, or union facet
values across regions.

### L1 (low) — `similarityMethod`/`retrievalMeta.method` claims `'media_embedding'` response-wide on ≥1 covered candidate

visualSearch.ts:828-832 — with, say, 1 covered of 60 candidates the whole
response is labelled `media_embedding`. Mitigations exist
(`embeddingRanking.scoredCandidates`, the `note` naming the blend, the
status enum), and mobile's `honestNoteText` falls through to the honest
server `resultNote` for this method
(frontend/src/hooks/visualsearch/useVisualSearchResults.ts:262-265), so
no client overclaims — but a consumer reading `method` alone still
overstates coverage. Acceptable as documented; noted for completeness.

### L2 (low) — Test gaps vs the claims asserted in G-report

The 7 new tests (report says "6 new" — miscount: 4 multi-object + 2
embedding + 1 guides) assert blend math, region precedence, cap, and
guide derivation correctly, and they pass. Missing coverage for the
claims that matter most:

- **Uncovered-candidate fairness is unasserted.** The blend test's pool
  is a single listing `l1` that *is* covered
  (__tests__/visualSearchRoute.test.ts ~742-780); the `score = histScore`
  pure-histogram fallback branch (visualSearch.ts:762-764) — the explicit
  "nothing is silently dropped / no zero-vector penalty" promise — is
  never exercised. A two-row test with `similarityByListing` covering only
  `l1` would pin it.
- `embeddingRanking.status === 'skipped_region_scope'` on the wire is
  unasserted (the multi-object test only checks the leg wasn't invoked).
- `embedderConfigured === false` is unasserted on both paths.
- The embedding-only path (query features null + leg 'scored' →
  `score = embSim`, visualSearch.ts:760-761) is untested.

### L3 (low) — RegionPicker: exclusion scrim + duplicated dashed frame while drafting over ≥2 committed regions

VisualSearchRegionPicker.tsx:170 — `singleFocus = draftShown ??
(regions.length === 1 ? regions[0] : null)`. With ≥2 committed regions an
in-progress draft becomes `singleFocus`, so the 4-panel "everything else
is excluded" scrim renders around the draft (lines 245-265) — the exact
implication the file's own comment at :165-169 says multi-object must not
make — *and* the dashed draft rect renders twice (once at :266-276 inside
the singleFocus branch, again at :283-295). Cosmetic, but the comment at
:280-282 ("singleFocus branch already renders the dashed frame for the
zero/one-region case") is wrong about when that branch runs. Either drop
the second block or exclude drafts from `singleFocus` when
`regions.length > 1`.

### L4 (low) — `regions: []` hard-rejects instead of meaning "no regions"

visualSearch.ts:92-96 `.min(1).max(4)` — an empty array fails Zod parse
(pre-change, an unknown `regions` key was stripped silently). First-party
callers never send `[]` (web sends the field only when length > 1), so
this is third-party ergonomics, not a break — but `[]` → whole-image
would be the more forgiving contract.

### L5 (low) — Bound-asset coverage is capped at 500 on the embedding leg

visualQueryEmbeddings.ts:215 `limit: assetIds.length` is clamped inside
`nearestMediaEmbeddings` to `MAX_LIMIT = 500` (mediaEmbeddings.ts:372-375).
A pool of 60 listings with >~8 bound assets each can exceed it → some
bound assets never score. Uncovered listings keep histogram rank and
`scoredCandidates` discloses the actual coverage, so it degrades honestly
— but "every bound asset is eligible" (comment :213-214) isn't literally
true past the cap.

### L6 (low) — `resolveServingEmbeddingLineage` conflates "no ready rows" with "query failed"

mediaEmbeddings.ts:306-308 swallows any DB error to `null`, so
visualQueryEmbeddings.ts:172-178 reports `no_serving_lineage` ("no 'ready'
embeddings on this deploy") when the lineage query actually threw —
`'unavailable'` would be the truthful status for that case. Pre-existing
helper contract inherited by the new module; discloses dormancy either
way, just with the wrong reason.

### N1 (nit) — `note` copy claims a blend even when no histogram leg ran

visualSearch.ts:919-920 — when the query image fails sharp decode but the
checksum anchor scored (`hasImageScoring=false, embeddingScored=true`),
the note still says "blended with colour similarity" while every item is
pure-embedding. Vanishingly rare (embedded bytes were decodable at embed
time); the report's own wording is otherwise precise.

---

## Explicitly verified — no issues

- **Honesty**: `embedderConfigured: false` is correct (no request-time
  encoder exists — the only embedder is the worker's zero-vector stub,
  forced to `status='placeholder'` by `embeddingServingStatus`,
  mediaEmbeddingUtils.ts:93-101, so zero 'ready' rows today →
  `no_serving_lineage` → leg dormant). `'media_embedding'`/`media_embedding`
  method is emitted only when `status==='scored' && map.size>0`
  (visualSearch.ts:678-680). No UI string mentions embeddings when dormant —
  `liveMatchNote` only reaches the embedding copy on `method ===
  'media_embedding'` (visualSearchEngine.ts:211-219). `embeddingRanking`
  enumerates real outcomes incl. `skipped_region_scope`; web union matches
  (services/visualSearch.ts:99-111).
- **regions[] back-compat**: singular `region` schema unchanged
  (visualSearch.ts:84); `regions` wins when both sent (:602-607);
  `mobile` untouched (only sends `region`); max-4 enforced; per-element
  bounds refine retained; `objectScores` index-aligned to request regions
  with null slots on failed extraction (:731-743); `objectIndex =
  indexOf(best)` = argmax of raw scores — correct under uniform reach
  demotion.
- **Blend correctness**: covered → `0.65·cos + 0.35·hist`; uncovered →
  pure `histScore`; embedding-only → pure `embSim`; null-scored sort last
  via `?? -1` (:756-783). No zero-vector penalty anywhere — missing
  embeddings are simply absent from `similarityByListing`.
- **skipped_region_scope**: any `regions`/`region` request skips the leg
  (`effectiveRegions.length === 0` guard, :654) and ranks purely by
  per-region histogram — confirmed by test log (`embeddingStatus:
  "skipped_region_scope"`, `method: "heuristic_color_features"`).
- **refinementGuides**: counts over `candidateRows` (the ≤60 match pool),
  top-6 per dimension, colour substring rule identical to
  `countFacetValues` ILIKE semantics (:199-212), `null` on empty pool →
  key omitted. Guide chips apply through the same manual-filter commit
  path (`toggleGuide` → `requestFields`).
- **Pure-histogram path**: with no serving lineage the leg returns after
  one readDb query; `score = histScore` byte-for-byte the pre-change
  ordering. No rank regression; only +1–2 readDb queries per whole-image
  request.
- **Verification claims hold**: 24/24 vitest pass, backend tsc clean (both
  re-run by reviewer).
