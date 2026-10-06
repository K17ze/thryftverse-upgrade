# Wave 24 — Deep-craft convergence (parity-axes dataset → implementation)

**Source:** `research/ui-parity-axes.json` (9 scorable axes w/ regexes + benchmarks) + `research/raw-2026-10/` token harvest (depop/ebay/etsy/grailed/pinterest/stockx/vinted) + `uiux-deep-craft-audit-2026-10-05.md`.
**Status:** shipped — tsc 0 · eslint 0 · clean build 112/112 · verified live at :3010 (1440px screenshots + live scroll/measure probes).

## Parity-axes scorecard after wave 24

| Axis | Before | After |
|---|---|---|
| A1 radius | ✓ (post-W23) | ✓ |
| A2 type roles | ~16 arbitrary | ✓ converged (tracking/leading onto role tokens; 5 true one-offs kept w/ justification) |
| A3 spacing | ~4 arbitrary | ✓ (var(--density-*) consumers confirmed correct) |
| A4 motion | ~10 literal durations | ✓ (2 migrated to 200ms tier; legit thresholds/particle loops kept) |
| A5 elevation | ✓ zero shadow-* | ✓ |
| A6 imagery | **78 arbitrary aspect-[N]** | **0 literals** — 6 role rungs: aspect-product/portrait/landscape/video/hero/story |
| A7 states | ✓ | ✓ + ListEnd coverage |
| A8 a11y | landmarks thin | ✓ skip-link fixed (fixed-position reveal), 23 landmark labels, aria-current verified per-role |
| A9 trust | ✓ (post-W23) | ✓ |

## Landed

- **W24-A landmarks**: skip-link exists + now `fixed` (was `absolute` → revealed off-viewport when scrolled); 23 `aria-label` complementary landmarks; aria-current correctly scoped (links=page, tabs=aria-selected, filters=aria-pressed, facets=native radios).
- **W24-B chrome retreat**: `useScrollDirection` (10px hysteresis, iOS bounce guard, route-reset, rAF-throttled passive listener) + `CollapsibleChrome` (transform-only `translateY(-100%-clearance)`, zero CLS, measured clearance, pinned-latch, `visibility:hidden` after slide for tab-order/a11y). Consumers: HomeControlBar, ProfileTabs, RefinedResults toolbar, ClosetFilterControls. Masthead stays pinned — verified 65px pinned + bar fully hidden at scroll, restored on scroll-up.
- **W24-C token leaks**: new `--scrim-ink` role token (opaque media stage, authored scrim stops, text-on-white-scrim — fixed real inverse-text-on-white-chip bug); ~50 raw-color sites migrated; tracking/leading/spacing converged.
- **W24-D rail affordances**: `ui/Rail.tsx` promoted from home/modules — measured edge fades + chevron buttons (hover-capable only, scroll-end disabled, APG carousel semantics, `scrollBy` smooth→auto under reduced-motion). 19 rails migrated incl. PDP rails, story rail, live rails, galleria. `TrendingTopics` pruned (dead). Notice banners converged to `rounded-lg border-border bg-surface-alt`. media-zoom gaps closed on 4 rail tiles.
- **W24-E sparse surfaces**: `ui/ListEnd.tsx` (hairline + meta + optional forward link) applied across 11 surfaces — my-bids, offers, notifications, orders, wallet history, saved×4, live, connections, profile tabs (public+own). Feeds/explore/moodboards refactored onto it.
- **W24-F aspect grammar**: 78 literals → 0; 6 role-named `@utility` rungs in globals.css; drift collapsed (0.8=4/5, 0.75=3/4, 0.72→product).

## Verification artifacts

`C:/Users/User/web/qa-scratch/w24/` — home-top/scrolled/scrolled-up (retreat verified), moodboards-hover (honest no-overflow = no chevrons), my-bids (ListEnd), skip-link (fixed reveal on Tab).

## Residuals

- `VisualSearchCamera` inline '4 / 3' → aspect-landscape candidate (inline style, not class — skipped as pure-renaming scope).
- `DepartmentNav:159` `duration-150` off the 120/160/200/280/300 vocabulary — normalize to 200.
- Live-data mode: still the strategic unlock (fixture sameness).

## Post-wave verification (contract harness)

- Fixed residual `DepartmentNav` `duration-150` → `duration-fast` (on vocabulary).
- `ui-contract.mjs`: **22/22 pass** on fresh build at :3010. Two contract-vs-design drifts corrected:
  - `rail-first-card-at-gutter`: left edge must be opaque at `scrollLeft=0`; right-edge fade is the legitimate overflow affordance (encodes W24-D Rail grammar).
  - `explore-themes-tiles-mobile`: mobile themes are text rows (W23-C continuous-feed design) — contract now asserts 6 destinations all matching `/category|/search` grammar with `explore the theme` aria-labels. Scope: `ul[aria-label="Explore themes"] a` (added label to `ThemeRows` ul — section's own aria-label was shadowing the selector and the header "See all" link counted as a 7th destination).
- Mixed-build trap recurred: a stale `npm start` on :3010 served old HTML/CSS hashes against the rebuilt `.next` — kill the listener PID before `rm -rf .next` + rebuild, always.
- Gates: `tsc --noEmit` 0 errors · `eslint` clean · `next build` 112/112.
