# Wave 38 — Backend Residuals Follow-up (E-report)

**Branch:** `feat/product-detail-contract-media-device-closure` — **no commit made**
**Scope:** the four residuals documented in `.flagship/wave38/status.md` + `B-report.md`
**Result:** all four SHIPPED + verified live against a tsx dev instance on `:4200` backed by the real dockerized Postgres.

---

## Item 1 — `domain_outbox_drain` PostgreSQL `42P18` — **SHIPPED**

### Root cause
`claimDomainOutboxBatch` (`backend/api/src/lib/domainOutbox.ts`) ran the stale-processing reaper as

```sql
... locked_at < NOW() - ($2 * INTERVAL '1 millisecond')
```

while binding `[limit, leaseMs]`. Nothing referenced `$1`; Postgres type-infers every bound parameter and raises `could not determine data type of parameter $1` (`42P18`) on an unreferenced one. Confirmed in `thryftverse-api` container logs — every drain tick failed in ~3 ms at `domainOutbox.ts:109` and jobs moved to `infra_ops-dlq`.

### Fix
`domainOutbox.ts:122-136` — the reaper now binds exactly one parameter (the lease) referenced as `$1::double precision * INTERVAL '1 millisecond'`. The explicit cast pins the interval-multiplier operand instead of relying on inference.

### Sibling defects found by systematic audit — also fixed
Fixing the claim unmasked the *same defect class* elsewhere. A repo-wide audit of template-literal SQL (placeholder index gaps vs bound arrays) surfaced four more dead-on-arrival queries, all renumbered so bound params map 1:1 to placeholders:

| File | Site | Defect |
|---|---|---|
| `src/lib/offerChatCards.ts:157` | fallback DM lookup in `resolveOfferConversationId` | bound `[offer.id, buyer, seller, listing]` vs `$2/$3/$4` — 42P18'd every offer-card emit inside the outbox drain (seen live in dev logs) |
| `src/lib/orderChatCards.ts:283` | same fallback DM lookup | identical copy of the defect — would 42P18 whenever an order had no offer-linked thread |
| `src/index.ts:40786` | `UPDATE auction_prebids` raise path | `WHERE id = $2` with `auctionId` bound-but-unreferenced at `$1` — 42P18'd every prebid raise |
| `src/routes/creatorDocuments.ts:548` | `UPDATE creator_documents` draft save | `actorUserId` bound-but-unreferenced at `$2` — 42P18'd every draft save |
| `src/support/slaService.ts:534` | `checkAllSlaBreaches(team)` | `team` bound at `$1` but SQL expected `$2` — bind failure whenever a team filter was passed |

All remaining audit hits were confirmed false positives (conditionally-composed SQL where the `$2` fragment only ships with its param).

