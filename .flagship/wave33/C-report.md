# W33 — Categorical word-boundary legs: kill the `men→women` / `tote→Toteme` overmatches

## Findings (proved by the eval before the fix)

`computeSearchResults` (`backend/api/src/routes/searchExtended.ts`) matched the
short controlled-vocabulary columns — `brand`, `category`, `size`, `condition` —
with raw folded substring legs:

```sql
POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(COALESCE(l.brand, '')))) > 0
```

Any query that occurred *inside* a stored token counted as a match:

- `q="men"` → category `'women'` (`men` ⊂ `wo**men**`) — 7 women-category rows
  surfaced next to the 9 men rows: total=16, p@10=0.50.
- `q="tote"` → brand `'Toteme'` — the Totême jumper surfaced next to the
  Ferragamo tote: total=2, p@10=0.50.

## Fix

New helper `categoricalWordMatch(columnSql, queryParam)` emits a word-boundary
regex leg per categorical column:

```sql
f_unaccent(lower(COALESCE(<col>, ''))) ~*
  ('\m' || regexp_replace(f_unaccent(lower($n)),
          '([.\\^$*+?()\[\]{}|])', '\\\1', 'g')
   || '(e?s)?\M')
```

The folded query must occur inside the folded field delimited by Postgres
word boundaries (`\m`…`\M`, word chars = `[a-z0-9_]`) on **both** ends, with an
optional trailing `s`/`es` plural so honest coverage survives:

- `men` ✗ `women` (the `m` is mid-word), `tote` ✗ `Toteme` (match doesn't end
  on a boundary)
- `bag` ✓ `bags`, `watch` ✓ `watches` (plural tolerance — without it the
  `term-bag` judgement would regress, since `evl_ferragamo_tote` reaches
  `bags` only through this leg)
- `max mara` ✓ `Max Mara`, `north face` ✓ `The North Face`, `h&m` ✓ `H&M`

### Multi-word semantics

`$1` arrives as the **raw query string** (not tokenized) — the same parameter
`websearch_to_tsquery` sees. The leg therefore keeps the old "whole folded
phrase occurs in the field" semantics and simply adds boundary anchors on top:
it is a strict tightening of the substring legs, so no previously legitimate
hit is lost. An ANY-token alternative was rejected — e.g. `h&m` tokenizing to
`h`,`m` would boundary-match `size='M'` and blow up precision.

### Escape safety

The query text is regexp-escaped inline (`regexp_replace(..., '([.\\^$*+?()\[\]{}|])', '\\\1', 'g')`)
**before** the `\m`/`\M` anchors are concatenated, so metacharacters can only
match literally — a `q` of `.*` produces the pattern `\m\.\*(e?s)?\M`, which
matches only a literal `.*`. `$n` remains a bound parameter throughout; nothing
is interpolated into SQL. Unit tests assert both the emitted shape and
`q='.*' → 0 results`.

### Legs changed (all consistent — grep-verified no categorical `POSITION` remains)

| Location | Legs |
|---|---|
| `computeSearchResults` primary SELECT | brand/category/size/condition → boundary (FTS leg unchanged) |
| `computeSearchResults` primary COUNT | same |
| `computeSearchResults` fallback SELECT | brand/category/size/condition → boundary; **title/description keep `POSITION` substring**; `trgmClause` untouched |
| `computeSearchResults` fallback COUNT | same |
| `histogramWhere` primary leg (price-histogram facet, `$i` params) | same — the facet mirrors the parent match contract |
| `histogramWhere` fallback leg | same |

Title and description deliberately keep `POSITION` — long-text fields
legitimately match infix (`uptse` ⊂ `Nuptse` still surfaces the puffer on the
fallback leg). The pg_trgm fuzzy legs are unchanged — typo tolerance
(`levis`→`Levi's`, `nikee`→`Nike`, `totem`→`Toteme`) still works.

## Fixture mirror

`src/search/evalFixturePool.ts` gained `categoricalWordMatch(field, q)` — a
scan over `indexOf` occurrences checking word-char (`[a-z0-9_]`) boundaries
and the trailing `s`/`es` allowance. `ftsMatch` uses it for the four
categorical columns; `fallbackMatch` keeps `includes()` on title/description
and uses it for the rest. Header doc updated to describe the new legs.

## Judgement updates (`src/search/evalJudgements.ts`)

- `term-tote`: note rewritten (was "KNOWN OVERMATCH … honest p@k < 1");
  `expect` tightened to `maxTotal: 1` — the Totême jumper must not surface.
- `guard-men-substring-overmatch`: note rewritten; `expect` tightened to
  `maxTotal: 9` — exactly the nine men-category rows.
- Wave-32 growth comment updated to record that the two findings were fixed
  in W33 and the judgements now assert the honest sets.

## Eval: before → after (fixture corpus-eval, k=10)

| Query | total before → after | p@10 before → after |
|---|---|---|
| `guard-men-substring-overmatch` (q=men) | 16 → 9 | 0.50 → 1.00 |
| `term-tote` (q=tote) | 2 → 1 | 0.50 → 1.00 |
| `term-bag` (q=bag) | 2 → 2 | 1.00 → 1.00 (plural preserved) |
| mean precision@10 (58 queries) | — | **0.979 → 1.000** |

0 hard failures, recall@10 / hit rate / zero-result accuracy all 1.000.
Baseline regenerated with `--write-baseline` after verifying the new numbers —
`eval/search-eval-baseline.fixture.json` no longer encodes the bug.

## Tests

- New `src/search/evalFixturePool.test.ts` (7 tests): men/tote overmatch
  guards, plural tolerance, multi-word phrases, `h&m`, `.*` escape safety,
  title-substring retention — all through real `computeSearchResults` SQL.
- New test in `src/routes/searchExtended.test.ts`: asserts every organic
  query (primary select + count, fallback) uses `~* ('\m' || regexp_replace…`
  on the four categorical columns, contains the escape + `'(e?s)?\M'`, and
  that no categorical `POSITION` leg remains; title/description keep it.
- `priceHistogram.test.ts` unchanged and passing (its fallback-leg detector
  keys on the retained title `POSITION`).

## Verification

- `npx tsc --noEmit` — clean.
- `npm run eval:search` — PASS (58/58, baseline regenerated).
- `node --import tsx --test` on the three touched test files — 24/24 pass;
  full `npm test` suite run in background — see summary below.
