# Wave 20 — Agent F Report: Utility/Board Departments

Surfaces owned: `web/src/app/{orders,offers,notifications,saved,wallet}` + `web/src/components/{orders,offers,notifications,saved,wallet}`.

## What landed

### /orders — real purchase-history board
- `src/app/orders/page.tsx` — container `lg:max-w-wide` → `lg:max-w-shell` (1440); hairline tab rail kept bordering the table (per brief: pick one — tabs stayed).
- `src/components/orders/OrderRow.tsx` — exported `ORDER_ROW_GRID` (`3.5rem | 1fr | 11rem | 8.5rem | 9.5rem | 6rem | 1.25rem`); **status and total tracks changed from `auto` to fixed** — `auto` tracks sized per-row, so columns silently misaligned across rows. Now every row's status pill and total sit on true column boundaries.
- `src/components/orders/list/OrdersListContent.tsx` — lg column header (Item | Member | Order | Status | Total) sharing `ORDER_ROW_GRID`, `aria-hidden` (visual signpost; month sections carry real grouping), the first lane's `border-t` supplies the hairline under it.
- `src/app/orders/loading.tsx` — was a bare full-bleed `<RowSkeleton />`; now mirrors the page composition (container, title+action, search field, tab strip, board rows).

### /offers — negotiation board
- `src/app/offers/page.tsx` + `loading.tsx` — `lg:max-w-shell`; Suspense fallback uses the offer skeleton variant.
- `src/components/orders/OfferRow.tsx` — exported `OFFER_ROW_GRID` (`3.5rem | 1fr | 9.5rem | 8.5rem | 6rem | 18rem`); status and action tracks fixed (same `auto`-misalignment fix); action cluster gets `lg:flex-wrap` for the extreme accept/counter/decline overflow case.
- `src/components/offers/OffersListContent.tsx` — lg column header (Item | From/To — tab-aware | Offer | Status) sharing `OFFER_ROW_GRID`; both loading branches use `RowSkeleton variant="offer"`.

### /notifications — two-pane facet rail + stream
- `src/app/notifications/page.tsx` — container `lg:max-w-page` (768, still a strip) → `lg:max-w-wide` with `lg:grid-cols-[11rem_minmax(0,1fr)]` two-pane. Horizontal `Tabs` hidden at lg (`lg:hidden`); funnel `IconButton` hidden at lg (rail carries the complete set — the sheet stays for <lg).
- **NEW** `src/components/notifications/NotificationsFilterRail.tsx` — sticky vertical tablist (`role="tablist" aria-orientation="vertical"`, roving tabindex, arrows+Home/End automatic activation, 2px leading-edge selection bar = the Tabs grammar rotated) listing **all ten** `NOTIFICATION_OVERFLOW_FILTERS` with honest counts — desktop no longer hides Items/Reviews/Prices/Auctions behind a funnel. Panel `aria-labelledby` now resolves to the rail's tab ids, which also **fixes a pre-existing dangling reference**: overflow filters never had a horizontal tab id.
- `src/components/notifications/NotificationsSkeleton.tsx` — rows mirror the lg column tracks (glyph | copy | entity thumb | time).

### /saved — widened working surface
- `src/app/saved/page.tsx` + `loading.tsx` — `max-w-content` → `lg:max-w-shell`. Grids and row lists now use the viewport honestly (tiles ~230px at xl — Pinterest-band). Deeper densification requires the profile-owned grids — see Integration requests.

### /wallet — already board-grade, verified, no changes
- `WalletView` already two-pane (financial rail | activity hub) inside `lg:max-w-shell`; `HistoryView` already rail+ledger-table with shared `LEDGER_GRID` header; `LedgerRow` table mode has aligned date/type/description/amount/status tracks; PayoutsView `lg:max-w-shell`; Withdraw/Send/Convert/Exchange correctly stay single-column flows (`max-w-column` is the form grammar on the container scale, not a defect).
- `orders/[id]` detail untouched per brief.

### Skeletons
- `src/components/orders/RowSkeleton.tsx` — rewritten: lg grids mirror `ORDER_ROW_GRID`/`OFFER_ROW_GRID` track-for-track via a `variant` prop (`order` default, `offer` for the offers callsites). Table-line skeletons, not grey cards.

## Deliberately not done
- No left rail on /orders — the brief allowed either; hairline tabs bordering a fixed-column table is correct desktop grammar and keeps one filter surface.
- No kind-faceting beyond the existing ten filters on /notifications — all are the codebase's own vocabulary with real dataset/server counts.
- Wallet form pages kept at `max-w-column` — single-column flow is the authored grammar for forms, not stretched-mobile.
- No edits to shared `ui/Tabs`, `profile/ClosetGrid`, `profile/BoardGrid` (ownership).

## Integration requests (files outside my ownership)
1. `src/components/profile/ClosetGrid.tsx` (grid + skeleton, line 173 & 228): bump to `lg:grid-cols-6 xl:grid-cols-7` (or accept a `cols`/`density` prop) so `/saved` densifies at `lg:max-w-shell` — also update `sizes` on ClosetTile accordingly.
2. `src/components/profile/BoardGrid.tsx` (line 83): `lg:grid-cols-5 xl:grid-cols-6` for the boards tab at shell width.

## Verification
- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint` on all ten owned dirs — clean (0 warnings/errors).
- `curl` :3010 — all five routes return 200. **Caveat:** the running server is a production build (`/_next/static/chunks/` hashed bundles) serving pre-change markup; SSR HTML still shows `lg:max-w-wide`/`lg:max-w-page`. A rebuild + restart is needed for rendered verification — the screenshot pass should re-shoot these routes afterward.
- Semantics preserved: tab/tabpanel pairing intact both breakpoints (rail owns tab ids, Tabs owns panel id; labelledby→hidden-element is legal accName and fixes the overflow-filter dangling ref); roving tabindex on the new rail; all filters/search/state-gates/pagination/mark-read/dismiss/write flows untouched; mobile (<lg) composition unchanged except strictly-better skeletons.
