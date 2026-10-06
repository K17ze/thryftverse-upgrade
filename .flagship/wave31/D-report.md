# 31-D — Chrome budget + navigation semantics

HEAD f0df0b10 → working tree. Verified: `npx tsc --noEmit` clean,
`node scripts/_chrome-budget.mjs` 5/5 enforced PASS,
`node scripts/anti-patterns.mjs` 13/13 enforced clean (unchanged).

## 1 · Second sticky row — collapse on scroll-down

The mechanism already existed and is reused, not rebuilt —
`useScrollDirection` (10px committed-direction hysteresis, rubber-band
swallow, route-reset) feeding `CollapsibleChrome` (transform-only — the
row keeps its sticky slot, nothing reflows; delayed `visibility` removes
hidden chrome from the tab order; focus-within pins it for keyboard
users; reduced motion collapses to instant via the global squash). The
masthead stays pinned on every surface; hairlines stay hairlines — no
blur, no shadow added anywhere.

Coverage verified by the new `sticky-chrome-not-collapsible` detector
(pinned `z-elevated` bar + hairline outside CollapsibleChrome → FAIL): 0
sites. The four second rows in the app all ride it:

| Second row | File | Pin |
|---|---|---|
| Home feed control bar | `components/home/HomeControlBar.tsx` | `sticky top-14 md:top-18` |
| Profile section rail | `components/profile/ProfileTabs.tsx` | `sticky top-14 md:top-18` |
| Results toolbar | `components/search/RefinedResults.tsx` | `sticky top-14 md:top-18` |
| Closet filter toolbar | `components/closet/ClosetFilterControls.tsx` | `sticky top-14/26 md:top-18/30` |

The department rail row under the masthead (`Header.tsx` L70-75) is
stronger than collapsible — it renders `relative`, in flow, and scrolls
away entirely; only the 56/72px masthead is pinned. MobileTabBar
correctly persists (primary nav, Linear/eBay grammar).

## 2 · Occupied pinned chrome (px) — rest vs scrolled

Measured by `_chrome-budget.mjs` against `src/lib/chrome/budget.ts`.
*rest* = first-viewport claim (pinned + in-flow rail); *scrolled* =
what stays pinned after committed scroll-down. "Before" is the row the
brief measured (~120px occupied on home with a permanently pinned feed
bar); the collapse grammar moves every collapsible bar out of the
scrolled column.

| Surface | bp | rest (before/after scroll reveals) | scrolled (persistent) |
|---|---|---|---|
| app-shell | base | 124 | 124 |
| | md / lg | 108 | 72 |
| home `/` | base | 186 | **124** (feed bar −62) |
| | md | 170 | **72** (−62, rail −36) |
| | lg | 153 | **72** (−45, rail −36) |
| profile `/u/*` | base | 170 | **124** (rail −46) |
| | md / lg | 154 | **72** (−46/−36) |
| search/browse/category | base | 179 | **124** (toolbar −55) |
| | md | 163 | **72** (−55/−36) |
| | lg | 159 | **72** (−51/−36) |
| closet | base | 180 | **124** (toolbar −56) |
| | md / lg | 164 | **72** (−56/−36) |
| pdp `/item/*` | base | 199 | 199 (buy dock persists) |
| | md | 183 | 147 |
| | lg | 108 | 72 |
| auction detail | base | 199 | 199 (bid dock persists) |
| | md | 183 | 147 |
| | lg | 108 | 72 |
| checkout (enclosed) | base | 133 | 133 |
| | md | 185 | 149 |
| | lg | 108 | 72 |

Home at rest is now 186px total chrome (top 118 + tab bar 68) but the
Pinterest-class reading position — scrolled — is 124px, and the top
alone is 56px of masthead vs the ~120px the brief measured.

`globals.css`: `scroll-padding-top` at ≥1024px raised 64 → **108px** —
64 under-covered the 72px `md:h-18` masthead, so a focused target could
land under pinned chrome (WCAG 2.4.11). 108 mirrors the md band (72
masthead + ~36 in-flow rail still covering the first viewport). Comment
corrected (`h-16` → `h-18`; collapsible rows documented as never
extending the pad).

## 3 · aria-current sweep

