# Wave 24 — Deep-craft refinement plan

## Scope decision
Foundation craft (focus/press/motion/density/icons/radius/pills/sections) is done. This wave takes the residual landmark-and-chrome layer — a11y landmarks, chrome retreat, token leaks, scroll affordances — the difference between "clean" and "authored".

## Dispatches (disjoint ownership)

| Agent | Files | Work |
|---|---|---|
| W24-A a11y landmarks | `components/layout/AppShell.tsx`, layout dir only | Skip-to-content link → `#main-content` (already prepared); audit + add `aria-current` on every nav/rail/tab in layout; verify focus order header→main |
| W24-B chrome retreat | `components/layout/` + `components/home/HomeControlBar` (and equivalents) | Scroll-direction chrome collapse: second sticky row slides away on scroll-down ≥ threshold, returns on scroll-up or at top. transform-only, no layout shift, reduced-motion instant, preserve sticky position bookkeeping |
| W24-C token leaks | all src/ | 27 raw `rgba(`/`black/`/`white/` literals → tokens (scrim utilities already exist for media contexts); verify each site isn't a deliberate scrim |
| W24-D rail affordances + residuals | `components/feed`, `components/explore`, shared rail components | Desktop edge-fade + chevron buttons on horizontal rails (hover-capable only, keyboard focusable); prune TrendingTopics dead code; notice-banner grammar convergence (SellerNote/AuctionEndedState vs ProfileInfoBanners) |
| W24-E sparse surfaces | `app/auctions/my-bids`, sparse board surfaces | First-viewport audit: end-of-list quiet markers, dead-whitespace fixes on boards with few rows; no fabricated content |

## Orchestrator (me)
- Chrome measurement before/after (target: ≤70px effective pinned chrome on feed surfaces)
- Verify skip-link keyboard path end-to-end in browser

## Verify
tsc · eslint · clean build 112/112 · 1440px + 390px screenshots of home/search/my-bids/notifications · keyboard Tab path check · console errors zero

## Explicitly NOT in this wave
- Live-data mode (backend env task)
- Focus-ring pixel upgrade (2px already WCAG-compliant)
- Masonry virtualization (fixture mode doesn't justify it)
