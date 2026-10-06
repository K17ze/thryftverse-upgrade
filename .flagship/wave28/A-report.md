# W28-A — VideoReceipt completion report

**Status: COMPLETE (scoped to real infra)** — the recording seam that exists today (whole-show `live_shopping_sessions.recording_url`, persisted by the LiveKit `egress_ended` webhook) is wired order→lot→segment with a bounded 60-day retention window, party-gated buyer+seller only. No per-lot clip egress exists anywhere in the codebase, so the API serves the session recording URL with honest segment bounds and `source: 'session_recording'` — and renders honest "no recording" states everywhere else. Nothing is fabricated.

## Investigation findings (what exists today)

| Question | Answer |
|---|---|
| LiveKit egress/recordings? | Config + provider seam only. `livekitUrl`/`livekitApiKey`/`livekitApiSecret` in `config.ts:647-649`; `LiveKitStreamProvider` (`lib/streaming/streamProvider.ts`) manages rooms but **never starts an egress**. The `/webhooks/livekit` receiver (`routes/streaming.ts:2134`) handles `egress_ended` and persists a fetchable URL to `live_shopping_sessions.recording_url` (migration 113 column). So: a whole-show recording can exist; a per-lot clip cannot. |
| `live_lot_events` schema | Append-only lot lifecycle log (migration 188): `lot.scheduled/opened/closing/closed/sold/passed/cancelled/extension/order_created/payment_*/settlement_*` with `event_version`, `actor_id`, JSONB `payload`. Bid placement writes to `live_shopping_bids` (with `lot_id` FK) — it does **not** write `lot.bid_accepted` rows, so the receipt timeline merges both ledgers. |
| Order→lot linkage | `live_lots.order_id` is stamped by the lot engine's settlement path (`routes/liveLotEngine.ts:1359`); `lot.order_created` event carries `{orderId}`. `orders.buyer_id`/`seller_id` supply the party gate. |

## Shipped

| Layer | Change |
|---|---|
| Migration | `349_order_sale_receipts.sql` (+ `_down.sql`) — `order_sale_receipts`: `order_id` UNIQUE→`orders`, `lot_id`→`live_lots`, `session_id`→`live_shopping_sessions`, frozen sale facts, `clip_url` (reserved, never written), `clip_start/end_seconds`, `clip_status` CHECK, `receipt_expires_at` |
| Config | `saleReceiptRetentionDays` (`SALE_RECEIPT_RETENTION_DAYS`, default 60, 1–365) — `config.ts:653` |
| API | `GET /orders/:orderId/sale-receipt` — `routes/orderSaleReceipt.ts`; registered `index.ts:34822` (minimal-additive, beside `registerOrderFulfilmentRoutes`). Buyer/seller/admin gate; `receipt: null` for non-live orders; timeline = sanitized merge of `live_shopping_bids` + `live_lot_events` (payloads projected, never leaked — reserves/settlement internals stay server-side); clip verdict `available`/`pending`/`recording_disabled`/`no_recording`/`expired`; URL only present on `available` **and** inside the window; best-effort receipt upsert (skips cleanly on unmigrated schema) |
| Web | `OrderSaleReceipt` contract (`lib/contracts/domain.ts`); `fetchOrderSaleReceipt` (`lib/api/services/commerce.ts` — 403/404 fold to null); `useOrderSaleReceipt` (`lib/hooks/order-queries.ts`); `OrderSaleReceiptSection` (`components/orders/`) — flat-canvas "Won live" section: `<video>` seeked to `startSeconds` when available, one-line honest state otherwise, dot timeline capped at 8 + disclosure; mounted top of `OrderMiddleSections` |
| Fixture | `OrderEnrichment.saleReceipt` + authored receipt on `ord-1042` (`fixtures-commerce.ts`) — hook stamps `isPreview`, UI renders a "Preview" chip + "Simulated receipt" footnote; clip is `no_recording` (honest — no capture exists in demo mode) |
| Mobile | `getOrderSaleReceipt` (`services/commerceApi.ts`, same contract); `useOrderSaleReceipt` (`hooks/orderdetail/`, useReturnCase grammar); `OrderSaleReceiptSection` (`components/orders/` — compat `Video` shim, `playerRef.currentTime` seek, native controls, themed states); mounted in `OrderDetailScreen` between transaction breakdown and verification, divider gated on receipt presence |

## Verification

- `backend/api` `tsc --noEmit` — **clean** · `web` `tsc --noEmit` — **clean** · `frontend` `tsc --noEmit` — **clean**
- `node --import tsx --test src/routes/orderSaleReceipt.test.ts` — **12/12 pass** (401/404/403, honest null, buyer+seller+admin reads, merged-timeline ordering + payload sanitization, all five clip verdicts incl. expired-URL withholding, upsert without `clip_url`, unmigrated-schema fallback)
- Adjacent: `orderFulfilment.test.ts` 21/21, `routeRegistration.smoke.test.ts` all ✔, `liveLotTiming.test.ts` 30 ✔ — pass (suite emits ioredis ECONNREFUSED noise with no local Redis; no failures)
- Web eslint on touched files — clean; `frontend` vitest `orderLifecycleContracts` 29 + `orderAuthentication` 8 — **37/37 pass**
- `check-migration-prefixes.mjs` — fails on **pre-existing** duplicate prefix 325 (`325b_media_embeddings_pgvector_prefill` vs `325_order_parcel_events_lost_damaged`), unrelated to 349

## Missing infra (scoped-down note)

- **No LiveKit egress is ever started** — recordings only materialize if an external process starts egress and the webhook receives `egress_ended`. To light up real clips: `EgressClient.startRoomCompositeEgress` on stream start/end in `streamProvider`/`streaming.ts`, then optionally a per-lot clip job (egress with `startTimestamp`/`endTimestamp` or ffmpeg segment cut) that writes `order_sale_receipts.clip_url`. The table, API contract (`clip.source`/`clip_url` slot), and both UIs already carry the seam.
- `live_lot_events` lacks per-bid rows — the timeline merges `live_shopping_bids` instead; if `lot.bid_accepted` writes ever land, the merge dedupes nothing today (a bid could appear twice). Low risk — the engine currently never writes that event type.
- Clip URL is returned inside the party-gated JSON (not a signed per-request URL). If the recording store is a private bucket, add a redirect/sign step in the same route — the gate + expiry check already wrap it.

## Concerns / residual

1. `index.ts` diff is two lines (import + registration) — by design.
2. Web section mounts on every order detail (self-fetching, hidden on null) — one extra GET per detail view; cheap, and `refetch` is not polled.
3. Fixture `ord-1042` is the only seeded receipt — extend `ORDER_ENRICHMENT` for more preview coverage if needed.
4. No automated test for the two client sections (presentation wiring over the tested API contract — mirrors how `OrderAuthenticationSection` shipped).
