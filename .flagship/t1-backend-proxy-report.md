# T1 — Backend proxy (max) bidding engine — report

Gaps: G1, G19. Scope: `backend/api/` only. Not committed.

## What changed

### New: `src/lib/auctionProxyBidding.ts`
Pure, unit-testable resolver `resolveProxyBidPlan({ bidderId, amountGbp, maxBidGbp, incrementGbp, topBidderId, topCeilingGbp })` that returns an ordered ledger plan:

- **No prior bids** → bidder leads at `a`.
- **Bidder IS current top** → records bid at `a`, re-arms ceiling to `m`; nobody displaced.
- **Takeover** (`m > topMax`) → rows: own bid at `a`; if `topMax > a`, an `is_auto` defence row for the incumbent at `min(topMax, a + increment)`; if the resolved lead `min(m, max(a, topMax + increment))` exceeds `a`, an `is_auto` advance row for the new leader at the lead price (carrying their ceiling so it stays armed). Displaced = previous top.
- **Defended** (`m <= topMax`) → own bid at `a`, then incumbent auto-defends at `min(topMax, a + increment)` (`is_auto`). Displaced = the incoming bidder.

Every row carries `max_bid_gbp`/`is_proxy`/`is_auto`; every `is_proxy` row satisfies `auction_bids_proxy_max_check` (max ≥ amount). Ceiling reads come from the top row's `COALESCE(max_bid_gbp, amount_gbp)` — only the current top's ceiling is armed; losers' maxes are dead.

### Migration `342_auction_proxy_bids.sql` + `_down.sql`
`max_bid_gbp`, `is_proxy`, `auction_sequence` already existed (migration 197); 342 adds `is_auto BOOLEAN NOT NULL DEFAULT FALSE` (plus defensive `IF NOT EXISTS` repeats) and `auction_bids_auction_amount_idx (auction_id, amount_gbp DESC, id DESC)` for the top-row read inside the locked tx. Down file drops only what 342 owns.

### `src/index.ts` — `POST /auctions/:auctionId/bids`
- Fastify body schema accepts `maxBidGbp` (was `additionalProperties:false` — the G1 reject-all-400 bug). Zod: `positive().finite().max(10_000_000).optional()` + `.refine(maxBidGbp >= amountGbp)` → 400 via the global Zod handler.
- `maxBidGbp` included in the idempotency request hash.
- Top-bidder read now selects `amount_gbp, max_bid_gbp`, orders `amount_gbp DESC, id DESC` (id tiebreak — same-tx rows share `created_at`).
- Eligibility + AML evaluate the bidder's true commitment (`committedGbp = maxBidGbp ?? amountGbp`).
- Buy Now guard extended: `committedGbp >= buy_now_price` → `BUY_NOW_REVIEW_REQUIRED`, so proxy resolution can never push `current_bid` into Buy-Now territory (invariant preserved).
- The single `INSERT` is replaced by the plan loop — real rows, each counting toward `bid_count`; only the bidder's own row carries the idempotency key. `RETURNING id, created_at, auction_sequence` captures the new bid's trigger-assigned sequence.
- `auctions.current_bid_gbp` = post-resolution price. Anti-sniping + reserve logic untouched (extension computed once per request from the incoming bid; sweep reads final `current_bid`).
- Response: `bid` gains `isProxy`/`maxBidGbp`; `auction.currentBidGbp` is post-resolution. Stored idempotent response matches.
- Realtime `auction:{id}` `auction.bid.created` gains `bidId`, `auctionSequence`, `currentBidGbp` (post-resolution), keeps all existing fields (G19). `auctions.market` now emits the resolved price.
- Outbid notification now fires for `proxyPlan.outbidUserId` — the previous top on a takeover, or **the incoming bidder** when an auto-defence instantly outbids them (the required edge). Seller notification unchanged.

### `src/index.ts` — reads
- `GET /auctions/:auctionId/bids`: rows emit `isAuto`; ordering gains `id DESC` tiebreak.
- `GET /auctions/:auctionId`: `auction.viewerMaxBidGbp` — the viewer's armed ceiling, present only while they hold the top row and the auction is live (dead ceilings read NULL); `bidActivity` rows emit `isAuto`.

### `src/routes/auctions.ts`
`lookup-by-key` already selected and returned `isProxy`/`maxBidGbp` — now actually populated by the writer. No code change needed.

### Tests
- `auctionTransactionIntegrity.test.ts`: +13 tests exercising the **real** resolver — proxy win below max (defence + advance rows, price = topMax+inc), takeover without defence, ceiling-squeeze (`topMax ∈ (a-inc, a)`), instant-outbid defence, exact-ceiling tie to incumbent, non-proxy challenger vs armed incumbent, self ceiling raise, first bid, non-proxy-unchanged, CHECK-constraint invariant across scenarios, `min_increment` floor, plus mirror tests for min-validation gating and the Buy-Now ceiling rule.
- `auctionLifecycleClosure.test.ts`: the stale T20-era `resolveProxyBid` mirror predated the shipped engine and encoded different semantics (no submitted-amount floor; defence at `newMax + inc`). Aligned the mirror to the plan's exact formulas (`min(m, max(a, topMax+inc))` / `min(topMax, a+inc)`) and updated 4 affected expectations with explanatory comments. This is a semantic choice the parent should sanity-check — see concerns.

## Verification

- `node --import tsx --test` on all auction/bid-touching suites + sellerAway/sellerReach/routeRegistration: **201 tests, 0 fail**.
- `npx tsc --noEmit`: clean (entire backend, zero errors).
- No `any` introduced; money stays `roundTo(…, 2)` GBP throughout.

## Concerns / notes for the reviewer

1. **Spec deviation to be aware of**: the plan's defended-branch formula is `min(topMax, a+inc)` — the challenger's ceiling does *not* auto-fight (only the top bidder's ceiling is armed). Strict eBay ladders would defend at `m+inc`. Implemented per plan verbatim; the pre-existing T20 mirror had the `m+inc` variant and was updated to match.
2. **Self-raise resets ceiling**: a top bidder re-bidding *without* `maxBidGbp` re-arms their ceiling to the new amount (per "ceiling = max_bid_gbp of their latest bid"). If a client wants "raise bid, keep old max" it must resend the max.
3. **Min validation applies to `amountGbp` for everyone**, including the current top raising their ceiling — per the task instruction, an incumbent's new amount must still be ≥ current + increment (eBay differs here).
4. **Buy-Now bound on ceiling**: `maxBidGbp >= buyNowPrice` is rejected with `BUY_NOW_REVIEW_REQUIRED` (new behaviour beyond plan text) to keep `current_bid < buy_now_price` invariant while Buy Now stays live.
5. `is_auto` rows appear in `GET /auctions/:auctionId/bids`, `bidActivity`, and `/users/me/auction-bids` — real ledger rows per spec. Frontend agents may want to tag/fold them ("Automatic") in MyBids — no server filtering applied.
6. Not covered by automated tests: the idempotent-replay path now stores `isProxy`/`maxBidGbp` in `responseBody` (shape kept identical to live response); no test harness boots the route (index.ts requires env), consistent with existing coverage.
