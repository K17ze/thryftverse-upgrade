# Wave 17 — Adversarial Review (fresh-eyes, read-only)

Scope: migration 343/344, `resolvePostRetractionResolution`, shared `runAuctionBidRetraction`, bid/buy-now routes, settlement sweep, second-chance chain, web queries/realtime/UI, mobile hook/sheets, fixture runtime, relist workflow, a11y, all `auction_bids` reads.

## Findings and resolutions

### P0 — money/correctness

1. **Post-retraction re-resolution priced against the leader's own earlier row** — `resolvePostRetractionResolution` took `rows[1]` without bidder identity. Ledger `A80,B79,A50`; B retracts → published £50.01 while settlement charges £80. **FIXED**: second-price anchor is now the top live row of a *different* bidder; single-bidder remainder leads at their top amount — matches the sweep's top-row crowning.
2. **Final-12h retraction window bypassable** — window checked the *targeted* row but retracted all rows; a fresh minimum bid (or any fresh `is_auto` row) let a bidder escape an old binding bid inside the last 12h. **FIXED**: window binds the bidder's oldest live non-auto row; auto rows never qualify.

### P1 — journey

3. **Relist silently dropped `minIncrement`** — detail serve selected but never projected it → relist reset to 0.01. **FIXED**: `minIncrementGbp` emitted on detail.
4. **Ended-state named a retracted bidder as winner** — `topBidderName` sorted all rows. **FIXED**: `!retractedAt` filter + winner-restriction when `winnerBidderId` is bound.
5. **Buy Now re-armed after full retraction** — `bid_count>0` gate restored BIN when count rewrote to 0. eBay never restores. **FIXED**: wire gate is ever-bid `EXISTS(auction_bids)`; detail emits `buyNowWithdrawn`; web+mobile CTAs honor it.
6. **`viewerMaxBid` fallback counted retracted rows** → false "leading"/"won". **FIXED**: `!b.retractedAt` in the fallback.

### P2 — polish/hygiene

7. `auction.bid.retracted` broadcast raw `bidderId` on the public topic. **FIXED**: removed (echo carries price/count).
8. `retractedReason` emitted to all viewers. **FIXED**: scoped to owner/seller; others get `retractedAt` + null.
9. `mv_auction_analytics` counted retracted rows. **FIXED**: migration 344 redefines with `retracted_at IS NULL`.
10. Compliance daily notional counted retracted+auto rows. **FIXED**: `retracted_at IS NULL AND is_auto = FALSE`.
11. Fixture retraction diverged (no window, max-not-second-price). **FIXED**: fixture mirrors wire — oldest-manual window, bidder-dedupe second-price, auto-row marking.
12. Minors noted, deferred: BidHistory "top bid" by created_at (coincides today); support projections intentionally keep retracted context; empty-watchlist 10s poll (bounded); no my-bids "withdrawn" trail; watch toggle doesn't patch `watcherCount` (heals on poll).

## Verified correct

FOR UPDATE ordering identical across bid/retract/buy-now; all live-bid reads filter `retracted_at IS NULL`; `bid_count` consistent; realtime tolerant of missing fields; migration up/down clean; relist auth strips foreign params; retract sheets a11y-correct; poll intervals collapse on settled surfaces.

## Re-verification

Backend: typecheck clean; auction suites 202/202 (retraction suite 51/51). Web+mobile: tsc + eslint clean. Build 112 routes; route smoke 88/88; journeys 6/6; ui-contract 17/17.
