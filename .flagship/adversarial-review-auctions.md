# Adversarial review — auction proxy-bidding campaign (2026-10-02)

Scope: `auctionProxyBidding.ts` + bid-route wiring, migration 342, mobile realtime/MyBids/store changes, web realtime hook + hub + detail surface. Diffs reviewed in full; surrounding code traced (index.ts ~37709–38348, routes/auctions.ts accept-highest-bid, workers/handlers/auctionSweepHandler.ts, chat-realtime.ts, useAuctionDetail.ts, auction-queries.ts).

The mandate was to disprove quality. The engine's second-price *advance* math is right and idempotency/locking are solid, but the change set ships a winner-misattribution bug on ties, two real eBay-parity deviations, and a mobile my-bids duplication regression.

---

## Critical

### C1. Exact-tie settlements pick the wrong winner — engine and sweeps disagree on tie order
- `backend/api/src/index.ts:37945` — top-row read inside the bid tx: `ORDER BY amount_gbp DESC, id DESC` (newest row at a tied amount is the leader).
- `backend/api/src/index.ts:38935` — detail's `viewer_max_bid_gbp` subquery: same `id DESC` rule. Consistent with the engine.
- `backend/api/src/workers/handlers/auctionSweepHandler.ts:299` (expiry→winner), `:105` (second chance), `backend/api/src/routes/auctions.ts:1960` (accept-highest-bid): `ORDER BY amount_gbp DESC, created_at ASC, id ASC` — **earliest** row wins.
- Why it's wrong: on an exact tie — challenger submits precisely the incumbent's armed ceiling (e.g. incumbent ceiling £51, challenger bids £51 max £51; `auctionProxyBidding.ts` → `defenceAmount = min(51, 52) = 51`) — both rows sit at £51 in the same transaction (same `created_at`). Live semantics: the incumbent's *newer* defence row is on top — incumbent leads, challenger gets the "you've been outbid" push. At settlement the sweeps order `id ASC` and crown the **challenger's earlier row** — the user who was told they lost wins the auction and is charged; the user shown as leading loses. `winner_bid_id`/`winner_bidder_id` misattribution is a financial-correctness defect, not a display bug.
- Fix: settle on the same key the engine uses — `ORDER BY amount_gbp DESC, id DESC` — in all three sites, or persist `auctions.leading_bid_id` at resolution time so settlement never re-derives leadership. Note `auction_sequence` (MAX+1 per row under the row lock) is an even better tiebreak than `id` if you want ordering immune to BIGSERIAL gaps.

### C2. Mobile My Bids duplicates/contradicts rows for every proxy winner
- `backend/api/src/index.ts:39410–39526` (`GET /users/me/auction-bids`): returns one row per `auction_bids` row, `is_auto` is **not** selected, no per-auction collapse.
- `frontend/src/screens/MyBidsScreen.tsx:178` — `result.items.map(bidToActivity)`, straight through.
- Why it's wrong: a proxy bid that auto-advances writes ≥2 rows for the same bidder (submitted £60 + auto-advance £101). My Bids now renders the same auction twice — the £60 row classified `outbid` (`60 < current_bid 101`) directly above/below the £101 row classified `leading`. Won/lost tabs double-list too. Cursor counts raw rows, so 'active' pages can also come back sparse/empty while `nextCursor` exists. Web dedupes (`auction-queries.ts:658–672` keeps the highest row per auction); mobile regressed. Any user who turns on "Set maximum bid" hits this on their first defended takeover.
- Fix: collapse to one row per auction server-side (keep the top row; expose `isAuto`/`maxBidGbp` so clients can say "automatic bidding to £X") — or replicate the web dedupe client-side at minimum. Prefer server-side: it's the source of truth and also fixes `bidState` being computed on a dead row.

---

## Important

### I1. A challenger's max never fights — instant-outbid price is not second-price
- `backend/api/src/lib/auctionProxyBidding.ts` (`ceiling <= topCeiling` branch): defence lands at `min(topCeiling, amountGbp + inc)`, ignoring the challenger's ceiling.
- eBay semantics: both proxies fight until one ceiling dies — incumbent would pay `min(topCeiling, challengerCeiling + inc)`. Here incumbent pays `submitted + inc` only. Concrete: incumbent ceiling £100, challenger bids £60 max £90 → engine settles £61, eBay settles £91. Sellers are systematically underpaid and the ledger understates willingness-to-pay by up to the challenger's max minus one increment.
- The code comments claim this is deliberate ("a challenger's max does not auto-fight once beaten"), so it may be an accepted simplification — but it is marketed as "eBay-faithful second-price" and it isn't. Either fix the ladder (challenger proxy steps until `ceiling` is beaten, incumbent defence at `min(topCeil, ceiling + inc)` after the climb) or get an explicit product sign-off on the deviation. Flagged Important not Critical because it's self-consistent and was documented — but it's the largest economic deviation in the set.

