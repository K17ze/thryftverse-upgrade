# wave33 · Task E — O12 rolling diversity metric on discovery/recommendation surfaces

Scope: finding O12 — no rolling diversity metric on discovery/recommendation
surfaces (DPP/soft-spacing + holdout guard). Feeds could silently collapse
into monotone brand/category repetition with nothing measuring it.

Deliverable: a pure sliding-window diversity metric (`feedDiversity`), a
fixture-mode eval guard (`eval:feed-diversity`) with a persisted baseline +
collapse floors, and per-serve diagnostics stamped onto both live surfaces.
No DB/Docker required.

## Metric definition + justification

`feedDiversity(items, opts)` — `backend/api/src/lib/feedDiversity.ts` — is a
pure function over an ordered, already-served item list. Items carry the
metadata the surfaces actually emit: `sellerId` (seller or creator id),
`brand`, `category`, and an optional `slot` label.

Per sliding window (default **10** — roughly one viewport-plus-scroll of the
masonry feed; slides by 1):

- **distinct sellers / brands / categories** — the headline "how many
  different things did the user just see" counts.
- **normalized Simpson diversity** per facet: `λ = Σ pᵢ²` over known values,
  reported as `(1 − λ) / (1 − 1/n)` so a perfectly mixed window scores
  exactly 1 and a monotone window exactly 0 *regardless of window size*
  (raw Gini–Simpson tops out at `1 − 1/n`, which would make thresholds
  window-size-dependent).
- **same-seller cluster penalty** — fraction of adjacent pairs sharing a
  seller. A window can be brand-diverse yet still be one seller's shop
  dump; adjacency catches what distribution statistics miss.

Composite `score` = coverage-weighted facet mix (weights seller 0.45 /
brand 0.30 / category 0.25 — seller highest because the worst collapse mode
on a peer marketplace is one seller owning the viewport; brand edges
category because "10 items, all Nike" is the failure the finding names)
**minus** the cluster penalty, averaged across windows. `worstWindowScore`
keeps the minimum so a locally collapsed stretch can't hide inside a good
mean.

Whole-list absolutes accompany the windowed stats: `topSellerShare` /
`topBrandShare` / `topCategoryShare` and `maxConsecutiveSame{Seller,Brand,
Category}` — the collapse signatures a floor can assert directly.

Facets are **coverage-weighted**: a facet known on 30% of a window's items
contributes 30% of its weight, and a fully-unknown facet is excluded rather
than scored. Looks/posters/moodboards carry no brand/category — this stops
metadata-poor units being scored as "diverse" or counted as a phantom
distinct value. `coverage` is reported explicitly so the metadata floor is
visible.

## Where it runs

- **`npm run eval:feed-diversity`**
  (`backend/api/scripts/run-feed-diversity-eval.ts`) — measures the REAL
  ranked-list producers over the deterministic eval corpus
  (`src/search/evalCorpus.ts`), no infra:
  - `discover` — `scoreDiscoverListingCandidate` + `composeDiscoveryPage`
    from `src/lib/discoveryComposition.ts`, **extracted** from
    `routes/feed.ts` this wave so the eval exercises the production mixer
    rather than a re-implementation.
  - `for_you` — `rerankCandidates` (`routes/recommendations.ts`, the
    "Reranking & Diversity Engine") over the corpus with a cold-start
    profile — mixer-level diversity, not preference-driven concentration.
- **Per-serve diagnostics (the rolling-truth seam):**
  - `/feed/discover` logs `{score, worstWindowScore, topSellerShare,
    maxConsecutiveSameSeller}` per page via `request.log.debug`
    (`routes/feed.ts`).
  - `/recommendations` stamps `decision.diagnostics.feed_diversity` on every
    serve — cache hit, decision-service, and fallback paths — which persists
    into `recommendation_serves.diagnostics` JSONB, the existing analytics
    sink. The item's `policy` ('exploit' | 'explore') is carried as the
    `slot` label, so `slots.explore` vs `slots.exploit` appears
    automatically once `exploration_rate > 0`.

## Baseline + guard

`eval/feed-diversity-baseline.fixture.json`
(`schema: feed-diversity-baseline/v1`), same pattern as
`eval:search`'s baseline. Guard is two-layered:

1. **Absolute floors** (no baseline needed — collapse trips them outright):
   `topSellerShare ≤ 0.5`, `topBrandShare ≤ 0.6`, `topCategoryShare ≤ 0.6`,
   `maxConsecutiveSameSeller ≤ 4`, `meanSellerDiversity ≥ 0.25`,
   `score ≥ 0.3`.
