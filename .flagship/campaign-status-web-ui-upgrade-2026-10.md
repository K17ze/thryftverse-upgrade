# Campaign status — web commerce UI upgrade (wave 8)

Date: 2026-10-02 · Surface: `web/` (Next.js) · Authority: repo `Design.md` (mobile) + `web/DESIGN-SYSTEM.md`

## Objective

Raise the shared components and dominant marketplace surfaces to reference quality
(eBay, Depop, Vinted, Vestiaire, Grailed, Etsy, StockX) — visible quality increase,
not isolated rule fixes. Anti-AI policy: composition/hierarchy/restraint over decoration.

## Research artifacts

- `.flagship/research-component-teardown-2026-10.md` — competitor anatomy (eBay item tile,
  Vestiaire card, Depop/Vinted/Grailed grids, Baymard facet + sticky-buy-box evidence,
  badge-fatigue studies).
- `.flagship/primitive-inventory-2026-10.md` — shared primitive census (45 color
  namespaces, 6 radius tokens, ~1,467 radius usages, 10 card implementations,
  ~30 hand-rolled pill/button clones, 12+ bespoke on-media pills).

Direct observation (Playwright): Depop desktop+mobile, Vestiaire, Vinted, Grailed
(partial, login wall). Etsy/eBay PDP blocked headless — inference marked as such.

## Approved design (user-approved)

- Product tile: brand line → title → size·condition → price + struck "Was" +
  quiet "% off" text. No −NN% image badges, no seller rows, no photo-count icons.
  Always-visible bare heart, 44px target. Second-image hover swap where media exists.
- Grids: browse/search/category uniform 3:4; home "For you" keeps masonry.
  Depop-style dense desktop columns (2/3/4/5/6; up to 7 in refined results).
- Rails: first card at page gutter, snap scroll, desktop-only hover/focus arrows
  (opacity + pointer-events gating — Tailwind v4 `hidden` loses to `inline-flex`),
  invisible+inert when disabled, absent on touch.
- Header: seven sections kept; static "Search for anything"; wider search;
  desktop `+` create removed (Sell CTA covers it); Sell as md Button.
- Search/browse: no "Refine" eyebrow; sentence-case facet labels; Size above Brand;
  `h1` = "query" + muted inline count. Sidebar filtering kept (Baymard 2024).
- PDP: struck original price + "% off" text (no filled chip); outline Follow;
  sticky desktop buy box; fixed mobile dock. Sell-flow PDP preview matches.
- Profile/closet: one toolbar row (search + sort + filters); "Price drops" inside
  brand rail; trust as inline meta. ClosetTile percent badge → struck was-price.
- Theme: System / Light / Dark in Settings; pre-paint resolver; follows
  `prefers-color-scheme` in System mode; `thryftverse:theme-mode` event;
  light/dark `theme-color` meta. Neutral media backing in dark mode.
- Buttons: rounded-rect kept (Depop/Vestiaire/Grailed evidence); pills reserved
  for chips/search/filters/selection.

## Shipped

- New primitives: `web/src/components/ui/MediaBadge.tsx`, `SectionHeader.tsx`.
- Contract: `web/scripts/ui-contract.mjs` (12 DOM checks vs spec).
- ~70 files touched across cards, grids, rails, header, search, PDP, closet,
  profile, settings, auctions, live, outfits, moodboards, bundle, sell, poster.

## Verification (final tree, `next start` on :3010, BUILD_DIST_DIR=.next-verify)

- `npx tsc --noEmit` — 0 errors
- `npx eslint --quiet` — 0 errors (5 pre-existing unused-var warnings in
  `MoodboardViewArea.tsx`, untouched)
- `next build` — clean, 112 routes
- Route smoke — 88/88 → 200, 0 bad, 0 console/page errors
- `scripts/journey.mjs` — 6/6 PASS
- `scripts/ui-contract.mjs` — 12/12 PASS
- DOM: closet `−NN%` badges = 0, struck was-prices = 5 (profile)
- Captures reviewed: 72 dark + 12 light shots (`web/qa-shots/`), desktop 1440 +
  mobile 390 — browse grid, home rails, PDP, profile, search, settings verified
  in both themes.

## Incidents resolved this gate

- Stale `next start` (PID 19852, build ONfxksf3…) held :3010 serving HTML whose
  chunks 404/400 → dead hydration → false journey/contract failures. Killed;
  fresh server on build DjWuV4ZX… → all green. Lesson: verify `BUILD_ID` parity
  before blaming the build.
- `route-smoke.mjs` reads `BASE_URL` (default :3000); `ui-contract.mjs` reads
  `BASE` (default :3011 — the old dev port). Both must be set explicitly.

## Findings fixed in final pass

- `ClosetTile` still rendered `MediaBadge −NN%` → removed; discount now reads as
  struck was-price in the meta line.
- `SellPreview` price row rendered old green `−NN%` pill → `N% off` text to match PDP.
- Unused `Icon` imports left by the sweep (`auctions/my-bids`, `profile/page`) → removed.

## Continuation pass (same day)

- `SellPreviewCard` rendered the **old tile anatomy** (multi-photo icon, seller
  avatar row, text-label brand) while claiming "this is the tile buyers see" —
  an honest-representation violation introduced by the tile change. Rewrote it
  to project the draft through `draftToPreviewListing` +
  `mapListingToDiscoverySummary` and render the **real `TileMetadata`**, so the
  mock is structurally incapable of drifting. Static heart glyph marks the
  save affordance (aria-hidden); empty drafts no longer show a fake `£0`.
  PDP mock brand line aligned to `PdpPriceBlock` grammar.
- `ui-contract.mjs` extended with the coverage gap it exposed:
  `closet-discount-grammar` (profile tiles), `rail-arrows-touch-hidden` (390px),
  `no-percent-badge-anywhere` across `/browse`, `/saved`, `/search` — 5/5 pass.
- Full gate re-run on final source: build clean (112 routes), 88/88 smoke,
  6/6 journeys, 17/17 contract checks total.

## Backlog (carried, not silently dropped)

- LQIP wiring — needs backend support.
- Shared Switch geometry nit.
- Composer fixture write-through; poster/look composer epics.
- Contract coverage gap: `ui-contract.mjs` checks `/browse` `article` tiles only —
  non-ProductTile grids (ClosetTile, auction cards) need their own checks.

## Git state

Large uncommitted working set (80 entries) incl. earlier waves. No commit, push,
or PR — lifecycle decision pending user.
