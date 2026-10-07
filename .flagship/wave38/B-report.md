# Wave 38 — Track B Report — Live-contract backend closure

**Scope:** `backend/api/src/routes/streaming.ts`, `backend/api/src/routes/liveLotEngine.ts`,
`backend/api/src/db/migrations/358_*`, `359_*`, colocated node:test suites.
**Date:** 2026-10-08 · **Status:** done · no commits made.

Closes the three contract gaps wave-37-E documented
(`.flagship/wave37/E-report.md` "Contract gaps for backend pickup" 1, 2 and 4).
Gap 3 (masked bidder handle on `mapCurrentLotRow`/`live.bid.placed`) was **out of
mission scope** — unchanged, still open for a future pass.

---

## 1 — Max-bid / proxy ceiling on live lots — **shipped (real engine, persisted)**

Storage was the gap — `live_shopping_bids` had no ceiling columns. Rather than a
fake accept-and-forget, the auction machinery was ported verbatim:

- **Migration 358** (`358_live_bid_proxy_ceiling.sql` + `_down.sql`) adds
  `live_shopping_bids.max_bid_gbp NUMERIC(14,2)`, `is_proxy`, `is_auto` — the same
  trio migration 342 put on `auction_bids` — plus a `(lot_id, amount DESC) WHERE
  status='accepted'` index for the armed-ceiling read.
- **`placeBidSchema`** gains `ceiling` (GBP major, same units as `amount`),
  `.refine`d `ceiling >= amount` — same validation grammar as the auctions
  `maxBidGbp` field (ZodError → 400 via the global handler).
- **Resolution reuses `resolveProxyBidPlan`** (`lib/auctionProxyBidding.ts`) inside
  the existing `FOR UPDATE` lot transaction — it is a real second-price proxy
  engine, not the minimal stub: the incoming bid lands at its submitted amount,
  then armed ceilings fire. The incumbent's armed ceiling is
  `COALESCE(max_bid_gbp, amount)` of its top accepted ledger row; only the
  leader's max is armed — a displaced bidder's ceiling is dead (eBay-faithful).
  Every resolved step is a real ledger row (`is_auto` marks server-generated
  defence/advance rows; `client_bid_id` is NULL on them so they can never be
  replayed as a client intent) and `bid_count` counts all of them.
- `live_lots.high_bid_id` anchors the row owning the resolved top price (the
  defence row on an incumbent win, the auto-advance on a takeover);
  `high_bidder_id` follows `proxyPlan.leadingBidderId` — a challenger whose
  ceiling loses is **instantly outbid** without ever holding the lead.
- **Buy-now bound (new guard, mirrors the auctions rule):** a bid whose
  commitment (`ceiling ?? amount`) meets/exceeds `buy_now_price_minor` 409s
  `BUY_NOW_REVIEW_REQUIRED` — auto-resolution can never push the standing price
  into buy-now territory. Note this also newly bounds plain bids ≥ buy-now
  (previously accepted; semantically the same gap the guard closes for ceilings).
- **Response contract** (additive): `bid.maxBid`, `bid.isProxy`, top-level
  `maxBidActive` (true only while the bidder still leads — an instantly-outbid
  ceiling is *not* reported armed), `isHighBidder`. `live.bid.placed` gains
  `leadingBidderId`, `defenceFired`, `outbidUserId`, `bid.maxBid`, `bid.isProxy`.
- **Replay:** `findPriorBid` projects `max_bid_gbp`/`is_proxy` and echoes
  `bid.maxBid`/`bid.isProxy`/`maxBidActive` so a retried ceiling bid replays the
  same contract it committed.
- `GET /streaming/sessions/:id/lots/:lotId`'s `highBid` projection now carries
  `maxBid`, `isProxy`, `isAuto`.

## 2 — Host rating / review count / tier on BackendStreamRoom — **shipped**

`loadSessionDiscoveryEnrichment` (one batched query, existing pattern) gains two
LATERAL joins:

- **`hostRating` / `hostReviewCount`** — the *identical* published-review
  projection `routes/sellers.ts` serves the seller profile:
  `order_reviews ⋈ review_publication_state`, published/restored only,
  `is_auto` rows excluded from the mean but counted (the count matches what a
  reader sees). `NULL` rating when the host has no visible reviews.
- **`hostTier`** — `seller_trust_evidence.tier` projected from the active,
  unexpired `top_rated` claim (`'top_performer'` is the only tier writer today —
  `lib/sellerPerformance.ts`). `NULL` when no claim carries a tier — nothing is
  derived client-side or fabricated from other codes.

Applied on **both** room surfaces: `GET /streaming/sessions` (cards) *and*
`GET /streaming/sessions/:roomId`, which previously returned the bare
`mapRowToStreamRoom` — the viewer's room screen reads the single GET, so the
whole enrichment block (host identity + verified + rating/tier + lot card) is now
projected there too. The provider-fallback path (no DB row) still returns the
raw provider stream — no host fields to claim.

## 3 — Lot postage estimate — **shipped (snapshot-frozen)**

A per-buyer postage figure is address-quoted at checkout
(`commerce_shipping_quotes`) — no honest absolute number exists at lot level.
What *is* honest is the payer posture, so the dock gets exactly that:

- **Migration 359** (`359_live_lot_snapshot_postage.sql` + `_down.sql`) adds
  `shipping_payer`, `shipping_method`, `postage_free_shipping` to
  `live_lot_snapshots` — the immutable schedule-time snapshot, so the line the
  dock renders survives a mid-show listing edit. `postage_free_shipping` is the
  seller's `users` switch, captured (not live-joined) to keep the snapshot
  immutable.
- The schedule route's listing lock now selects `shipping_payer`,
  `shipping_method` and joins `users` for `postage_free_shipping`
  (`FOR UPDATE OF l`), binding all three into the snapshot INSERT.
- **Projection rule** (shared by `mapSnapshotRow` and `mapCurrentLotRow`):
  `postagePayer` = the captured payer, `shippingMethod` = the captured method,
  `postageGbp` = `0` only when the seller covers postage
  (`shipping_payer='seller'` or `postage_free_shipping=true`); buyer-pays
  postage stays `NULL` — the checkout quote, never a fabricated estimate.
- Emitted on the lot-aggregate `snapshot` (`GET …/lots`, `POST …/lots`,
  `lot.scheduled`/`lot.opened` payloads) and on the pinned-lot projection
  (`GET /current-lot`, `live.bid.placed.lot`) — the two shapes the dock reads.
  Settled orders still write `postage_fee_gbp = 0` pending checkout
  (unchanged — the estimate is presentation, not pricing).

---

## Schema diffs

| Migration | Table | Change |
|---|---|---|
| 358 | `live_shopping_bids` | `+ max_bid_gbp NUMERIC(14,2)`, `+ is_proxy BOOL`, `+ is_auto BOOL`; `+ idx (lot_id, amount DESC) WHERE status='accepted'` |
| 359 | `live_lot_snapshots` | `+ shipping_payer TEXT`, `+ shipping_method TEXT`, `+ postage_free_shipping BOOL` |

Both applied to the live DB via `tsx src/db/migrate.ts` — `schema_migrations`
now records 358 and 359; `\d` verified. Rollback files follow convention.

## Response-contract diffs (additive only)

- `POST /streaming/sessions/:id/bids` body: `+ ceiling?: number` (≥ amount).
- Bid 201: `+ bid.maxBid`, `+ bid.isProxy`, `+ maxBidActive`, `+ isHighBidder`;
  new 409 `BUY_NOW_REVIEW_REQUIRED`; ZodError 400 on `ceiling < amount`.
- `live.bid.placed` payload: `+ bid.maxBid`, `+ bid.isProxy`,
  `+ leadingBidderId`, `+ defenceFired`, `+ outbidUserId`.
- Session payloads (list + single GET): `+ hostRating`, `+ hostReviewCount`,
  `+ hostTier`.
- Lot snapshot DTO + current-lot DTO: `+ postagePayer`, `+ shippingMethod`,
  `+ postageGbp`.
- `GET …/lots/:lotId` `highBid`: `+ maxBid`, `+ isProxy`, `+ isAuto`.

## Verification

- `npx tsc --noEmit` — **zero errors**.
- Focused node:test run — **69/69 pass** (liveLotTiming, streamingDiscovery,
  liveEngagementBuyNow, streamingHardening):
  - `proxy max-bid ceiling` ×7 — schema rejection, first-bid arm, takeover
    second-price (£55 + £60-armed incumbent → £56 defence → £61 advance, 3
    ledger rows, leader + high_bid_id + bid_count asserted), instant outbid
    (£80 incumbent holds at £61, `isHighBidder:false`,
    `maxBidActive:false`), same-bidder ceiling re-arm, buy-now bound,
    clientBidId replay echo.
  - `lot postage estimate` ×4 — seller-pays → `0`, free-shipping switch →
    `0`, buyer-pays → `NULL`, schedule-time snapshot freeze asserted on the
    INSERT.
  - Discovery tests extended — `hostRating`/`hostReviewCount`/`hostTier` on
    the list cards and the single-session room payload, null-absence honest.
- Adjacent engine suites — **56/56 pass** (sellerReachEnforcement,
  listingRiskEnforcement, bidTransaction, liveLotEgress).
- Live postgres: migrations applied; the three shipped SQL statements
  (enrichment, armed-ceiling read, snapshot postage projection) executed
  against the live schema — clean. `GET /streaming/sessions` → `200
  {ok:true,sessions:[]}` — **no seeded live sessions exist**, so an
  end-to-end HTTP exercise of a live room wasn't possible (the API container
  also runs the previous `dist` build — a rebuild/restart is needed for
  running-stack verification of these changes).

## Remaining gaps / notes for follow-up

- **Wave-37-E gap 3 (bidder handle) still open** — `live.bid.placed.bidderName`
  remains the user id; needs a username join or server-side mask. Deliberately
  out of this track's three-gap scope.
- **No outbid push on lots** — the event carries `outbidUserId`, but the live
  path doesn't queue a notification the way auctions do
  (`queueUserNotification` is already injected into `registerStreamingRoutes`;
  a `live_outbid` fan-out is a small follow-up).
- **Bid history endpoint** — there is no per-lot bid list route, so `is_auto`
  rows aren't surfaced anywhere yet; the ledger is audit-ready when one lands.
- **Re-arm floor** — a same-bidder re-bid still must clear `high_bid +
  increment` on the submitted `amount` (unchanged floor rule); eBay allows a
  ceiling-only raise without a higher visible bid. Worth a contract decision if
  the dock wants that affordance.
