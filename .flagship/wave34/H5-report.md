# Wave 34 — H-5 report: backend contract gaps behind the mobile live honest-stubs

**Scope:** `.flagship/wave33/H-report.md` track H-5 — ship the backend contracts that
`frontend/src/services/liveShoppingApi.ts` stubs (`likeStream`, `buyNowDuringStream`,
pinned chat). Backend only; no frontend edits (mobile wiring lands in H-6). No commit.

**Verdict: all three items shipped as real contracts.** Buy-now needed a migration (357)
because `live_lots` had no price-fixed column — it now does, and the purchase path runs
through the *same* order machinery as lot settlement (extracted, not duplicated). No
fakes anywhere: every emit lands on `live.session:{sessionId}`, the topic mobile
viewers already subscribe (`realtimeAuthorization.ts:91-111` allows it for any
authenticated user while the session is live/ending).

---

## 1. Live likes / reactions — **SHIPPED**

| Surface | Contract |
|---|---|
| Route | `POST /streaming/sessions/:sessionId/like` → `{ ok:true, totalLikes }` |
| Gates | `STREAM_NOT_FOUND` (404 throw) · `STREAM_NOT_LIVE` 409 unless `live`/`ending` (same gate as chat) · `LIVE_LIKE_RATE_LIMITED` 429 |
| Rate limit | Per-viewer in-memory token bucket keyed `{sessionId}:{userId}` — capacity 15 burst, 4/sec sustained refill (`streaming.ts` "Stream likes" block, mirrors the creatorAnalytics bucket convention). Bounded map (50k keys, hourly-idle sweep). |
| Aggregate | `live_shopping_sessions.like_count BIGINT NOT NULL DEFAULT 0` (migration 357). Atomic `UPDATE … SET like_count = like_count + 1 RETURNING like_count` — no read-modify-write. |
| Realtime | `live.like` on `live.session:{id}`, payload `{ sessionId, totalLikes }`, `seq:true, version:1` — identical broadcast mechanism to bids/chat. |
| Projection | `likeCount` added to the session DTO (`mapRowToStreamRoom`); present on `GET /sessions/:roomId` and DB-backed rows of `GET /sessions`. Provider-only rows (no DB row) omit the field — honest absence, not a fake 0. Pre-357 schema degrades to 0 via `?? 0` on `SELECT *`. |

**Honest scope note:** hearts are an aggregate engagement signal — no per-user like
ledger, no dedupe, no "who liked". Repeated taps count (bounded by the bucket). If a
who-liked surface is ever wanted it needs a ledger table; deliberately not built.

**Mobile wiring needed (H-6):** `likeStream` → POST; `backendToStreamEventType` needs
`'live.like' → 'like'` so `subscribeToLikes` receives `{ totalLikes }`.

## 2. Buy-now during stream — **SHIPPED (real, not bolted-on)**

The schema did **not** carry a buy-now price — `live_lots` (migration 188) had
start/reserve/min-increment only. Rather than fake it, migration 357 adds
`buy_now_price_minor BIGINT CHECK (IS NULL OR > 0)` — `NULL` = auction-only.

| Surface | Contract |
|---|---|
| Schedule | `POST /lots` accepts `buyNowPriceMinor` (int ≥1, optional); persisted; in `lot.scheduled` payload. |
| Lot DTO | `buyNowPriceMinor` on `mapLotRow` (null-safe for pre-357 `SELECT *`). |
| Current-lot projection | `buyNowPriceMinor` joined through `fetchCurrentLotRow` → `mapCurrentLotRow` — viewers see it on `GET /current-lot`, `live.current_lot.update`, and bid responses. Mobile maps `buyNowPrice = buyNowPriceMinor/100` (H-6). |
| Purchase | `POST /streaming/sessions/:sessionId/lots/:lotId/buy-now` → 201 `{ ok:true, idempotent:false, lot, order, checkout:{reservationId, expiresAt, quoteVersion, quoteHash} }`. Idempotent replay (sold + winner = caller + order exists) returns `{ ok:true, idempotent:true, lot, order }` — mirrors the clientBidId replay semantics on bids. |
| Gates (under `FOR UPDATE OF l`, one tx) | `STREAM_NOT_LIVE` 409 · `LOT_NOT_FOUND` 404-throw · `LOT_SOLD` 409 (other buyer) · `LOT_NOT_PURCHASABLE` 409 (terminal status) · `BUY_NOW_NOT_AVAILABLE` 409 (no price set, or high bid ≥ buy-now — auction outran the fixed price) · `LOT_PURCHASE_WINDOW_CLOSED` 409 (deadline authoritative, same rule as bids) · `SELLER_RESTRICTED` 403 (snapshot seller self-buy) · `LISTING_NOT_BIDDABLE` 409 |
| Order machinery | **Shared extraction** — `createLiveLotCheckoutOrder()` now contains the settle route's exact block: listing lock → expired-reservation reconcile (incl. `blocked_in_flight` / `already_terminal`) → status gate → `getSellerReach` suspended gate → conflicting-reservation gate → `orders` insert (`'created'`, `lot-settle:{lotId}` idempotency key, quote hash/snapshot with `source:'live_lot_buy_now'| 'live_lot_settlement'`) → `listing_checkout_reservations` (`source 'live_lot'`) → `listings` pause with `checkout_reservation` provenance → `live_lots.order_id` link → `lot.settlement_started`/`lot.order_created` events. The settle route now calls it with `priceMinor = high_bid_minor` — zero behaviour change. |
| Sold transition | `status='sold', winner_id=buyer, high_bid_minor=buy_now_price_minor, high_bidder_id=buyer, high_bid_id=NULL, closed_at=NOW()` — high-bid fields reflect the committed price so the end-stream `SUM(high_bid_minor)` sales tally stays truthful; no synthetic bid row is fabricated. `lot.closed`/`lot.sold` events carry `closeReason:'buy_now'`/`trigger:'buy_now'`. |
| Realtime | `lot.closed` + `lot.sold` + `lot.settlement_started` + `lot.order_created` on the session topic — the vocabulary viewers already map to `lot_update`. Pinned-lot projection (`current_price`, `high_bidder_id`) updated in-tx so the on-screen card stays honest. |
| Post-commit | `stopLotClipEgress` (hammer = clip boundary), `order_placed` commerce card (+ `order_cancelled` for a reconciled stale reservation). |

