# wave32 · Task G — O8 search-eval corpus expansion + CI gate

Scope: finding O8 — the search-eval corpus was 22 listings / 16 judged
queries (too narrow to certify marketplace relevance) and `eval:search`
was not wired into CI. Task: expand the corpus honestly, wire the eval
into backend CI, and record what still cannot be certified.

## Harness (as found)

- `npm run eval:search` → `tsx scripts/run-search-eval.ts`
  (`backend/api/scripts/run-search-eval.ts`). Runs `JUDGED_QUERIES`
  through the real `computeSearchResults`
  (`src/routes/searchExtended.ts:86`) — the same function the
  `/search/listings` route calls on cache miss.
- Fixture mode (default) needs **no DB**: `createSearchEvalFixturePool`
  (`src/search/evalFixturePool.ts`) re-implements the documented SQL
  semantics in JS over `src/search/evalCorpus.ts` rows — FTS lexeme
  match, `POSITION()` substring on brand/category/size/condition, JS
  trigram approximation of `pg_trgm`, reach exclusion/demotion, all
  structured filters, sort legs. `--live` needs `DATABASE_URL`.
- Judgement format (`src/search/evalJudgements.ts`): `relevantIds`
  drives recall@k (fixture mode only); `brandIn`/`categoryIn` are
  precision predicates; `expect` = hard launch-gate checks
  (`minTotal`/`maxTotal`/`fallback`/`noFallback`).
- **Exit contract: blocking-capable.** Exit 1 on hard expectation
  failure, regression beyond tolerance vs the checked-in baseline, or
  runner error (`run-search-eval.ts:168-170`). Tolerances: aggregate
  metric drop 0.05, per-query 0.34 (`evalRunner.ts:76`).

## Corpus before → after

| | Before | After |
|---|---|---|
| Listings (`EVAL_LISTINGS`) | 22 | **35** (+13) |
| Sellers (`EVAL_USERS`) | 6 | **8** (+`evu_lucy`, `evu_ella` — the u4/u6 web-fixture sellers) |
| Judged queries | 16 | **58** (+42) |
| Zero-expectation queries | 2 | **10** |
| Baseline aggregate | p@10 1.000 / r@10 1.000 | p@10 **0.979** / r@10 1.000 (honest) |

Provenance preserved: every added listing is modelled on a real web
fixture listing (`web/src/lib/data/fixtures.ts` LISTINGS l2–l28) —
same title/description/brand/price/condition, seller attribution kept
via the new `evu_*` ids. Two of them fill structural gaps the old
corpus couldn't test: a second `bags`-category row (Ferragamo tote) and
a second sold row (Isabel Marant boots).

## Coverage map (58 judged queries)

| Class | Queries | Examples |
|---|---|---|
| Brand — plain/substring | 6 pre-existing + `brand-new-balance`, `brand-max-mara`, `brand-acne-studios`, `brand-celine`, `brand-essentials` | multi-word brands, common-word brand, brand-column-only hits |
| Brand — folded/accented | `brand-hermes-fold` (+ existing `accent-fold-pokemon`, `brand-levis-synonymish`, `brand-hm`) | `hermes scarf` → Hermès |
| Category/item terms | `term-sneakers`, `term-jeans`, `term-hoodie`, `term-coat`, `term-watch`, `term-bag`, `term-tote`, `term-women`, `term-band-tee` (+ `desc-term-trainers`) | incl. unbranded listing reachability |
| Attribute phrases | `attr-navy`, `attr-silk-dress`, `attr-midi-dress`, `attr-vintage`, `attr-cashmere`, `attr-leather-jacket`, `attr-denim-jacket` | colour, material, style, AND-semantics |
| Typo/fuzzy | `typo-addidas`, `fused-northface` (+ `typo-nikee`) | transposed letters, fused brand spelling — all assert `fallback: true` |
| Structured filters | `filter-jacket-category-men`, `filter-trainers-brands`, `filter-sneakers-size-uk8`, `filter-sunglasses-condition-nwt`, `filter-jacket-price-band`, `filter-jacket-sustainable`, `category-alias-hobbies` (+ `category-filter-dress`, `price-cap-nike`) | every filter dimension incl. brands[]/sizes[] arrays, price band, sustainability gate, taxonomy alias |
| Sort legs | `sort-price-desc-dress` (+ `sort-price-asc-jacket`) | price asc/desc |
| Sold scope | `sold-boots-excluded`, `include-sold-boots` (+ `include-sold-nike`) | zero-page-on-sold and toggle reach |
| Guardrails | `suspended-seller-supreme`, `limited-seller-palace`, `term-hoodie`, `guard-men-substring-overmatch` | suspended exclusion still asserted |
| Hard negatives | `zero-balenciaga`, `zero-rolex`, `zero-prada-bag`, `zero-streetwear`, `filter-trainers-category-men-zero`, `filter-dress-condition-nwt-zero`, `filter-nike-price-floor-zero` (+ `zero-gibberish`) | unstocked brands, partial-match temptation, filter-to-zero |

