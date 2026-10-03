# T3 — Mobile batch report (G8, G9, G18)

Date: 2026-10-02 · Scope: `frontend/` only · No commit.

## G8 — MyBids merged-cursor bug

**Root cause.** `MyBidsScreen.fetchItems('active')` fired `getMyAuctionBids('leading')`
and `getMyAuctionBids('outbid')` in parallel, merged both pages, then kept only
`leadingResult.nextCursor ?? outbidResult.nextCursor`. The single cursor was replayed
against both queries on the next page — silently skipping or duplicating rows.

**Wire check.** `GET /users/me/auction-bids` (backend `index.ts:~39271`) accepts
`status ∈ {active, won, lost, leading, outbid, all}` (default `all`) and computes a
per-row `bidState` (`active | leading | outbid | won | lost`); `status='active'`
filters to leading + outbid server-side. Each item carries `bidState`, so
client-side bucketing is free.

**Fix.** `frontend/src/screens/MyBidsScreen.tsx:159–194` — all non-watch filters now
issue exactly one `getMyAuctionBids(status, cursor)` call; after the `watching`
early branch `status` narrows to the API's status union, so no cast is needed. One
fetch → one `nextCursor` → correct pagination. The `watching` branch is unchanged.

## G9 — Device-clock countdowns

**Stamp check.** `/users/me/auction-bids` returns `{ ok, items, nextCursor }` — no
`serverNow`. `/auctions/watchlist` likewise. `GET /auctions` (`listAuctions`)
stamps `serverNow` (marketApi.ts:567, :849).

**Fix.** `MyBidsScreen.tsx:126–157, 211–215` — mirrors the `useAuctionDetail`
pattern: `serverNowRef` feeds `useBucketedServerClock`, and a low-limit board probe
(`listAuctions({ status: 'live', limit: 1 })`) on each first-page fetch calls
`resync(serverNow)`. A `needsResync` effect re-probes when the app foregrounds
>30s after the last stamp. Until the first stamp lands the clock runs on device
time (documented in a code comment).

## G18 — Dead code

- Deleted `frontend/src/components/auction/AuctionStickyBidDock.tsx` and its export
  in `frontend/src/components/auction/index.ts:13`. Verified zero callers
  (the only references were the definition and the export).
- Removed the `auctionRuntime` slice from `frontend/src/store/useStore.ts`:
  the `auctionRuntime` field plus `placeAuctionBid` / `buyNowAuction` /
  `settleExpiredAuctions` (former lines 1142–1290), the `StoreState` declarations
  (former lines 510–513), `interface AuctionRuntimeState` (former 311–326), the
  `ANTI_SNIPE_*` constants (former 360–365), and the now-unused `AuctionViewModel`
  import. Verified no write callers existed anywhere; `auctionRuntime` was never
  persisted (absent from `partialize`), so no migration needed. `marketLedger`,
  `makeLedgerEntry`, `TradeActionResult`, `AuctionMarketItem` stay — all still
  used by the co-own slice and `MarketLedgerScreen`.
- `frontend/src/components/explore/PulseTab.tsx` — removed the `auctionRuntime`
  store read and its entry in the `activities` memo dependency array. No overlay
  merge existed (rows come straight from `customAuctions`); server rows unchanged.

## Verification

- `npx tsc --noEmit` — clean, no output.
- `npx vitest run` on 22 test files touching the store, server clock, auction
  logic and adjacent surfaces — **475 tests, all pass**.

## Notes / concerns

- `status='active'` filters post-`LIMIT` server-side, so a page dominated by
  terminal-state bids can return fewer rows than `limit` with a valid cursor —
  same semantics as before, and `onEndReached` simply fetches the next page.
- The board probe adds one `limit=1` request per first-page fetch
  (mount / filter change / focus refetch / pull-refresh). Cheapest reachable
  `serverNow` stamp without a backend change; if the backend later stamps
  `serverNow` on `/users/me/auction-bids`, the probe can be dropped.
- `frontend/src/hooks/useAuctionDetail.ts` untouched (owned by T2). `web/` and
  `backend/` untouched.