### I2. Leader re-bid self-raises the public price (and can silently disarm a bigger ceiling)
- `auctionProxyBidding.ts` `topBidderId === bidderId` branch + `index.ts:37955` minimum gate: the standing leader's re-bid must be ≥ `current_bid + inc` and lands at `amountGbp`, which becomes `current_bid_gbp`. A leader who only wants to raise their max (eBay: max-bid bump, price unmoved) is forced to outbid *themselves* and pays the higher figure if uncontested. A plain re-bid (no `maxBidGbp`) also *disarms* a larger armed ceiling — the new top row's `COALESCE(max, amount)` drops to the bid amount.
- Fix: in the leader branch, keep `currentBidGbp` at the prior resolved price and treat `maxBidGbp` as a ceiling update (max of old/new, or at least never lower it without an explicit "reduce" intent).

### I3. Mobile realtime patch writes the wrong price on every proxy event
- `frontend/src/hooks/useAuctionDetail.ts:279` — patch sets `currentBidGbp: payload.amountGbp`. The backend now emits `currentBidGbp` (post-resolution, `index.ts:38215`); `amountGbp` is the challenger's raw entry — *below* the true top whenever a defence/advance fired. The `AuctionBidCreatedPayload` interface (line 67–79) doesn't even declare `currentBidGbp`, and its doc comment ("`amountGbp` is the new top bid") is stale. So the instant patch is wrong in exactly the scenario the feature exists for, and `bidCount` jumps while price doesn't move.
- Also: `payload.auctionId.toLowerCase()` (line 261) throws on a malformed frame — the web hook guards `typeof payload.auctionId === 'string'`; add the same guard.
- Fix: declare `currentBidGbp?: number` on the payload type and prefer it (`payload.currentBidGbp ?? payload.amountGbp`).

