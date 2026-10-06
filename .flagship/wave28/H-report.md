# W28-H — Search-eval harness (Q axis) — report

## Status: COMPLETE

`eval:search` exists, runs deterministically with zero infra, scores a
judged query set, diffs against a stored baseline JSON, and exits nonzero
on regression beyond tolerance. Verified end-to-end.

## What was investigated

- `/search/listings` (backend/api/src/routes/searchExtended.ts:629) is a
  Redis-cached wrapper around `computeSearchResults` (searchExtended.ts:78)
  — raw Postgres FTS (`search_vector @@ websearch_to_tsquery('simple',
  f_unaccent($1))`, migrations 008/327) with a substring+pg_trgm fallback
  (migration 298), seller-reach exclusion/demotion (lib/sellerReach.ts),
  taxonomy-alias category resolution (lib/taxonomyValidation.ts) and
  promoted-slot blending at response time (post-cache).
- No pure-JS seam existed: the relevance logic lives inside SQL. The only
  injectable seam is the `pg.Pool` itself — the same seam
  `searchExtended.test.ts` already uses with scripted pools.
- No local Postgres (`localhost:5432` refused, no `DATABASE_URL`), so per
  the brief the deliverable is a fixture-backed harness; `--live` mode runs
  the identical code path against a real pool for staging.
- Precedent followed: `eval:suite` → `scripts/run-eval-suite.ts` +
  `src/support/evalSuite.ts`. New eval logic lives in `src/search/` so it
  is typechecked by `tsc` (tsconfig only includes `src/**`).

## Files

| File | Change |
| --- | --- |
| `backend/api/src/routes/searchExtended.ts` | additive: `export` on `computeSearchResults` + doc line |
| `backend/api/src/search/evalCorpus.ts` | new — 22-listing fixture corpus + sellers (incl. `limited`/`suspended` reach rows) + category alias rows; derived from migration 171 seed + web `LISTINGS` fixtures |
| `backend/api/src/search/evalFixturePool.ts` | new — Pool-shaped queryable evaluating the documented SQL semantics in JS (folded lexeme match, substring legs, trigram approximation, reach, filters, ORDER BY, LIMIT/OFFSET); throws loudly on unrecognised query shapes |
| `backend/api/src/search/evalJudgements.ts` | new — 16 judged queries: brand/title/description hits, typo→trgm fallback (`levis`, `nikee`), accent fold (`pokemon`), category alias filter, price cap, `includeSold`, sort, zero-result, and two guardrail queries (suspended-seller exclusion, limited-seller demotion-not-exclusion) |
| `backend/api/src/search/evalRunner.ts` | new — precision@k / recall@k / hit-rate / zero-result-accuracy scoring, expectation hard-gates, baseline diff with tolerance |
| `backend/api/scripts/run-search-eval.ts` | new — CLI runner: fixture default, `--live`, `--write-baseline`, `--k`, `--tolerance` |
| `backend/api/eval/search-eval-baseline.fixture.json` | new — stored baseline (per-query + aggregate + tolerance block) |
| `backend/api/package.json` | additive: `"eval:search": "tsx scripts/run-search-eval.ts"` |

## Verification

- `npx tsx scripts/run-search-eval.ts` → exit 0, 16/16 PASS,
  `meanP@10 = 1.000, meanR@10 = 1.000, hitRate = 1.000, zeroAcc = 1.000`;
  baseline diff clean.
- `npx tsc --noEmit` → clean (exit 0).
- Regression path proven end-to-end: un-suspending the fixture seller
  flips `suspended-seller-supreme` to `total 1 > maxTotal 0` →
  `FAIL`, exit 1, regressions enumerated (aggregate + per-query + hard
  failure increase). Corpus restored afterwards.
- Degraded-runner check (all queries return 0 rows) → 45 regressions
  detected, 14 hard failures.

## Honest labelling / concerns

- This is a **corpus eval**, printed as such on every run. Fixture mode
  approximates `ts_rank_cd` and `pg_trgm` in JS; it validates retrieval
  wiring (filters, fallback routing, reach, accent folding, judged
  relevance on the corpus), NOT production ranking quality.
- **Production eval needs staging data**: run
  `tsx scripts/run-search-eval.ts --live` with `DATABASE_URL` pointed at
  staging. In live mode, fixture-id recall judgements are skipped
  (unverifiable); brand/category predicates and total expectations still
  score. Live baselines are kept in `search-eval-baseline.live.json`.
- The fixture pool recognises `computeSearchResults`' query shapes by SQL
  content; if that SQL is materially reshaped, the harness throws
  (fail-loud, not silent mis-score).
- Baseline regeneration is explicit (`--write-baseline`) — do not treat it
  as routine; a regressed baseline defeats the gate.
- Not committed per instructions.