### Evidence
- Live psql: the fixed reaper executes cleanly — `UPDATE 0`.
- Fixed DM-lookup, `auction_prebids`, `creator_documents`, and SLA queries all execute against the real schema.
- tsx dev instance on `:4200` running the fixed code: **27 consecutive `domain_outbox_drain` completions, zero `42P18`, zero offer-card failures** (before: every tick failed and DLQ'd). All 5 `domain_outbox` rows drained to `completed`.
- Regression pin added in `src/__tests__/paymentConfirmMetadataSanitization.test.ts` — asserts the reaper binds exactly one param and carries the `::double precision` cast.

---

## Item 2 — Masked bidder handles — **SHIPPED**

New `src/lib/bidderHandle.ts`: `maskBidderHandle(username)` — first char + `***` + last char (`stylist_trader` → `s***r`); blank/absent → `u***`; single char → `x***`. Never a passthrough of the raw id.

Wired into every live-bid surface (`src/routes/streaming.ts`, `src/routes/liveLotEngine.ts`):

- `fetchCurrentLotRow` now `LEFT JOIN users hb ON hb.id = c.high_bidder_id` and `mapCurrentLotRow` projects `bidderHandleMasked` — covers `GET /streaming/sessions/:id/current-lot` and the PUT refetch.
- `POST /streaming/sessions/:id/bids` response carries `bid.bidderHandleMasked` + `lot.bidderHandleMasked` (one bounded `users.id = ANY($1)` read covering placer + resolved leader).
- `live.bid.placed` realtime payload carries `bid.bidderHandleMasked` and `leadingBidderHandleMasked` (the leader — not necessarily the placer when a proxy defence holds).
- Idempotent-replay path masks identically (`streaming.ts:2194`).
- `GET .../lots/:lotId` `highBid` block now projects `bidderHandleMasked` alongside `bidderId` (raw id kept only where the client needs it for `isHighBidder` self-checks — additive, not removed).

### Live curl evidence (`:4200`, seeded fixture, viewer token)
```json
GET /streaming/sessions/w38-e2e-sess/current-lot
→ "highBidderId":"u2","bidderHandleMasked":"s***r","currentPrice":25,"bidCount":2

POST /streaming/sessions/w38-e2e-sess/bids {"amount":30}   (as user `me`)
→ "bid":{"bidderId":"me","bidderHandleMasked":"t***r",...},
  "lot":{"highBidderId":"me","bidderHandleMasked":"t***r","currentPrice":30,"bidCount":3}
```

---

## Item 3 — `live_outbid` notification — **SHIPPED**

`streaming.ts:2588-2635` — after a committed bid, whenever `proxyPlan.outbidUserId` is set (takeover displacing the incumbent **or** the incoming bidder instantly outbid by an armed ceiling), the displaced party gets:

- `title`: `"You've been outbid"` · body names the item + new top price + "Place a new bid to reclaim the top spot."
- `eventType: 'live_outbid'` with full registration: `NOTIFICATION_EVENT_TYPES` (`index.ts:10297`), push category `auctionAlerts`, Android channel `auctions`, iOS `timeSensitive`, relevance `0.9`, critical set — synchronized across both mapper copies (`index.ts` + `src/lib/workerHelpers.ts`).
- V2 registry entry (`notificationEventRegistry.ts:723`): `semanticRole: 'auction'`, `attention: 'action'`, `requiresAction`, per-session aggregation (one row per room).
- Deep link: `route: { screen: 'LiveStreamViewer', params: { sessionId, lotId } }` plus `payload.openBidSheet: true`, `minimumNextBidGbp`, session/lot/title context.
- Idempotency key `live_outbid:{bidId}:{outbidUserId}`; failures are logged, never propagated — a notification can't roll back a committed bid.

### Live evidence
```sql
SELECT event_type, title, body, route FROM notification_events WHERE user_id='u2' AND event_type='live_outbid';
→ live_outbid | You've been outbid | Someone outbid you with 30.00 GBP on Yves Saint Laurent Sweater. Place a new bid to reclaim the top spot. | {"params":{"lotId":"w38-e2e-lot","sessionId":"w38-e2e-sess"},"screen":"LiveStreamViewer"}
```
(`status:'failed'` is push delivery only — no Expo token in dev seed; the event row is the contract.)

---

## Item 4 — Per-lot bid-history route — **SHIPPED**

`GET /streaming/sessions/:sessionId/lots/:lotId/bids` (`liveLotEngine.ts:1439-1502`):

- Viewer-readable (any authenticated user — consistent with the sibling lots routes); lot strictly scoped `WHERE id=$1 AND session_id=$2` → `LOT_NOT_FOUND` for foreign lots.
- Returns `accepted` rows newest-first: `{ id, amount, bidderHandleMasked, isAuto, isProxy, createdAt }`, `?limit` 1–200 (default 50).
- **Privacy:** `LEFT JOIN users` feeds only the mask — no `bidder_id`, no `max_bid_gbp` ceiling on the wire.
- **Honesty:** `is_auto` proxy defence/advance rows are labelled `isAuto:true`, not hidden — the visible price moved through them, so concealing them would contradict the standing price.

### Live curl evidence
```json
GET /streaming/sessions/w38-e2e-sess/lots/w38-e2e-lot/bids
→ [
  {"id":"3421ca4c-…","amount":30,"bidderHandleMasked":"t***r","isAuto":false,"isProxy":false},
  {"id":"w38-bid-2","amount":25,"bidderHandleMasked":"s***r","isAuto":true,"isProxy":true},
  {"id":"w38-bid-1","amount":20,"bidderHandleMasked":"s***r","isAuto":false,"isProxy":true}
]
```
Raw `bidderId` and `maxBid` fields are absent. The `isAuto:true` row is the server-generated proxy step.

---

## Supporting migration — **applied**

`360_current_lots_bidder_id_text` (+ down): `live_shopping_current_lots.high_bidder_id`/`winner_id` `uuid → text`. Migration 186 created them UUID, but the identity model is `users.id TEXT` ('u1', 'me') — every accepted bid's projection `UPDATE … SET high_bidder_id=$4` would have raised `22P02` on the real schema. Applied to the live DB; columns verified `text`. Without it, live bidding could never land outside tests.

---

## Verification summary

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS** (exit 0) |
| `liveLotTiming.test.ts` + `paymentConfirmMetadataSanitization.test.ts` + `streamingDiscovery.test.ts` | 69 pass / 0 fail in these files |
| `streamingHardening` + `liveEngagementBuyNow` + `bidTransaction` + `liveLotEgress` + `coOwnOutboxDrain` + `notificationSystem` + `sellerReachEnforcement` + `listingRiskEnforcement` | **123 pass / 0 fail** |
| `notificationContract.test.ts` | 2 fails — **pre-existing baseline drift**, verified identical with all changes stashed: `routes/verificationRecords.ts` emits `order_verification_decision_required` + 3 untyped notify sites never declared in `NOTIFICATION_EVENT_TYPES`. Untouched files; flagged as a residual, not caused by this wave. |
| Live drain on `:4200` (fixed code) | 27 consecutive `domain_outbox_drain` completions, **0× 42P18**, all outbox rows `completed` |
| Live curls | current-lot, lot, bid-history, bid placement, outbid notification — all verified above |
| Fixture cleanup | session/lot/bids/current-lot/user_sessions/notification rows deleted; dev server stopped; port 4200 clear; scratch dir removed |

**Note on the running Docker image:** `thryftverse-api` on `:4000` still runs the pre-fix build and keeps logging the original 42P18 — expected; the fix is source-level and verified in-process on the `:4200` tsx instance. Rebuild/redeploy picks it up.

### New test coverage in `liveLotTiming.test.ts` (+339 lines)
- Masked handle: bid response + lot aggregate, incumbent-vs-placer on defence holds, `u***` fallback, `GET /current-lot` join projection.
- `live_outbid`: takeover notifies displaced leader, instant-outbid notifies the incoming bidder, silence when nobody was displaced — payload/event/idempotency assertions.
- Bid history: masking + `isAuto` labels + no raw ids/ceilings, session scoping (`LOT_NOT_FOUND`), single-lot `highBid` mask.

### Files changed
`src/lib/domainOutbox.ts` · `src/lib/bidderHandle.ts` (new) · `src/routes/streaming.ts` · `src/routes/liveLotEngine.ts` · `src/lib/offerChatCards.ts` · `src/lib/orderChatCards.ts` · `src/routes/creatorDocuments.ts` · `src/support/slaService.ts` · `src/index.ts` · `src/lib/workerHelpers.ts` · `src/lib/notificationEventRegistry.ts` · `src/db/migrations/360_*` (new, applied) · `src/__tests__/liveLotTiming.test.ts` · `src/__tests__/paymentConfirmMetadataSanitization.test.ts`
