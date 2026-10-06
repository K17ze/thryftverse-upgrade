# Re-review — auction proxy-bid FIX1 (2026-10-02)

Scope: verdict each finding from `adversarial-review-auctions.md` against the landed
fix (`fix-backend.diff` 1037 lines, `fix-mobile.diff` 349 lines) plus the landed
sources. Read-only; no edits made. Verified against the live files, not just the
diffs, because `auctionProxyBidding.ts` is untracked/new and absent from the diff.

Re-verification run: `node --import tsx --test` on
`auctionTransactionIntegrity.test.ts` + `auctionLifecycleClosure.test.ts` →
**120 pass / 0 fail** (landed code, not the report's claim).

---

## Verdicts

### C1 — winner tie-break unified to `amount_gbp DESC, id DESC` — **ADDRESSED**

All winner-determination reads now use the engine's rule:

- `backend/api/src/index.ts:37945` — in-tx leader read: `ORDER BY amount_gbp DESC, id DESC`
  (also now selects `max_bid_gbp` so `previousTopCeilingGbp` =
  `COALESCE(max_bid_gbp, amount_gbp)` of the top row — the armed ceiling).
- `backend/api/src/index.ts:38940` — `viewer_max_bid_gbp` subquery: `id DESC`.
- `backend/api/src/index.ts:39018` — detail `bidActivity`:
  `amount_gbp DESC, created_at ASC, id DESC` — `id DESC` added as final tiebreak
  (also resolves M1). `created_at ASC` can never disagree with the winner rule:
  same-amount rows only ever arise inside one proxy-resolution transaction and
  therefore share `created_at` (a second tx at the same amount is rejected by the
  `current_bid + inc` minimum gate), so `id DESC` decides every real tie.
- `backend/api/src/workers/handlers/auctionSweepHandler.ts:306` — expiry→winner.
- `backend/api/src/workers/handlers/auctionSweepHandler.ts:109` —
  `advanceSecondChanceOffer` next-bidder read.
- `backend/api/src/routes/auctions.ts:1962` — accept-highest-bid.
- `backend/api/src/lib/n1QueryFixes.ts:142` — `batchLoadTopBidsByAuction`
  DISTINCT ON ordering.
- Covered by `auction_bids_auction_amount_idx (auction_id, amount_gbp DESC, id DESC)`
  (migration 342). The exact-tie scenario from the review (incumbent ceiling £51
  vs challenger £51 max £51) now crowns the incumbent's newer defence row at
  settlement — matching the live read the user saw.

### C2 — MyBidsScreen collapses ledger rows per auction.id — **ADDRESSED** (client-side minimum)

- `frontend/src/screens/MyBidsScreen.tsx:82–105` — `collapseToOneRowPerAuction` +
  `isNewerTopBidRow` are an exact mirror of `web/src/lib/hooks/auction-queries.ts:658–672`
  (highest `amountGbp`, tie → latest `createdAt`).
- `:211` — collapse before `bidToActivity` on every non-watch page; `:213` —
  re-collapse on cursor merge (`[...prev, ...mapped]` keyed `i.auctionId`), so a
  sibling row arriving on a later page resolves to the same winner. Keys are
  consistent (`b.auction.id` === `b.auctionId` === `row.auction_id`; merge key
  `ActivityItem.auctionId` maps from it). Map insertion order keeps each kept
  row at its first-seen position — no reordering glitch.
- The 'active' filter's dual parallel fetch (which replayed leading's cursor
  against the outbid query) is replaced by a single `getMyAuctionBids(status)`
  call — backend `index.ts:39520–39523` filters `active → leading|outbid`
  post-page, and one query keeps one honest cursor. `getMyAuctionBids` accepts
  'active' (marketApi.ts:1192).
- `bidState` lands correctly: the kept highest-amount row is the one whose
  `myBid >= current_bid` computes 'leading' server-side (`index.ts:39492`).
- Residual (documented, acknowledged): the endpoint still ships raw ledger rows;
  collapse is client-side. Cursor counts raw rows → sparse pages possible
  (pre-existing). Server-side collapse remains the cleaner fix but the client
  mirror matches web exactly.

### I1 — instant-outbid defence = min(incumbentCeiling, challengerCeiling + inc) — **ADDRESSED**

- `backend/api/src/lib/auctionProxyBidding.ts:167` —
  `defenceAmount = roundTo(Math.min(topCeiling, ceiling + increment), 2)` where
  `ceiling = Math.max(input.maxBidGbp ?? amountGbp, amountGbp)` (:68) — the
  challenger's ARMED ceiling, clamped ≥ `amountGbp` so bad input can't invert
  ledger order.
