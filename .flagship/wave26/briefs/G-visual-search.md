# W26-G — Visual search: use the embedding infra + multi-object selection

Evidence: Pinterest audit — visual search matches on colour-histogram heuristics (backend/api/src/lib/visualSimilarity.ts + routes/visualSearch.ts:484-561) even though pgvector media_embeddings power item_to_item recommendations (recommendations.ts:1109-1241); `vs.region` is singular (visual-search-queries.ts:188); backend `refinementGuides` field exists but is never populated (visualSearch.ts:598).

## Requirements

1. INVESTIGATE the embedding contract first: read lib/mediaEmbeddings.ts — confirm listing photos get embeddings (which model/dim), how item_to_item queries them, and whether coverage is total or partial (if partial, honest fallback to histograms for unembedded items is REQUIRED — never silently drop results).
2. Wire visual search ranking: when an embedding for the query image can be derived (if the query pipeline embeds user-uploaded images — check; if it doesn't, embedding the upload is the real gap — implement it via the existing embedding service seam), rank candidates by pgvector similarity instead of/in addition to histogram score. If upload-embedding isn't possible server-side today, keep histogram ranking and implement the PARTIAL honestly — report exactly what's missing (e.g. no image-embedding call for ad-hoc uploads).
3. Multi-object: extend `vs.region` (singular) to support multiple selected regions — backend accepts an array (web sends one per detected object); response groups or annotates results per object minimally. Keep backward compat for single-region callers (mobile may send single). Match existing route/Zod conventions in visualSearch.ts.
4. Populate `refinementGuides` honestly: derive chips from the matched result set's dominant facets (category/brand/colour counts over the match pool — reuse the facet-count approach) so the web refinement bar can render server guides when present, falling back to current manual chips.
5. Mobile out of scope except keeping the wire contract backward compatible.

## Constraints
- Additive changes in visualSearch.ts + lib/*; do NOT touch feed.ts, moodboards.ts, sellerHub.ts, checkout/order paths (parallel agents).
- Every claim in the UI about matching must stay honest ("heuristic" disclosure — update it only if the mechanism truly changes).
- Verify: backend tsc clean; if visualSearch tests exist, run them; web tsc clean.
- Report: .flagship/wave26/G-report.md; return status, files changed, verification summary, concerns — for BLOCKED parts, exact missing capability.
