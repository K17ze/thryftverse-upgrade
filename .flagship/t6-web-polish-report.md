# T6 — Web polish + correctness sweep (report)

Date: 2026-10-02 · Scope: `web/` only · Gaps G3, G10, G11, G12, G13, G14, G15, G16, G17.

## Changes

### G3 — Fixture buy-now prices the buy-now figure (`BidPanel.tsx`)
- `buyNow()` gained a fixture branch mirroring the win checkout in
  `AuctionEndedState.tsx:184-209`: `recordOrder([{ ...listing, price: buyNowPrice,
  priceWithProtection: undefined }])`, `['orders']` + `['listing', id]`
  invalidation, `/orders/:id` route with the same empty-batch → `/orders`
  fallback. The order prices the auction figure, never the listing's ask
  (previously `/checkout?item=` priced the listing).
- The JSX collapsed to one Button for live + fixture-with-listing; the
  no-listing fixture fallback (disabled + "listing no longer active" note)
  is unchanged.

### G10 — `useMyBids` drops the unscoped board fetch (`auction-queries.ts`)
- `/users/me/auction-bids` carries no `serverNow` the service surfaces
  (`MyAuctionBidApi` shape checked), so per the task ruling: no probe,
  skew = 0 in live mode (`serverSkewMs` on an empty set resolves 0;
  comment notes the 30s-granular labels tolerate device clock, and that
  native used a limit=1 probe while web uses none).
- The auctions leg is `enabled: DATA_MODE !== 'live'`; `isLoading` now
  ORs both legs (a disabled leg reports not-loading, so live loading
  rides the bids query); `refetch` guards the auctions leg so a manual
  refresh can't re-fire the dropped fetch. Watch-merge is unaffected —
  board/detail/search/watched queries still run `mergeEchoedWatches`.

### G11 — Watchlist sync failure surfaces (`auctionWatchlist.ts`, `AuctionWatchButton.tsx`)
- `toggle(auctionId, onSyncError?)` — the catch now invokes the callback
  instead of swallowing. Local flag stays the optimistic truth; comment
  records that the next seed/board read re-unions server-known watches.
- `AuctionWatchButton` passes the toast: "Couldn't sync your watchlist —
  will retry on next visit" (`'error'`). Smallest surface — it is the
  only `toggle` caller.

### G12 — Confirm sheet watches the clock (`BidPanel.tsx`)
- `useEffect` on `ended` + `confirming`: when the lifecycle resolves
  `'ended'` while a confirm is open, the sheet dismisses and toasts
  "This auction has ended" ('error') instead of failing server-side.

### G13 — Mobile sticky bid dock (`AuctionBidDock.tsx`, new; `AuctionClient.tsx`, `index.ts`)
- Reused `PdpBuyDock` grammar exactly: `fixed inset-x-0`, hairline top on
  flat `bg-background`, `z-sticky`, `role="region"`, `max-w-[720px]` row.
  Bottom offset uses `calc(68px + env(safe-area-inset-bottom,0px))` on
  <md (clears MobileTabBar's safe-area-padded strip — the
  AssetMobileTradeDock/globals.css convention) and `md:bottom-0` in the
  md–lg gap; `lg:hidden`.
- Content per spec: standing bid (`tnum text-price-list bold`), compact
  countdown via `auctionChipLabel` + bid count with the
  soon/final tone ramp, primary "Place bid" (min-w 130px) that
  smooth-scrolls to `#bid` (form anchor + `scroll-mt-24` already exist).
- Self-gates on `ended` and seller. Confirm-sheet overlap is handled by
  z-order: `z-sticky` < `z-modal`, so the dock sits under the scrim.
- Rendered in `AuctionClient` beside the cancel ConfirmSheet.

### G14 — Fabricated eyebrow removed (`BidPanel.tsx`)
- `· Lot #${id.slice(-4)}` deleted; the real `brand · condition` row
  stands (with the pre-existing 'Curated Lot' fallback for brand-less
  listings).

### G15 — Trust line links (`BidPanel.tsx`)
- "Buyer Protection Guarantee" wrapped in `<Link href="/buyer-protection">`
  (route exists at `app/buyer-protection/page.tsx`); icon and surrounding
  copy untouched, link styled `text-text-secondary underline-offset-4
  hover:underline` inside the same caption row.

### G16 — Runway eyebrow (`AuctionRunwayCard.tsx`)
- Removed "Current bid". Judgment call documented inline: the
  `text-price-hero` figure + "N bids" + the media countdown chip carry
  the read unambiguously, and BidPanel's own grammar only reintroduces a
  price eyebrow once ended. Removal is consistent, not ambiguous.

### G17 — Auction-scoped 404 (`app/auctions/[id]/not-found.tsx`, new)
- Mirrors `app/not-found.tsx` conventions (min-h-[60dvh] centered, Icon,
  section-title h1, hairline-outline link). Copy: "This auction has ended
  or been removed" + sub-line + "Browse auctions" → `/auctions`.
  `AuctionClient` already calls `notFound()` on a resolved-null.

## Verification

- `cd web && npx tsc --noEmit` — clean.
- `cd web && npx eslint --quiet` — clean (whole tree and touched dirs).

## Notes / concerns

- Fixture buy-now mirrors the ended-state exactly — it marks the listing
  sold via `recordOrder` but does not end the fixture auction run itself
  (same posture as the fixture win path; ending a fixture run has no
  runtime write today). If a "fixture buy-now ends the auction" runtime
  overlay is wanted, that's new machinery, not a gap fix.
- The watch toast fires from `AuctionWatchButton`; any future caller of
  `toggle` must pass its own `onSyncError` to surface failures.