**Still missing by design (documented, not faked):**
- Buy-now price is set at lot *schedule* time only — no mid-show price edit route (H-7 territory alongside per-lot reserve/duration controls).
- Single-quantity semantics (one listing = one purchase) — no multi-buy inventory.
- Buyer payment/shipping finalisation is the existing order machinery (`'created'` order + 30-min reservation + `/payments/intents`); refund/cancel is existing order lifecycle.
- Design choice: bids below buy-now do not remove the BIN option — the buyer outright-commits at the fixed price (Whatnot grammar). eBay-style "BIN dies on first bid" is a policy flag away if wanted.

**Mobile wiring needed (H-6):** `buyNowPriceMinor → buyNowPrice` in
`mapBackendCurrentLot`; `buyNowDuringStream` → POST buy-now route (`ok→success`,
`order`/`checkout` for the Checkout hand-off).

## 3. Pinned chat message — **SHIPPED (cheap, chat model supports it)**

The pin is a session-metadata *reference* — `live_shopping_sessions.metadata.pinnedMessage
= {messageId, pinnedAt, pinnedBy}` — the same JSONB convention as `viewerModeration`. No
migration; pin/unpin writes are O(1) `jsonb_set`/`#-`.

| Surface | Contract |
|---|---|
| Set | `PUT /streaming/sessions/:sessionId/chat/pinned` body `{messageId}` → `{ ok:true, pinnedMessage }`. Host/admin only (`FORBIDDEN` 403) · `STREAM_CHAT_MESSAGE_NOT_FOUND` 404 · `STREAM_CHAT_MESSAGE_NOT_PINNABLE` 409 for non-`visible` targets |
| Clear | `DELETE /streaming/sessions/:sessionId/chat/pinned` → `{ ok:true, pinnedMessage:null }`; emits `live.chat.unpinned` with prior `messageId` (null when nothing pinned — converge anyway) |
| Realtime | `live.chat.pinned` `{sessionId, message:<mapped chat row>}` / `live.chat.unpinned` `{sessionId, messageId}` |
| Read | `GET /streaming/sessions/:sessionId/chat` now returns `{ ok, messages, pinnedMessage }` — resolved through the same `moderation_state='visible'` predicate, so a message quarantined *after* pinning reads back `null` instead of surfacing unreviewed content. |

**Mobile wiring needed (H-6):** map `'live.chat.pinned'`/`'live.chat.unpinned'` in
`backendToStreamEventType`; render `pinnedMessage` from the chat fetch.

## Migration

- `357_live_engagement_buy_now.sql` / `_down.sql` — `live_shopping_sessions.like_count`,
  `live_lots.buy_now_price_minor`. Follows the `NNN_name[_down].sql` convention;
  idempotent `IF NOT EXISTS`. Consistent with codebase convention, routes assume the
  migration is applied for *writes* (like increment, schedule insert); *reads* degrade
  gracefully (`?? 0` / null-safe mapping).

## Test evidence

New: `backend/api/src/__tests__/liveEngagementBuyNow.test.ts` — **15 tests, all pass**
(`tsx --test --test-force-exit`, capturing-realtime + orderChatCards loader stubs,
mock Fastify/pg per `streamingHardening.test.ts` convention):

- Likes: atomic increment + `live.like` emit w/ total; `STREAM_NOT_LIVE`; per-viewer
  429 isolation; `likeCount` on session DTO.
- Pin: host pin emits `live.chat.pinned` w/ resolved message + metadata write; 403/404/
  409 matrix; unpin emits `live.chat.unpinned`; `GET /chat` `pinnedMessage` resolves
  and hides post-quarantine.
- Buy-now: full happy path — sold transition, order insert (`'created'`, subtotal =
  buy-now price), reservation row, pause provenance, all four lot events, all four
  realtime emits; every gate (not-live, auction-only, sold, self-buy, deadline,
  high-bid overtake); idempotent replay inserts no second order; schedule persistence;
  projection `buyNowPriceMinor`.

Regression: `streamingHardening` + `streamingDiscovery` + `liveLotTiming` + `bidTransaction`
+ `liveLotEgress` — **66 tests, all pass**. `npx tsc --noEmit` — **clean**.

## Files touched

- `backend/api/src/db/migrations/357_live_engagement_buy_now.sql` (+ `_down.sql`) — new
- `backend/api/src/routes/streaming.ts` — like route + bucket, pin/unpin routes,
  `pinnedMessage` on chat GET, `likeCount`/`buyNowPriceMinor` on DTOs
- `backend/api/src/routes/liveLotEngine.ts` — `buyNowPriceMinor` schedule/DTO, shared
  `createLiveLotCheckoutOrder` extraction (settle now calls it), buy-now route
- `backend/api/src/__tests__/liveEngagementBuyNow.test.ts` — new

Note: `backend/api/src/routes/feed.ts` shows a pre-existing local modification — not
part of this change. Nothing committed.
