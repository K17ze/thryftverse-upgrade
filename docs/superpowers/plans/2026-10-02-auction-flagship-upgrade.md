# Plan: Auction flagship upgrade — eBay parity + UI/UX elevation

Date: 2026-10-02 · Registry: `.flagship/gap-registry-auctions-2026-10-02.md`
Spec context: `docs/superpowers/specs/2026-10-02-web-commerce-ui-upgrade-design.md`
(user-approved design grammar: rounded-rect CTAs, pill chips, hairlines, single accent)

## Global constraints

- GBP is the canonical wire currency (amountGbp fields). Never convert server-side.
- Every money mutation carries an idempotency key minted once per logical attempt.
- Fixture mode stays honest (labelled session runtime); live mode never fabricates.
- No `any`, no fabricated data, no decorative chrome. Match existing file conventions.
- Do not commit — working tree already carries wave-8 uncommitted work.
- Backend tests live in `backend/api/src/__tests__/` — extend, don't weaken.

## Tasks

### T1 — Backend: proxy (max) bidding engine [backend/api only]

Gap G1, G19. The flagship mechanic. Inside the existing locked bid tx
(`index.ts` POST /auctions/:auctionId/bids):

- Migration `3XX_auction_proxy_bids.sql` (next free number): 
  `auction_bids.max_bid_gbp NUMERIC NULL`, `auction_bids.is_auto BOOLEAN NOT NULL DEFAULT false`.
- Schema: accept optional `maxBidGbp` (>= amountGbp, finite, cap reasonable e.g. 10M).
- Semantics (second-price, eBay-faithful):
  - Each bidder's live ceiling = `max_bid_gbp` of their latest bid (default = bid amount).
    Only the *current top* bidder's ceiling is armed — earlier losers' maxes are dead.
  - New bid (amount a, ceiling m): if bidder IS current top → record bid at a, update
    ceiling to m. Else if m > topMax → bidder takes the lead at
    `min(m, max(a, topMax + increment))`; if topMax > a, first insert an auto defence
    row for the previous top at `min(topMax, a + increment)` (is_auto=true) — the
    eBay ledger shows the defending auto-bid. Else (m <= topMax) → record the bid at a,
    then top auto-defends at `min(topMax, a + increment)` (is_auto=true) and stays top.
  - `increment` = `max(auction.min_increment_gbp, 0.01)`; use server's own rounding helper.
  - Response `auction.currentBidGbp` must be the POST-RESOLUTION price (not amountGbp).
    Include `isProxy`, `maxBidGbp` on the bid row response where truthful.
- Outbid notifications: fire for the displaced top bidder (existing machinery — the
  auto-defence that instantly outbids a new bidder must notify THAT bidder).