Audited every `<nav>` landmark, tablist, pager, breadcrumb and
pathname-active link across `web/src` (42 nav landmarks; ~20 existing
`aria-current` sites). Correct already — no changes:
`DepartmentNav`/`HeaderDepartmentRail`/`MobileTabBar` (page), `ui/Tabs`
link mode (page) + state mode (`aria-selected`, correct per APG),
`HomeControlBar` feed-mode tablist (`aria-selected`), `ResultsPagination`
(page), `SettingsRail` (page + location), `SellerHubChrome`,
`SellerSectionNav` (via link-mode Tabs), `ConversationRow`,
`BrowseCategoryRail`, the steppers (`step`: SellProgress,
VerificationProgress, IssueStepper, CatalogImportFlow), `AuthLanding`.
Filter rails correctly use `aria-pressed`/`aria-selected`, not
aria-current.

**Added (2 components, 4 sites):**
- `components/pdp/PdpBreadcrumb.tsx` — `aria-current="location"` on the
  deepest crumb (link or text variant; category link when no sub crumb).
  `location`, not `page`: the crumb resolves to the category scope, not
  the PDP itself.
- `components/layout/AccountMenu.tsx` — `aria-current="page"` on the
  destination matching the current section (`pathname === href ||
  startsWith(href + '/')` — same grammar as the header navs).

**Out of scope (needs owning agent — flagged, not edited):**
- `components/coown/*` — eight sibling-section navs
  (`<nav aria-label="Co-Own">` in MarketTapeView, LeaderboardView,
  PriceAlertsView, PortfolioView, DistributionsView, CoOwnOrdersView,
  HubHeader, CoOwnGuideView) have **no current marker at all** — no
  `aria-current` and no visual active state. Both a semantics gap and a
  design gap.
- `components/checkout/CheckoutAside.tsx` — the commit bar keeps
  `bottom-[calc(68px+…)]` at base even though the enclosed flow drops
  the tab bar it was clearing: a ~68px dead gap under the dock.
- `scroll-padding-bottom` 68px < 143px occupied on pdp/auction at base —
  reported by the detector as WARN (`scroll-padding-bottom-dock-gap`);
  the pad is global CSS and cannot split per-route — needs a
  per-route/layout-level raise if pursued.

## 4 · Detector — `web/scripts/_chrome-budget.mjs`

Standalone (run: `node scripts/_chrome-budget.mjs [--report <path>]`;
anti-patterns.mjs untouched — orchestrator wires it). Reads
`CHROME_BUDGET` from `src/lib/chrome/budget.ts` (pure literal,
brace-extracted and evaluated — no TS toolchain needed). Checks:

- `chrome-declaration-load` — the budget parses.
- `chrome-declaration-drift` — every piece's pin/evidence utilities
  verified verbatim in its component file; `h-17`, `md:h-18`,
  `lg:hidden`, `bottom-[calc(68px…` etc. resolve to px; `collapses`
  pieces must render CollapsibleChrome. A geometry edit that skips the
  declaration fails here.
- `chrome-over-budget` — occupied rest/scrolled px vs the per-surface
  per-breakpoint ceiling (bottom docks union by interval, so a dock
  stacked over the tab bar counts once).
- `sticky-chrome-not-collapsible` — the collapse grammar itself.
- `scroll-padding-under-chrome` — globals.css pad vs persistent chrome.
- `scroll-padding-bottom-dock-gap` — report-only (see above).

Run output:

```
PASS chrome-declaration-load 0
PASS chrome-declaration-drift 0
PASS chrome-over-budget 0
PASS sticky-chrome-not-collapsible 0
PASS scroll-padding-under-chrome 0
WARN scroll-padding-bottom-dock-gap 1 (report-only)
5/5 enforced detectors clean — 0 violations
```

Machine report: `.flagship/wave31/chrome-budget.md`.

## Files changed

- `web/src/lib/chrome/budget.ts` — NEW: `CHROME_BUDGET` declaration
  (8 surfaces, 9 pieces).
- `web/scripts/_chrome-budget.mjs` — NEW: detector above.
- `web/src/components/pdp/PdpBreadcrumb.tsx` — `aria-current="location"`.
- `web/src/components/layout/AccountMenu.tsx` — `aria-current="page"`.
- `web/src/app/globals.css` — scroll-padding region only: lg top pad
  64→108 + comment correction.