## Findings the wider corpus surfaced (documented, not hidden)

Two real substring-overmatch behaviours now carry honest sub-1.0
precision in the baseline rather than being designed around:

- **`q="men"` → p@10 = 0.50** (`guard-men-substring-overmatch`): the
  `POSITION('men' IN lower(l.category))` clause also matches category
  `'women'` — 16 rows surface, half are judged non-relevant. The
  structured `category=men` *filter* uses exact equality and does NOT
  overmatch (`filter-jacket-category-men` proves it) — the leak is
  specific to the text-match `POSITION` leg.
- **`q="tote"` → p@10 = 0.50** (`term-tote`): `'tote'` is a substring
  of brand `'Toteme'`, so the Toteme jumper surfaces next to the
  Ferragamo tote.

Both are production-SQL behaviours, not fixture artifacts — the fixture
mirrors the emitted `POSITION(...)` clauses verbatim. They are logged
as known limitations in the judgements' `note` fields; whether to fix
(word-boundary matching) is a product decision, not this task's call.

## Verification

- `npx tsc --noEmit` — clean (backend/api).
- `npx tsx scripts/run-search-eval.ts` — **PASS**, 58 queries, 0 hard
  failures, mean p@10 0.979, r@10 1.000, hit rate 1.000,
  zero-result accuracy 1.000. Fixture mode — no DB touched.
- `eval/search-eval-baseline.fixture.json` regenerated via
  `--write-baseline` so the diff tracks all 58 query ids (the old
  baseline only covered 16 — new queries would have had no per-query
  regression protection).
- Re-run after regeneration: PASS, "no regressions beyond tolerance."

## CI wiring decision — BLOCKING

Added a `Search eval corpus gate` step to the `api` job in
`.github/workflows/backend-ci.yml` (after Unit tests, before the
migration steps — it needs no services). Blocking is correct because:

1. The script's exit contract is already a gate: exit 1 on hard
   expectation failure, baseline regression beyond tolerance, or runner
   error. No thresholding follow-up needed.
2. It is deterministic and infra-free in fixture mode — safe to block
   CI on (no DB/Redis/Meilisearch dependencies, ~seconds runtime).
3. The blocking scope is honest: it certifies retrieval wiring, filter
   plumbing, fallback routing and the judged set on our own corpus —
   not production ranking quality.

## What this still cannot certify

- **Corpus is synthetic, not sampled production queries.** Judgements
  are hand-authored against our own fixture rows; real query
  distribution (misspelling rates, brand mix, long-tail terms) is
  unknown. A production relevance number still requires
  `eval:search --live` against staging data.
- **Postgres semantics are approximated.** `ts_rank_cd`/`pg_trgm` are
  JS approximations (documented in `evalFixturePool.ts`); ranking order
  under real Postgres may differ. Fixture scores certify plumbing, not
  rank fidelity.
- **The two overmatches are recorded, not fixed.** `men`→`women` and
  `tote`→`Toteme` are scored honestly below 1.0; closing them needs a
  deliberate word-boundary decision in the POSITION clauses.
- **Synonymy is unmeasured.** `trainers` does not reach the
  New Balance 550 (no 'trainers' lexeme) — lexical search has no
  sneaker↔trainer synonymy; the corpus records this as expected
  behaviour rather than a defect, but semantic recall is untested.
- **Unexercised paths:** `websearch_to_tsquery` operators (quoted
  phrases/OR/negation), `categories[]`/`conditions[]` multi-select
  (not expressible in `JudgedQuery`), pagination beyond k=10,
  `most_liked`/`ending_soon` joins (no interactions/auctions in
  fixture), and `loadListingMedia` (fixture ships no `listing_images`
  rows — image fallback path only).
- **Live mode has no baseline.** `eval/search-eval-baseline.live.json`
  doesn't exist; first `--live` run would need `--write-baseline` on
  staging, and id-based judgements are skipped live by design.

## Files touched

- `backend/api/src/search/evalCorpus.ts` — +2 users, +13 listings
  (wave-32 block, provenance comment).
- `backend/api/src/search/evalJudgements.ts` — +42 judged queries;
  `sort-price-asc-jacket` updated for the two new jackets.
- `backend/api/eval/search-eval-baseline.fixture.json` — regenerated
  (16→58 query ids, honest aggregate).
- `.github/workflows/backend-ci.yml` — blocking `Search eval corpus
  gate` step in the `api` job.
