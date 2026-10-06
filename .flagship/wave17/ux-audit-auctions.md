# Wave 17 — Web Auction Journey Audit (READ-ONLY)

Scope: `web/src/app/auctions/**`, `web/src/app/seller-hub/auctions/**`, `web/src/components/auctions/**`,
`web/src/lib/hooks/auction-*.ts`, `web/src/lib/api/services/auctions.ts`, `web/src/lib/contracts/auction.ts`,
`/search` auction rail, watchlist surfaces. Bar: eBay-quality engineering completeness.

## P0 — correctness

1. **Fixture buy-now never ends the auction.** `BidPanel.tsx:129-143` — the fixture path calls `recordOrder()` and invalidates listing/orders, but writes nothing to `runtimeAuctions`, `runtimeBidState`, `runtimeEnds` or `runtimeCancelled` (`auction-queries.ts:54-66`). The lot stays live on the board and still accepts bids after it was "bought" — a double-purchase path and a live/dead divergence. **Fix:** stamp `terminalReason:'buy_now'` + `endsAt=now` into the runtime overlay before navigating.
2. **Board surfaces never revalidate — live prices freeze while countdowns tick.** `useAuctionBoard` (`auction-queries.ts:317-372`), `useMyBids` (`645-667`), `useSellerAuctionBoard` (`778-795`) and `useWatchedAuctionBoard` (`824-839`) set no `refetchInterval`; only `useAuction`/`useAuctionBids` poll. A viewer on `/auctions` or `/auctions/my-bids` sees bid amounts, counts and outbid/leading statuses frozen at mount. **Fix:** apply the existing `auctionPollInterval` grammar (10s live / 45s upcoming / 15s post-end) to all four board queries.
3. **"Most bids" sort only orders the loaded pages.** `useAuctionsHubWorkflow.ts:107-111` sorts client-side over the already-fetched slice; with `BOARD_PAGE_SIZE=60` + cursor pagination, a live board >60 rows claims an ordering it can't honour. **Fix:** send `sort=mostBids` on the wire (the route already takes `sort`) or hide the chip in live mode when `hasNextPage`.
4. **Confirm-sheet copy contradicts the retraction feature.** `AuctionConfirmSheet.tsx:122-124` — "You cannot cancel a bid after it is submitted" — while `BidHistory.tsx` offers Retract and `RetractBidSheet.tsx` withdraws all bids for a legitimate reason. **Fix:** "Bids are binding — retraction is only possible for a genuine reason".
5. **Realtime drops every auction lifecycle event.** `auction-realtime.ts:44` filters to `auction.bid.created`/`auction.bid.retracted`, but the backend publishes `auction.created`, `auction.buy_now.completed`, `auction.cancelled`, `auction.settled`, `auction.awaiting_payment`, `auction.reserve_not_met`, `auction.payment_expired`, `auction.second_chance_offered` on the same topic. **Fix:** treat any `auction.*` frame on the topic as patch+invalidate.
6. **Seller hub has no guest gate.** `seller-hub/auctions/page.tsx:33-47` resolves `effectiveSellerId=''` for guests and renders a zeroed board — every other authed surface gates. **Fix:** mirror the my-bids `isGuest` sign-in EmptyState.
7. **Watching scope silently drops lots (three seams).** (a) `auction-queries.ts:829-832` — `watchedOnly:true, limit:60`, single page, no load-more: >60 watched lots unreachable. (b) `auctionWatchlist.ts:119-134` — `toggle()` never invalidates `['auctions','watched']`. (c) the optimistic overlay reads only legacy `['auctions']`/`['auction',id]` caches — the scoped live board under `['auctions','board',…]` is never consulted. **Fix:** invalidate the watched key on toggle, extend the overlay to scoped board cache keys, paginate or raise the cap.
8. **Duplicate `id="bid"`.** `AuctionClient.tsx:301` (`<aside id="bid">`) and `BidComposer.tsx:112` (`<form id="bid">`). **Fix:** keep the aside's id; rename the form's.
9. **Buy-now stays offered after bids exist.** `BidPanel.tsx:108` — `hasBuyNow` has no `bidCount` guard; eBay withdraws buy-now on the first bid. Backend route (`index.ts:~38869`) never gates on `bid_count` either. **Fix:** backend rejects with `BUY_NOW_WITHDRAWN` when non-retracted bids exist; UI hides the CTA once `bidCount>0`.
10. **Idempotent create replay fabricates identity.** `services/auctions.ts:1024-1036` — the reduced replay echo is mapped with `title:'Untitled'`, `username:'unknown'`. **Fix:** navigate on the returned id and let `useAuction` resolve the true row.