- Detail read: add `viewerMaxBidGbp` (viewer's latest armed ceiling) and per-bid
  `isAuto` in `/bids` rows; populate `isProxy`/`maxBidGbp` in `lookup-by-key`.
- Publish payload: add `bidId`, `auctionSequence` (the new bid's sequence), keep
  existing fields (G19).
- Tests: extend `bidTransaction.test.ts` / `auctionTransactionIntegrity.test.ts` —
  proxy win at less than max, instant-outbid defence, ceiling update by same bidder,
  non-proxy bids unchanged, reserve/anti-snipe interplay.

### T2 — Mobile: fix realtime auction subscription [frontend only]

Gap G2 (mobile half). `frontend/src/hooks/useAuctionDetail.ts`:
- Subscribe `auction:${auctionId}` (backend topic grammar — normalize the same way:
  lowercase) and filter `auction.bid.created`.
- Sequence = envelope `seq` (not payload.auctionSequence). Keep the last-seq ref;
  sync it from `auction.auctionSequence` if that field exists on detail, else just
  envelope seq.
- On EVERY bid event: apply payload fields directly to local state for instant update
  (`amountGbp`/`currentBidGbp`, `bidCount`, `endsAt`, `extended`) AND schedule
  `fetchDetail()` for full truth (ledger, viewer state) — already guarded by
  `isFetchingRef`. A contiguous bid must update the UI, not just a gap.
- Read `frontend/src/platform/realtime/useRealtimeEvent.ts` for the envelope shape.
  Check `MarketAuction` field names before patching (services/marketApi.ts).

### T3 — Mobile batch: my-bids cursor, server clock, dead code [frontend only]

Gap G8, G9, G18. Disjoint files from T2.
- `MyBidsScreen.tsx`: fix merged leading+outbid pagination — keep per-status cursors
  (or fetch `all` once if the wire supports it — check `getMyAuctionBids` status enum
  in marketApi.ts; `all` exists per backend audit). Prefer the single `all` fetch if
  the response carries per-bid `bidState`.
- `MyBidsScreen.tsx`: pass server offset to `useBucketedServerClock` like detail does
  (stamp serverNow from the fetch if available; if the endpoint doesn't return it,
  use the listAuctions/board response stamp — document the source chosen).
- Delete `AuctionStickyBidDock` (component + export in `components/auction/index.ts`).
- Remove the write-never-called `auctionRuntime` slice from `useStore.ts:1142-1287` and
  strip the overlay merge in `PulseTab.tsx` (keep server rows).

### T4 — Web hub: pagination, query & price filters, search integration [web only]

Gaps G4, G5, G7. Files: `web/src/lib/api/services/auctions.ts` (fetchAuctionBoard
signature/cursor), `auction-queries.ts` (useAuctionBoard → useInfiniteQuery or
page accumulation), `hub/useAuctionsHubWorkflow.ts`, `hub/AuctionsFilterSortBar.tsx`,
`hub/AuctionsContentArea.tsx`, plus search surface.
- Load-more: consume `nextCursor`; "Load more" button (not infinite scroll — hub is
  scoped tabs). Fixture mode: slice local array the same way so UI is identical.
- Query: compact search input in the filter bar (icon + field, not a hero) →
  `query` param, debounced 400ms. Fixture mode filters title locally.
- Price: use the facet `price.min/max` spectrum — a bounded range control or
  preset chips (under £25 / £25–100 / £100–250 / £250+), sent as priceMin/Max.
  Fixture: filter locally. Only render when the spectrum is real (min < max).
- Search: add an "Auctions" section to `/search` results when live — a horizontal
  rail of `AuctionCard` (live/upcoming matching query via `GET /auctions?query=`),
  "See all" → `/auctions`. Empty/failed → render nothing, never a broken block.
  Check how search results are structured first (`web/src/components/search/`).

### T5 — Web detail: realtime, live proxy bidding [web only]

Gaps G2 (web half), G1 (web half). Files: new `web/src/lib/hooks/auction-realtime.ts`,
`auction-queries.ts`, `services/auctions.ts`, `BidComposer.tsx`, `contracts/auction.ts`,
`AuctionClient.tsx`.
- Reuse the shared SSE multiplexor (`useChatRealtime` in `chat-realtime.ts` — it is
  generic, topic-agnostic). Subscribe `auction:{id}`; on `auction.bid.created`:
  patch `['auction', id]` cache (`currentBid`, `bidCount`, `endsAt`) for instant
  update AND invalidate `['auction', id]` + `['auction-bids', id]` for full truth;
  `onResync` → invalidate. Guests/fixture: no subscription (polling stands).
- Live proxy: add `maxBidGbp` to `placeAuctionBid` wire body; un-disable the
  "Set maximum bid" switch in BidComposer's live branch; surface `viewerMaxBidGbp`
  from detail response in the contract + "Automatic bidding to £X" line from the
  server value when present (runtime map remains optimistic write path).
- Contract: add `viewerMaxBidGbp`, `isAuto` (bid rows) to `contracts/auction.ts`;
  BidHistory may tag auto bids "Automatic" subtly if `isAuto` present.

### T6 — Web polish + correctness sweep [web only]

Gaps G3, G10, G11, G12, G13, G14, G15, G16, G17.
- Fixture buy-now: mirror the fixture win path — mint `recordOrder` at
  `buyNowPrice` and route to `/orders/:id` (see AuctionEndedState.tsx:184-209),
  never the listing-price checkout.
- `useMyBids`: in live mode skip the unscoped board fetch; derive skew from the
  bids payload's `serverNow` if stamped (else skew=0 — note it in a comment).
- Watchlist: on server-write failure, toast "Couldn't sync your watchlist — will
  retry on next visit" (keep optimistic local truth; it's re-merged on next board
  read). Wire toast via a callback param (auctionWatchlist is a store, not a
  component — expose an `onSyncError` hook or return a promise callers toast on).
- Confirm sheet: if the auction resolves `ended` while a confirm is open, dismiss
  the sheet + toast "This auction has ended". Effect in BidPanel.
- Mobile sticky dock (<lg): bottom fixed bar on auction detail — current bid +
  compact countdown + primary "Bid" button scrolling to `#bid` (already the form
  id) or opening the composer region; hide when ended/seller. Follow
  `PdpPriceBlock`/mobile buy-dock conventions if one exists in the codebase —
  check `web/src/components/pdp/` for a mobile dock first and reuse its grammar.
- Remove "Lot #XXXX" eyebrow (fabricated). Keep brand · condition truth.
- Trust line → `<Link href="/buyer-protection">` with the same copy.
- Remove "Current bid" eyebrow on `AuctionRunwayCard` if the number+context
  already reads (verify visually — keep if removal hurts).
- `web/src/app/auctions/[id]/not-found.tsx` — honest copy: "This auction has
  ended or been removed" + link to `/auctions`.

## Verification gate

- `web`: `npx tsc --noEmit`, `npx eslint --quiet`, `next build`, route smoke +
  `scripts/ui-contract.mjs` (see .flagship campaign file for port gotchas:
  BASE_URL vs BASE, BUILD_ID parity).
- `backend/api`: run auction test files (`npx jest`/`vitest` — check package.json
  scripts), `tsc --noEmit` or build.
- `frontend`: tsc + jest tests touching modified files.
- Reviewer pass per task; final whole-diff review.
