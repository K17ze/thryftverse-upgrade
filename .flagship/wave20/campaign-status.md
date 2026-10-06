# Wave 20 — Desktop-Native Composition (de-"stretched mobile")

Date: 2026-10-02. Branch: `feat/product-detail-contract-media-device-closure`. HEAD at start: `6559c949`.

## Diagnosis (screenshot-audited, not guessed)

24 screenshots at 1440px confirmed the complaint: every department rendered a
**centered single column wearing mobile interaction grammar** — underline tab
rows, pill-chip strips, stacked heading+rail sequences, dead margins. PDP and
inbox already had correct desktop grammar (protected, untouched).

## What landed — 6 parallel surface agents

| Agent | Surface | Composition change |
|---|---|---|
| A | `/explore` | **Two-pane at lg+**: 236–248px sticky `ExploreRail` (Departments w/ real covers+counts, Trending queries, Themes w/ real covers) + masonry canvas. Authored bands (CuratedEdits/Looks/Closets) folded into feed at units 10/20/30. **Grey-gradient theme slabs eliminated** — tiles omit unless a real cover resolves. Mobile stack byte-identical (`useMediaQuery` split). |
| B | `/` home | **"Discover/Shop all →" eyebrow killed**; single composed control bar — one DOM tablist reskinned as segmented control at lg+ (APg tab semantics + roving preserved single-sourced); new-drops pill docked in-bar at lg+, floating on mobile. |
| C | `/auctions` | **eBay board grammar at lg+**: 240px sticky `AuctionsBoardRail` — scope radiogroup w/ real counts (native radios = free arrow-key nav), Category checkboxes + Price radios (honest facets, self-omitting), clear-all. Board = attention strip + search/sort toolbar + grid. Tabs stay mounted `lg:hidden` for aria resolution; mobile unchanged. |
| D | search/browse/category | `/search?q=` rail already correct — **real defect fixed**: cold-load empty rail beside skeleton → in-rail loading skeleton. `/browse`+`/category` got `navigation` variant on shared `RefinementRail` (no second impl); resize dead-end fixed; landing recomposed 2-col; duplicate photo-search entry removed; text-tile fallback for live cover misses. |
| E | profile | **Vinted-web two-pane at lg+**: 280px sticky identity rail (avatar→name→bio→stats→actions→utility nav list — icon grid killed at lg) + tabbed right pane. Avatar cover-overlap moved onto rail element so pinned rail clears the masthead. Mobile stack + condensed-identity scroll intact. |
| F | orders/offers/notifications/saved/wallet | `/orders` → real purchase-history board (fixed-grid columns + aria-hidden header, `Item|Member|Order|Status|Total`); `/offers` board w/ action column; **`/notifications` two-pane** w/ vertical tablist rail of all 10 filters + honest counts (also fixed dangling `aria-labelledby` on 4 overflow filters); `/saved` widened; skeletons rewritten to mirror boards track-for-track. Wallet verified already board-grade. |

Integration items applied by orchestrator: `ClosetGrid` → lg:6/xl:7,
`BoardGrid` → lg:5/xl:6 (densify for new panes). Logged, deferred:
`app/categories/page.tsx` duplicates departments (P2).

## Verification

- `npx tsc --noEmit` — clean
- `npx eslint src/` — clean
- `npm run build` — clean, all routes
- Route smoke — all flagged routes 200
- Functional QA — 8/10 automated + 2 selector-artifact fails verified
  passing manually (mobile SearchField renders w/ rotating placeholder;
  rail links resolve to correct `/category/*` hrefs)
- **Visual re-audit at 1440px** — explore/auctions/home/profile/orders
  screenshots confirm desktop-native grammar (left rails, board tables,
  canvas-first feeds, no stacked-shelf monotony, no eyebrow rows)
- Console errors: 0

## Honest residuals

- Category tree in rails = flat directory; backend has no nested taxonomy
  endpoint yet.
- `/explore` rail Themes group can render a bare head in the pathological
  case where zero topic covers resolve (accepted by A — rare, self-heals).
- Explore lg+ split resolves at hydration commit (same documented
  mechanism as `useMasonryColumns`) — SSR emits compact composition.
