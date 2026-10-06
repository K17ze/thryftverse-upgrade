# Parity matrix rubric — webapp UI/UX vs eBay / Depop / Pinterest

Scratch scaffolding for `docs/research/uiux-parity-2026-10/95-parity-matrix.md`.
Not a deliverable in itself; the deliverable is the matrix built from it.

## Scoring scale (reuses the repo's own convention, `web/DESIGN-SYSTEM.md` §Acceptance scorecard)

| Score | Meaning | Test |
|---|---|---|
| 0 | Absent | The capability does not exist anywhere in the stack. |
| 1 | Ad-hoc | Exists on some surfaces, per-surface invention, no shared contract. |
| 2 | Defined | A documented contract exists and is mostly followed; gaps are known. |
| 3 | Managed | Contract enforced by tooling/CI; measurable; regressions caught. |
| 4 | Flagship | Meets or beats the best competitor on this axis, with field evidence. |

Rule: a score of 3+ requires *evidence*, not intent. Documentation alone caps at 2.
Rule: the competitor column must cite the same evidence file used for our column.

## Axes

| # | Axis | Why it is in the matrix | Primary evidence files |
|---|---|---|---|
| A | Discovery & information architecture | Home/explore/category/rail composition — the first-impression axis | 02, 03, 04, 06, 15 |
| B | Visual craft & anti-AI compliance | Composition, restraint, type, colour, imagery — the "is this AI-made" axis | 02, 03, 04, 09, 15 |
| C | Product detail & buy box | Highest-intent surface in any marketplace | 02, 03, 05, 06 |
| D | Search & faceted filtering | Conversion engine; hardest data-modelling problem | 02, 05, 06, 12, 16 |
| E | Personalization, ranking & recommendations | Feed quality, cold start, retention | 04, 12, 16 |
| F | Social, creator & editorial surfaces | Differentiator vs eBay; parity target is Pinterest/Depop | 03, 04, 15 |
| G | Live selling & auctions | Differentiator vs Depop/Pinterest; parity target is Whatnot/eBay | 05, 16 |
| H | Bag → checkout → orders | Money path; Baymard-grade evidence exists | 02, 05, 06 |
| I | Trust, safety & authenticity | Resale-specific conversion blocker | 05, 06, 07 |
| J | Seller experience & tooling | Supply side; eBay/Etsy are the bar | 02, 05, 16 |
| K | Media & imagery architecture | Feeds live or die on this | 01, 08, 11, 15 |
| L | Performance (field) & perceived speed | CWV are a ranking and conversion input | 08, 10, 16 |
| M | Accessibility & legal compliance | EAA enforceable since 28 Jun 2025 | 07, 15 |
| N | Design system & token architecture | Drift control at 112 routes | 01, 13, 15 |
| O | Design-engineering practice & quality gates | Whether quality survives the next 100 commits | 13, 14, 15 |
| P | Platform & data architecture | Rendering, caching, state, contracts | 10, 16 |
| Q | Measurement: RUM, analytics, experimentation | You cannot manage what you do not measure | 14, 16 |
| R | Localization & internationalization | EU deployment is already planned | 15, 16 |

## Output contract for the final matrix

Each row must carry: our score · best competitor score · the specific gap ·
the capability that closes it · the evidence file · confidence.
No row may be scored without a cited evidence file. Unscoreable rows are
reported as "unscored — evidence insufficient", never guessed.