## P1 — journey

11. **Hub and detail bypass StateGate → no offline-specific copy.** `AuctionsContentArea.tsx:91-98`, `AuctionClient.tsx:153-163`. **Fix:** pass `offline` copy or route through `StateGate`.
12. **Detail-room watch affordance is an unlabeled glyph; the labelled variant is dead code.** `BidPanel.tsx:315-321` uses `variant="plain"`; `AuctionWatchButton.tsx:51-66` `variant="block"` has zero call sites. **Fix:** use `variant="block"` on the detail rail (critical for upcoming lots where it's the only action).
13. **Upcoming dock CTA scrolls to a disabled composer.** `AuctionBidDock.tsx:63`. **Fix:** for `upcoming`, dock action = "Watch lot" bound to the watchlist toggle.
14. **Second-chance chain invisible to the seller.** `AuctionEndedState.tsx:243-251` — on `payment_expired` the sweep auto-offers the next bidder but the UI never says so. **Fix:** seller-side line — "Offered to the next bidder · they have 24h to accept".
15. **Fixture-mode proxy copy promises behaviour that never runs.** `BidComposer.tsx:186-190` + `:88`. **Fix:** gate the auto-bidding claim on live mode, or label it a preference in fixture mode.
16. **No share / contact-seller / report path on the room.** `AuctionClient.tsx` offers only the `/u/{username}` link. **Fix:** quiet message-seller link + share action beside the seller row.
17. **Won-but-unpayable dead end (fixture).** `AuctionEndedState.tsx:402-406`. **Fix:** link to `/u/{seller}` or inbox thread.

## P2 — polish

18. `AuctionEndedState.tsx:66-69` — payment deadline counts on `Date.now()`; pass the server-corrected `now`.
19. `AuctionCard.tsx` — upcoming chip "Starts 8:30pm" with no day; add weekday when >24h.
20. `BidHistory.tsx:168` — `aria-live` on a `<tr>` is unreliable; wrap the ledger in `role="status"` region.
21. `/auctions/home` fetched for `attention` only; closingSoon/upcoming/categoryWorlds/etc. dropped.
22. `fixtures-auctions.ts:480-482` — `myBidRows` keeps latest bid; live collapses to max — divergent after retraction.
23. `auction-queries.ts:717` — live my-bids rows fabricate `listingId = auction.id`; inert seam.
24. `auction-queries.ts:898-905` — `refreshAuctionCaches` never patches the scoped board key in fixture mode.
25. `create/page.tsx` — submit disabled with no item picked; enable submit and let validation narrate.
26. `auction-realtime.ts:36` vs `50` — topic lowercases the id; payload guard compares raw id. Normalise.
27. `auction-queries.ts:638` — `useMyBids` derives rows on a 30s tick; live status can lag the per-second countdown.
28. `auction-queries.ts:772-777` — `useSellerAuctionBoard(_sellerId)` dead param.
29. Fixture cancel on seller row but hidden on detail (`AuctionClient.tsx:312` gates `LIVE &&`).
30. `MyBidRow.tsx:68-73` — one payment-status query per won row (bounded N+1).

## Verdict

**Mostly engineered — the transaction core is flagship-grade, the board layer has prototype seams.** The detail room is genuinely complete (outcome grammar, idempotent writes, unknown-outcome recovery, anti-sniping disclosure, masked ledger, skew-corrected clocks, a11y). The boards run as mount-time snapshots with no revalidation — "the realtime work landed one layer short."

## Triage (orchestrator)

Wave fix: P0-1..10 all; P1-11..17 all; P2-18,19,20,24,25,26,27,29. Backlog cleared in the follow-up wave: P2-21 (server-authored discovery tail — Categories world rail + Results ledger under the board, native DiscoverySections parity, suppressed while a filter is live), P2-22 (fixture myBidRows now filters retracted rows and keeps max standing bid, matching the wire's non-retracted max collapse), P2-23 (my-bids wire emits real a.listing_id — backend SELECT + web type + mapper), P2-28 (dead _sellerId param dropped — session identity is the only source), P2-30 (my-bids wire emits raw status + orders.paid_at; the per-row payment-status query now only fires when the wire can't answer).
