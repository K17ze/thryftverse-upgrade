# Task T8 — R15: sponsored impressions recorded but never served + R16: search-eval too coarse

## R15 — Impressions now record the served set, not the candidate set

### Finding (verified)

- `applyPromotedSlots` (`routes/searchExtended.ts`, formerly ~L713) called
  `recordPromotionImpressions(db, placements.map(...))` for **every**
  fetched candidate, while `blendPromotedIntoResults`
  (`lib/promotionServing.ts`) silently drops all promoted units when
  `organic.length < slotEvery` (6). A 1–5-result page recorded 'impression'
  rows for ads that never reached the response — the metric's contract is
  "served into a response payload".
- With the current tail-drain blend the served set is binary — either no
  slot boundary was reached (nothing served) or every candidate trailed in
  (all served) — so the defect bit hardest exactly where the cap did:
  short pages.

### Fix

- **`lib/promotionServing.ts`** — the blend now exposes what it emitted:
  new `blendPromotedIntoResultsWithServed<T>(organic, promoted, slotEvery)`
  returns `{ items, served }`, where `served` is the stamped units actually
  placed in the response, in emission order. `blendPromotedIntoResults`
  is kept as a backward-compatible `.items` wrapper (feed.ts and existing
  tests compile unchanged).
- **`routes/searchExtended.ts`** — `applyPromotedSlots` joins `served`
  back to placements via the stamped `promotionId` and calls
  `recordPromotionImpressions` only for those placements; no served units
  → no INSERT at all.
- **Vocabulary**: the `promotion_impressions.event_type` CHECK (migration
  301) allows only `'impression' | 'click'` — there is no `'served'` type
  to mint, so `'impression'` remains the served-into-a-response event and
  the column comment on `recordPromotionImpressions` now states the
  served-set contract plus the retry/dedup policy explicitly:
  at-most-once per response (fire-and-forget, failures logged never
  retried), no dedup on impressions — every served response is a distinct
  fact (cache-hit re-serves legitimately re-record); only clicks dedupe.
- Flat-per-day charging untouched — this was metric truthfulness, not
  billing.

## R16 — Graded relevance + order-sensitive + invariant-aware eval

### Gaps closed

- **OR-relevance → authoritative per-item grades.** `JudgedQuery` gains
  `relevanceGrades?: Record<string, number>` (0–3). In fixture mode a
  graded query's judgement is qrels-authoritative: an item the judgement
  didn't grade scores 0 **even if a brandIn/categoryIn predicate
  matches** — the "non-bag Chanel counts for 'chanel bag'" defect.
  Explicit grades override `relevantIds` (which keep default grade 2);
  binary relevance stays `grade >= 1` so the existing 58-query corpus is
  binary-identical. Under `--live`, fixture ids are unverifiable → the
  predicates apply exactly as before.
- **NDCG@k + MRR** per query and in aggregate (`meanNdcgAtK`, `meanMrr`),
  with exponential gains (2^g − 1) and an IDCG over the judged gain
  multiset (explicit grades + ungraded relevantIds + observed predicate
  matches — documented approximation for ungraded queries). Both feed the
  baseline diff per-query and in aggregate.
- **Sort invariants** — every emitted item must obey the requested sort
  key on projected fields: `price_asc`/`price_desc` (priceGbp + id DESC
  tiebreak), `recent` (createdAt + id), `ending_soon` (ends_at ASC NULLS
  LAST + createdAt + id), `relevance` (rank order, tolerant to the ×0.3
  limited-seller demotion so reach-limited rows can't false-flag;
  `most_liked` is honestly unverifiable — like_count isn't projected).
  Violations are hard failures.
- **Filter/facet invariants** — every emitted item must satisfy the
  query's exact-match filters: `brands[]`, `sizes[]`, `condition`,
  `priceMin/Max`, and `category` (folded equality or `categoryIn`
  membership — the alias-resolved expectation set). `includeSold` and
  `sustainableOnly` aren't projected on items → documented unverifiable.
- **Version pins** — every run and baseline now carries
  `judgementsVersion` (`judgements-t8-v2`), `corpusVersion`
  (`corpus-w32-v1`), `metricsVersion` (`search-eval-metrics/v2`);
  fixture and live baselines stay in separate per-mode files; baseline
  schema bumped to `search-eval-baseline/v2` with v1 files still
  diffable (missing metrics skip cleanly).

### Graded corpus entries (additive, binary-equivalent)

`brand-nike` {Jordan:3, Dunk:2}, `brand-chanel-bag` {flap:3},
`electronics-iphone` {iphone13:3}, `desc-term-trainers` {Jordan:3,
Samba:2}, `attr-cashmere` {Johnstons:3, MaxMara:2} — all score identical
precision/recall/hit as before, and two (`brand-nike`, `desc-term-trainers`)
now surface an honest NDCG of ~0.83: the fixture ranks the grade-2 item
above the grade-3 one, a ranking observation flat precision could never
express.

## Verification

- `npx vitest run src/routes/promotionServedImpressions.test.ts src/search/evalRunner.test.ts` — **16/16 pass**:
  - blend: 0- and 5-organic pages serve nothing (`served` empty); a
    7-organic page reports exactly the emitted units; compat wrapper intact.
  - route: a 3-organic page with 2 candidates records **zero**
    `promotion_impressions` inserts; an 8-organic page records exactly the
    two served placements (`'impression'`/`'search'` params asserted).
  - eval: graded-query OR-inflation fixed (precision 1→0.5 for an
    ungraded brand-mate); same-brand reorder drops NDCG 1→0.61 / MRR
    1→0.5 and the baseline diff flags it; equal-grade reorder is neutral;
    `price_asc` violation and a brands/priceMax bypass are hard failures
    and baseline regressions; live mode falls back to predicates; version
    pins asserted.
- `node --import tsx --test` on the three adjacent node:test files
  (promotions, searchExtended, evalFixturePool) — **48/48 pass**.
- `npx tsx scripts/run-search-eval.ts` (fixture, in-memory) — **58/58
  queries PASS, 0 hard failures, mean precision/hit/zero-accuracy 1.000,
  mean NDCG 0.993, MRR 1.000; no regressions vs the stored v1 baseline.**
- `npx tsc --noEmit` — clean for all touched files (the tree has
  pre-existing concurrent-session errors in `auctionOutbox.test.ts` /
  `auctionSweepHandler.ts`, unrelated).

## Concerns / out of scope

- **`routes/feed.ts` has the same defect** — both call sites (feed_home
  ~L619, feed_discover ~L1499) still record impressions for the full
  candidate list rather than the served set. It is dirty in the working
  tree (concurrent session) and outside this task's ownership list, so it
  was deliberately left untouched; the new
  `blendPromotedIntoResultsWithServed` is a drop-in fix whenever its
  owner picks it up.
- The blend's tail-drain means `served` is currently all-or-nothing —
  the route intersects anyway, so if the blend ever caps mid-list the
  recording stays correct without a route change.
- The stored `eval/search-eval-baseline.fixture.json` was intentionally
  **not** regenerated (outside ownership; a v2 baseline should be cut via
  `--write-baseline` in the owning session). v1 baselines diff cleanly —
  new metrics are absent → skipped.
- Relevance-sort invariant checks raw `rank` ordering with a ×0.3
  reach-demotion allowance; a suspended/limited-heavy live corpus could
  in theory emit a raw-rank inversion beyond that bound — flagged as a
  hard failure for triage rather than silently ignored, by design.