2. **Baseline regression diff**: composite score drop > 0.10, or any
   diversity metric drop > 0.15 / concentration metric rise > 0.15.

A **synthetic monotone canary** runs every invocation — a fully collapsed
feed must trip floors or the run fails with "guard is broken". Verified:
tampering the baseline upward produces `REGRESSIONS vs baseline` + exit 1.

### Measured baseline (fixture corpus, window=10, limit=20)

| surface | score | worstWindow | sellerDiv | topSeller | maxRunSeller |
|---|---|---|---|---|---|
| discover | 0.526 | 0.384 | 0.745 | 0.30 | 3 |
| for_you | 0.600 | 0.391 | 0.806 | 0.28 | 3 |

### Threshold choice

Floors sit ~40–50% below the measured baseline (`score` floor 0.3 vs
observed 0.53–0.60; `topSellerShare` floor 0.5 vs observed 0.30) and far
above trivial noise — the fixture is fully deterministic, so any drift is a
real code/corpus change. The floors encode "collapse by definition": a page
where one seller owns half the units, or 5+ consecutive units share a
seller, is monotone regardless of what the baseline once said.

## Holdout / explore-slot check

Explore slots exist only in the **decision-service contract**
(`policy: 'exploit' | 'explore'`, `exploration_rate`, propensity logging on
`recommendation_impressions`). The local mixers allocate none —
`fallbackDecision` runs `exploration_rate: 0` and stamps every item
`exploit`; `rerankCandidates` carries no policy at all. So **feed-vs-holdout
cannot be measured in fixture mode and is not faked**: `feedDiversity`'s
`slot` label is the seam — when the decision service allocates explore
slots, the per-serve `diagnostics.feed_diversity.slots` breakdown splits
exploit vs explore automatically (already wired in `routes/recommendations.ts`).

## Honest limits

- **Fixture ≠ production traffic.** ~35 listings across ~8 sellers, no
  look/poster/moodboard corpus rows — `discover` is measured on its
  listings slice only. Production numbers need `--live`-style runs against
  the analytics sink.
- **Rolling-window truth needs the sink.** `feedDiversity` measures one
  served page; cross-serve rolling diversity (decay, per-user exposure)
  must aggregate `recommendation_serves.diagnostics.feed_diversity` /
  feed logs — now stamped, not yet aggregated. Follow-up: extend
  `scripts/recommendation-health.mjs` (live `check:recommendations`) to
  roll up the new diagnostics field — it already computes a raw
  `top_seller_share` from impressions.
- **Observed mixer property (documented, not changed):** on a
  type-homogeneous candidate pool the `MAX_CONSECUTIVE_SAME_TYPE` cap forces
  the relax branch every pick, so `MAX_SELLER_RATIO` is best-effort, not
  hard — visible in `discoveryComposition.test.ts` and in the discover
  surface's `clusterPenalty` 0.33. In production the mixed-type pool keeps
  it binding; flagged for a future mixer hardening pass if discover ever
  goes listing-heavy.

## Deliverables

- `backend/api/src/lib/feedDiversity.ts` — the metric (pure).
- `backend/api/src/lib/discoveryComposition.ts` — `composeDiscoveryPage` +
  `scoreDiscoverListingCandidate` extracted from `routes/feed.ts` (behaviour
  preserved verbatim; constants exported).
- `backend/api/src/lib/feedDiversity.test.ts` — 12 tests: collapse,
  localisation, cluster penalty, coverage, shape/determinism, slots.
- `backend/api/src/lib/discoveryComposition.test.ts` — 11 tests for the
  extracted mixer contract.
- `backend/api/src/routes/feed.ts` — uses the extracted mixer; per-serve
  diversity log.
- `backend/api/src/routes/recommendations.ts` — `feed_diversity` stamped
  into serve diagnostics on all paths.
- `backend/api/scripts/run-feed-diversity-eval.ts` + `eval:feed-diversity`
  npm script + `eval/feed-diversity-baseline.fixture.json`.

## Verification

- `npx tsc --noEmit` — clean.
- `node --import tsx --test src/lib/feedDiversity.test.ts
  src/lib/discoveryComposition.test.ts` — 23/23 pass.
- `tsx scripts/run-feed-diversity-eval.ts` — prints both surfaces, canary
  trips 6 floors, baseline diff clean, `PASS` (exit 0).
- Negative check: inflated baseline → `REGRESSIONS vs baseline` + exit 1.
- Not committed — per task instructions.