### I4. Mobile gap detection uses the row counter as an event counter → false gaps during proxy wars
- `useAuctionDetail.ts:266` — `seq = payload.auctionSequence ?? bidEvent?.seq`. `auctionSequence` is a **per-ledger-row** counter (trigger `assign_auction_bid_sequence`, migration 197); the event emits *rows[0]*'s seq. A 3-row resolution burns 3 seqs, so the next bid's row-0 seq differs by >1 → `missedEvents` → patch skipped + fetch. Worse, the baseline alternates: events set `lastAuctionSequenceRef` to a row-0 seq while the detail sync effect (line 361–365) resets it to `MAX(auction_sequence)`. During a proxy battle every event after the first looks gapped — the optimistic patch is dead code exactly when bids are flying.
- Fix: the envelope `seq` (`bidEvent.seq`) is the per-topic per-EVENT counter and is contiguous — use it for gap detection; use `auctionSequence` only for ledger reconciliation. (Or emit the *last* row's `auction_sequence` so the counter the client tracks is the one the detail read returns.)

### I5. In-flight stale fetch can stomp the mobile SSE patch
- `useAuctionDetail.ts:217–247,287` — the event handler calls `void fetchDetail()`, which early-returns `null` when `isFetchingRef.current` is set. If that in-flight request hit the server before the bid committed, its resolution calls `setAuction(stale)` *after* the patch — price visibly regresses until the next 10s poll. The web path is safer because `invalidateQueries` refetches with `cancelRefetch` (aborting the stale in-flight read).
- Fix: on a bid event, don't rely on the guard — queue a trailing refetch (e.g. `finally → if (pendingBidEvent) fetchDetail()`) or let the event bump a generation counter the in-flight fetch checks before `setAuction`.

### I6. Settlement/second-chance accept the `is_auto` rows of the flaked winner — partially OK, but second-chance price uses a raw row
- `auctionSweepHandler.ts:95–131`: `NOT (bidder_id = ANY(declined))` excludes by bidder, but the next-best *row* can be an auto-advance row of a bidder whose *human* commitment was lower — the offer prices `next.amount_gbp` (the auto amount). That's actually the winner's committed price under second-price semantics, so it's defensible — worth a comment, not a change. Related: reserve interaction — a proxy ceiling ≥ reserve with a resolved price < reserve ends `reserve_not_met`; eBay auto-raises a max-bid to meet reserve when max ≥ reserve at placement. If reserve parity matters, snap `current_bid` to reserve when the winner's ceiling covers it. (Minor-to-Important judgement call — recorded here so it's a decision, not an accident.)

---

## Minor

- **M1.** `index.ts:39013` detail `bidActivity` orders `amount_gbp DESC, created_at ASC` with no `id` tiebreak — same-tx tied rows (identical `created_at`) are nondeterministic; the web "Top bid" badge and `topBidderName` (`AuctionClient.tsx:131`, `createdAt` DESC tiebreak on identical timestamps → unstable) can mark the losing tied row. Add `id DESC`.
- **M2.** Board keyset cursor on mutable `ends_at` (`index.ts:37197`): an anti-sniping extension mid-pagination moves a row's key forward — it can re-appear on a later page (dup) since `ends_at > cursor` still holds. Acceptable but known-incomplete.
- **M3.** `POST /bids` emits `auctionSequence` = rows[0].seq while `GET /auctions/:id` reports `MAX` — part of I4; emit last-row seq for a single coherent counter.
- **M4.** `useMyBids` (web) dropped the board fetch, so `skew` resolves 0 in live mode — "ends in Xh" labels now run on device clock. Native probed `listAuctions?limit=1` for `serverNow`; web just accepts drift. The comment owns it, but `/users/me/auction-bids` not stamping `serverNow` is the real gap — one-line fix server-side beats two client workarounds.
- **M5.** `MyBidsScreen` `syncServerClock` fires an extra `listAuctions(limit=1)` on every first-page fetch (filter change, pull-refresh, focus refetch) — works, mildly wasteful. Fine to keep; the `serverNow` gap in `/users/me/auction-bids` (M4) is the honest fix.
- **M6.** `BidComposer.tsx` — toggling "Set maximum bid" and leaving the input empty silently submits a **plain** bid (`maxBid` → `undefined`), no warning the ceiling was dropped. Either require the field when armed or show "no maximum set" copy.
- **M7.** `SearchResultsContainer.tsx` (~diff line 1438): the sentinel wrapper renders on `hasNextPage` (primary query) while `resultsSentinelRef`/`loadMoreResults` use the *surface* (`isRelaxed`-aware) pagination state — when relaxed results are shown and the primary query still has a page, the sentinel chrome can render while wired to a different query's paging. Harmless in practice (primary is usually exhausted when relaxed), still inconsistent.
- **M8.** `useRealtimeEvent`-dispatched envelopes can batch in one render — if two `bid.created` events land in one tick, only the last is processed, and its seq jumps the baseline (self-heals via `fetchDetail`, so: cosmetic).
- **M9.** `auctionLifecycleClosure.test.ts` keeps a *local mirror* `resolveProxyBid` while `auctionTransactionIntegrity.test.ts` imports the real `resolveProxyBidPlan` — two sources of truth for the same semantics; the mirror will rot. Merge onto the real resolver or delete it.
- **M10.** `isFetchingRef` + `getAuthoritativeSnapshot` path in `BidSheet` — fine. But `marketApi.AuctionDetail` has no `viewerMaxBidGbp`; mobile can't echo the armed ceiling ("automatic bidding up to £X") the way web does (`viewerProxyMax` + detail read). Parity gap.
- **M11.** Fixture `fixtureBoardPage` uses an offset cursor vs live keyset — fine for static fixtures; just don't let it leak the impression that offset paging is the wire grammar.

## What checked out clean
- Proxy advance math: `leadPrice = min(ceiling, max(amount, topCeil + inc))` — correct second-price on takeover including the 59.50→60.50 squeeze case; CHECK constraint `max_bid_gbp >= amount_gbp` holds on every generated row (defence ≤ ceiling, advance ≤ ceiling, own row validated `maxBid ≥ amount`).
- Idempotency: claim inside the tx before mutation; ON CONFLICT serializes concurrent dupes; same-hash replay short-circuits before the proxy contest — a replayed bid cannot re-run resolution. `maxBidGbp` in the request hash correctly distinguishes payloads.
- Concurrency: `FOR UPDATE OF a` serializes bids per auction; top-row read post-lock; `id DESC` tiebreak fixes the same-`created_at` ambiguity that existed pre-change.
- Increment floor `max(increment, 0.01)`, 2dp `roundTo` everywhere — no float drift paths found.
- Web realtime: single multiplexed stream, per-topic seq watermark → `resyncTopic`, pending-resync across deliberate reconnects, StrictMode-safe 150ms debounce, topic normalization matches server `normalizeTopic()` — solid.
- `auctionRuntime`/`placeAuctionBid`/`buyNowAuction`/`settleExpiredAuctions`/`AuctionStickyBidDock` — zero remaining references; store removal is complete.
- Web hub: filter state lives in the query key (re-key = fresh pages, no stale accumulation), facet dimensions ignore their own constraint consistently live+fixture, rail error-swallow doesn't propagate to listings, dock layering (`z-sticky` < `z-modal`, above 68px MobileTabBar on <md) matches `PdpBuyDock` grammar, no new chrome primitives invented.
- Outbid notification now targets `proxyPlan.outbidUserId` — instant-outbid challengers get the push, correctly.

## Verdict: **FIX-FIRST**
C1 (wrong winner on ties) and C2 (mobile My Bids duplication) must land before this ships — C1 especially is a financial misattribution path reachable with ordinary round-number bids. I1 needs an explicit product decision (it's a real economic deviation from the advertised second-price engine). I2–I5 are correctness repairs that are small diffs. Everything else is polish.
