# Chrome budget — pinned-chrome run (2026-10-06)

Scope: `web/src/**/*.{ts,tsx}` (1597 files) · detector: `web/scripts/_chrome-budget.mjs` · budgets: `web/src/lib/chrome/budget.ts`

## Occupied chrome per surface (px)

| Surface | Breakpoint | At rest | Scrolled |
|---|---|---|---|
| app-shell | base | 124 / 124 | 124 / 124 |
| app-shell | md | 108 / 108 | 72 / 72 |
| app-shell | lg | 108 / 108 | 72 / 72 |
| home | base | 186 / 186 | 124 / 124 |
| home | md | 170 / 170 | 72 / 72 |
| home | lg | 153 / 153 | 72 / 72 |
| profile | base | 170 / 170 | 124 / 124 |
| profile | md | 154 / 154 | 72 / 72 |
| profile | lg | 154 / 154 | 72 / 72 |
| search | base | 179 / 179 | 124 / 124 |
| search | md | 163 / 163 | 72 / 72 |
| search | lg | 159 / 159 | 72 / 72 |
| closet | base | 180 / 180 | 124 / 124 |
| closet | md | 164 / 164 | 72 / 72 |
| closet | lg | 164 / 164 | 72 / 72 |
| pdp | base | 199 / 199 | 199 / 199 |
| pdp | md | 183 / 183 | 147 / 147 |
| pdp | lg | 108 / 108 | 72 / 72 |
| auction-detail | base | 199 / 199 | 199 / 199 |
| auction-detail | md | 183 / 183 | 147 / 147 |
| auction-detail | lg | 108 / 108 | 72 / 72 |
| checkout | base | 133 / 133 | 133 / 133 |
| checkout | md | 185 / 185 | 149 / 149 |
| checkout | lg | 108 / 108 | 72 / 72 |

_occupied / budget — rest counts collapsible + in-flow chrome (first viewport); scrolled counts only what stays pinned._

## chrome-declaration-load — 0 violations · PASS

_CHROME_BUDGET in src/lib/chrome/budget.ts parses as a pure literal_

## chrome-declaration-drift — 0 violations · PASS

_declared chrome no longer matches the component source_

## chrome-over-budget — 0 violations · PASS

_occupied pinned chrome exceeds the declared surface budget_

## sticky-chrome-not-collapsible — 0 violations · PASS

_pinned chrome-tier bar outside CollapsibleChrome_

## scroll-padding-under-chrome — 0 violations · PASS

_html scroll-padding smaller than persistent pinned chrome_

## scroll-padding-bottom-dock-gap — 1 violation · WARN (report-only)

_scroll-padding-bottom vs surface docks (global CSS cannot split per-route)_

| # | Location | Match |
|---|---|---|
| 1 | `web/src/app/globals.css:511` | `scroll-padding-bottom: 68px @ base` — a surface's bottom dock occupies 143px — global padding cannot split per-route; dock surfaces should raise it locally |

## Refinement notes

- `rest` is the first-viewport claim: collapsible bars (feed bar, profile rail, results toolbar, closet toolbar) sit expanded at scrollY=0, and the in-flow department rail still occupies its row. `scrolled` is the persistent claim once committed scroll-down has run — the collapsible set retreats behind the masthead (CollapsibleChrome translate, no reflow) and the rail has scrolled away.
- Measured numbers (non-utility `px` values) are composed from the declared utilities — padding rungs + token line-heights + the hairline — and are guarded by `evidence` fragments so a geometry edit fails the gate until this file is updated deliberately.
- Bottom pieces union by interval: a dock offset 68px above the viewport edge (over the tab bar) occupies 68+height, while the same offset with the tab bar absent (enclosed checkout) counts only the dock height — the gap is unused, not occupied.
- `scroll-padding-bottom-dock-gap` is report-only: the padding is global CSS and cannot split per-route; docks taller than the pad are a known surface-level trade-off.