- Concrete case verified by test and re-run: 60 max 90 vs incumbent ceiling 100
  → defence 91 (was 61); cap test 99.50 + 1 → 100; exact tie 51/51 → 51 with the
  incumbent's newer row leading (consistent with C1).
- The losing challenger's own row still records their `maxBidGbp` — a dead
  ceiling by design (only the top row's ceiling is armed); no re-arm path exists
  (second-chance prices `next.amount_gbp`, never re-arms a max).

### I2 — same-bidder ceiling = explicit maxBidGbp verbatim, else max(prevCeiling, amount) — **ADDRESSED** (ceiling semantics; self-raise residual documented)

- `auctionProxyBidding.ts:94–112` — `armedCeiling = explicit ? max(maxBid, amount)
  : max(topCeilingGbp ?? amount, amount)`; `isProxy = maxBid !== null ||
  armedCeiling > amount`; row carries `armedCeiling` when proxy.
- Explicit disarm honored: armed 100, re-bid 61 with `maxBidGbp: 80` → row
  carries 80 (test `leader explicit lower maxBidGbp is honoured`). Omission
  carries 100 forward on the new top row so the next challenger must still beat
  it. Prior-plain leader staying plain verified (`topCeiling=50` → `maxBidGbp`
  null, `isProxy` false). CHECK `max >= amount` holds on every branch.
- POST /bids response now echoes `proxyPlan.rows[0].isProxy`/`maxBidGbp`
  (`index.ts:38200-38207` analogue at both return sites) — a carry-over-armed
  plain re-bid no longer reports `isProxy:false`.
- Residual (out of mandated scope, disclosed in fix1-backend-report.md §2): the
  leader's re-bid still lands `current_bid_gbp = amountGbp` — the public price
  still self-raises (eBay max-bump keeps price). This half of review-I2 is a
  recorded product decision, not a missed fix.

### I3 — mobile patch = `currentBidGbp ?? amountGbp`, typeof-guarded — **ADDRESSED**

- `useAuctionDetail.ts:70–88` — `AuctionBidCreatedPayload` declares
  `currentBidGbp?: number`, `bidId?`, `auctionSequence?` (all optional for
  pre-proxy envelopes); stale "`amountGbp` is the new top bid" comment rewritten.
- `:334` — patch writes `payload.currentBidGbp ?? payload.amountGbp`, matching
  the publish site (`index.ts:38218`) and web's preference order.
- `typeof payload.auctionId === 'string'` guards both the drop-check (:302) and
  the in-patch id match (:325) — a malformed frame can't throw on
  `.toLowerCase()`; non-string `auctionId` on an already-scoped topic is treated
  as this auction (same as web).
- Bonus latent repair: the subscription grammar was corrected to
  `auction:${id.trim().toLowerCase()}` + `'auction.bid.created'` (:207–208).
  Verified against `index.ts:38207–38208` and `normalizeTopic` (lowercase only)
  — the previous `auction.{id}`/`bid.created` pair matched nothing on the wire,
  i.e. the old handler was dead code and this fix is what actually activates it.

### I4 — gap detection on envelope seq — **ADDRESSED**

- `useAuctionDetail.ts:205` — `lastBidEventSeqRef = {topic, seq}` reads
  `bidEvent.seq`/`bidEvent.topic` — the `RealtimeEnvelope` per-topic event
  counter (`seq: true` at publish, `RealtimeClient.lastSeenSeq` domain) —
  contiguous per event, immune to multi-row resolutions.
- `payload.auctionSequence` no longer feeds gap logic; it only patches
  `auction.auctionSequence` on the object (:337).
- The baseline sync effect that reset the watermark from
  `auction.auctionSequence` is deleted; no `lastAuctionSequenceRef` remnants
  (grep-confirmed — no unused or racy reference survives).
- Off-by-one correct: first event records the watermark with no gap;
  `seq > last.seq + 1` is the only gap trigger; `seq == last+1` contiguous →
  patch; `seq <= last` (replay/dupe) tolerated; topic-keyed so a remount to a
  different auction can't cross counters; `seq` absent → patch unconditionally.

### I5 — dirty-flag → exactly one trailing fetchDetail — **ADDRESSED**

- `useAuctionDetail.ts:233` `bidEventPendingRef`, set at :342–344 when an event
  lands while `isFetchingRef.current`; cleared in `fetchDetail`'s `finally`
  (:275–278) which fires exactly one `fetchDetailRef.current()`.
- Correctness under the early-return: `fetchDetail` bails *before* try/finally
  when `isFetchingRef` is set, so the flag is owned by the in-flight call's
  `finally` — cannot be orphaned. Flag clears before the trailing call, so a
  new event during the trailing fetch re-arms rather than chains — the fetch
  count is bounded by dirty windows, not event count.
- `fetchDetailRef` is a latest-closure ref assigned in render (:281) — the
  trailing call always uses the current `auctionId` even if the callback's
  identity changed mid-flight.
- The stale-response stomp is narrowed to one network round-trip (trailing
  fetch) instead of the next 10s poll — matching the review's prescribed fix.

---

## New issues introduced by the fix diffs

**No new Critical or Important defects found.** Minors only:

- **N1 (Minor, docs) — `backend/api/src/docs/AUTHORITATIVE_BOUNDARIES.md:67` and
  `:269`** still document the pre-fix winner rule
  `ORDER BY amount_gbp DESC, created_at ASC, id ASC` as the authoritative
  ordering — the doc now contradicts the code it claims to canonize. One-line
  doc fix.
- **N2 (Minor, cosmetic) — `index.ts:38215` emits `auctionSequence` = rows[0]'s
  seq** (review M3 residual), and the mobile patch (:337) writes it into
  `auction.auctionSequence` — a multi-row resolution can regress the field vs
  the detail read's `MAX`. Inert: nothing on mobile consumes
  `auction.auctionSequence` now that the baseline effect is gone. Emitting the
  LAST row's seq would keep one coherent counter.
- **N3 (Minor, residual simplification) — takeover-branch defence row**
  (`auctionProxyBidding.ts:126`) is still `min(topCeiling, amount + inc)` rather
  than challenger-ceiling-driven. Winner and final price are identical either
  way (the challenger's own proxy covers the gap via the advance row);
  ledger-cosmetic only. Disclosed by the fixer as a deliberate residual —
  confirmed it cannot invert row ordering (`defence > amount`, `leadPrice >
  defence`, so `id DESC` still picks the challenger).
- **N4 (Minor, parity) — mobile `MarketAuctionBid` (marketApi.ts:211–217) lacks
  `isProxy`/`maxBidGbp` and `AuctionBidActivity` (:77–84) lacks `isAuto`** while
  the backend now emits both (`index.ts:37685`, `:39135`, POST response
  `:38200–38207`/`38316`); `AuctionDetail` also lacks `viewerMaxBidGbp`
  (`index.ts:39109` emits it). Wire data arrives but is untyped/dropped —
  "Automatic" ledger tags and "automatic bidding up to £X" can't render on
  mobile. Extends review M10; contract-typing follow-up.
- **N5 (Minor, style) — `fetchDetailRef.current = fetchDetail` assigned during
  render** (useAuctionDetail.ts:281) rather than in an effect — the standard
  latest-ref pattern executed in the render phase; an uncommitted render could
  leave a stale closure, but the captured `auctionId` is prop-stable, so impact
  is nil in practice.
- **N6 (Minor, load) — every bid event now triggers `fetchDetail()`
  unconditionally** (:345), not just on gaps — intended (payload lacks ledger
  rows/viewer state), bounded by the isFetching guard + single trailing fetch.
- **Non-issue confirmed — interleaved event types on `auction:{id}`**: envelope
  seq is per-topic across ALL types (`auction.settled`, `cancelled`,
  `awaiting_payment`, `buy_now.completed`, `reserve_not_met`,
  `payment_expired`, `second_chance_offered` share the counter with
  `bid.created` — index.ts:31990/38737, routes/auctions.ts:486/713/1778/1985,
  auctionSweepHandler.ts:139/202/338/405), and `useRealtimeEvent` type-filters.
  A non-bid event between two bids would trip a false gap — but every such type
  is terminal/lifecycle, after which no further `bid.created` can arrive on that
  auction, so the path is unreachable; and wholesale resync is the correct
  response to a lifecycle event anyway.

Checks explicitly cleared: takeover/tie row ordering (no `id DESC` inversion);
CHECK `max_bid_gbp >= amount_gbp` on every generated row (clamped ceilings +
explicit-disarm `80 ≥ 61`); leader carry-over through an auto-advance-armed
ceiling; `committedGbp` (ceiling) now bounds eligibility/AML/Buy-Now checks
consistently; no new N+1 (the `viewer_max_bid_gbp` subquery is single-row and
index-covered); idempotent `responseBody` and the live response both echo the
stored row's `isProxy`/`maxBidGbp`; request hash includes `maxBidGbp`.

## Verdict: **ALL ADDRESSED**

C1, C2, I1, I2 (ceiling semantics), I3, I4, I5 all land correctly with matching
tests green (120/0). Open items are N1–N6 (all Minor), plus two documented
residuals carried by disclosure: leader re-bid still self-raises the public
price (I2 second half), and `/users/me/auction-bids` still ships uncollapsed
ledger rows server-side (C2's source-of-truth repair remains available).
