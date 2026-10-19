# Task T2 — R3 (P1): auction events/notifications escaping rolled-back transactions

**Status: DONE** — implementation complete, unit-tested, typecheck clean. Drain worker wired into the standalone worker process (`src/workers/index.ts`); `src/index.ts` untouched per ownership rule — one optional inline-registration follow-up noted below.

## Root cause (confirmed)

`auctionSweepHandler.ts` ran four settlement passes inside one transaction
(`BEGIN` → `COMMIT`) but emitted side effects mid-transaction through the
global pool:

- `publishRealtimeEvent(...)` — Redis fan-out, fired immediately and
  unawaited inside the tx.
- `queueUserNotification(...)` — writes `notification_events` via the
  global `db` pool (`lib/workerRuntime.ts:114`), an independent
  auto-commit write.

A failure in a later pass rolled back the settlement while the "You won"
notifications and realtime events stayed visible — phantom winners. The
second-chance decline route had the identical boundary via
`advanceSecondChanceOffer({ client, ..., notify: queueUserNotification })`
(`routes/auctions.ts` ~1925): DB writes on the route's tx client, emits on
the global pool.

## Fix — transactional outbox (existing convention, reused)

A prior attempt had already created migration `368_auction_outbox.sql`
(+ `_down`) — the assigned 367 prefix was already taken by
`367_media_typed_failure_contract.sql`, so 368 was correct and is kept
unchanged. The table mirrors `domain_outbox` (migration 069): claim
state (`pending → processing → completed | dead`), attempt counter,
`available_at` backoff, `locked_at` lease, and a UNIQUE
`deduplication_key`.

### New files

- **`backend/api/src/lib/auctionOutbox.ts`** — `appendAuctionOutboxEvent`
  (producer; writes via the caller's tx client, `ON CONFLICT
  (deduplication_key)` collapse on replay), `claimAuctionOutboxBatch`
  (FOR UPDATE SKIP LOCKED + stale-claim lease reaper),
  `completeAuctionOutboxEvent`, `failAuctionOutboxEvent` (bounded
  exponential backoff, dead-letter at 10 attempts) — a direct port of the
  `domainOutbox.ts` conventions. Delivery payload is a discriminated
  union: `realtime` (topic/type/event/seq/version) or `notification`
  (the `queueUserNotification` input, `idempotencyKey` required).

- **`backend/api/src/workers/handlers/auctionOutboxDrainHandler.ts`** —
  `processAuctionOutboxBatch(limit)`: claims a batch, delivers each row
  (realtime → `publishRealtimeEvent`; notification →
  `queueUserNotification` through a per-type switch so every emit site
  keeps an explicit registered `eventType` literal per the
  notificationContract), completes/fails per row so one bad row never
  blocks the batch. `drainAuctionOutboxAfterCommit(context)`: never-throws
  post-commit wrapper — a drain failure leaves rows `pending` for the
  next tick.

### Modified files

- **`src/workers/handlers/auctionSweepHandler.ts`** — every in-tx
  `publishRealtimeEvent`/`queueUserNotification` call replaced with
  `appendAuctionOutboxEvent(client, …)` on the same tx client (pass 0
  prebid-fold fan-out, pass 1 reserve-met/reserve-not-met winner, seller
  and bidder notifications, `advanceSecondChanceOffer` offer + relist
  branches used by passes 2/3). `SecondChanceNotify`/`notify` parameter
  removed — the function now emits nothing directly. After `COMMIT`,
  `sweepExpiredAuctions` awaits `drainAuctionOutboxAfterCommit('auction_sweep')`
  on **every** tick, so the scheduled sweep itself is the crash-recovery
  drain. New notification idempotency keys were added where none existed
  (`auction-won-*`, `auction-awaiting-payment-seller-*`,
  `auction-reserve-not-met-*`), since they are the consumer-side dedupe
  that makes redelivery harmless.

- **`src/routes/auctions.ts`** (second-chance producer boundary only) —
  decline route: `advanceSecondChanceOffer` now stages emissions on the
  route's tx client (`actorId: userId`); after `COMMIT` the route calls
  the drain. Accept route: the post-commit `auction.awaiting_payment`
  publish moved to a staged outbox row inside the tx (dedup key includes
  the accepted bid id so it can't collapse against the original winner's
  emission), then post-commit drain. Both routes use a new optional
  `drainAuctionOutbox` dep (defaults to the real drain; test-injectable,
  matching the existing DI pattern).

- `src/lib/workerRuntime.ts` — **not modified**; `queueUserNotification`
  remains the correct post-commit delivery path invoked by the drain.

- **`src/workers/handlers/index.ts`** — barrel now exports
  `processAuctionOutboxBatch`, `drainAuctionOutboxAfterCommit` and the
  `AuctionOutboxDrainHandlerDeps` type.

- **`src/workers/index.ts`** (standalone worker entry — inside the owned
  drainer-wiring scope) — `handleOutboxDrainJob` now runs
  `processAuctionOutboxBatch()` after `processDomainOutboxBatch()`,
  riding the existing ~2s `domain_outbox_drain` tick on `infraQueue`.
  The auction half is wrapped in try/catch + `logger.error` so a fault
  (e.g. migration not yet applied) can never fail the shared drain job —
  rows stay `pending` and the next tick retries. No new job type or
  `lib/queues.ts` plumbing was needed.

## Delivery guarantees achieved

| Failure | Before | After |
| --- | --- | --- |
| Later sweep pass throws | notification_events rows + realtime events survive the ROLLBACK (phantom winner) | staged outbox rows roll back with the tx — nothing escapes |
| Crash after COMMIT, before emit | realtime/notify lost forever | committed rows stay `pending`; next producer drain or next sweep tick delivers once logically |
| Redelivery / producer replay | duplicate notifications possible | `deduplication_key` collapses outbox rows; `notification_events` (user_id, idempotency_key) upsert dedupes delivery; realtime consumers tolerate replay via seq/version envelope |

## Tests

New `src/__tests__/auctionOutbox.test.ts` (node:test, same loader-hook +
fake-pool convention as `coOwnOutboxDrain.test.ts`) — 8 tests, all pass:

- `R3-a` injected pass-2 failure ⇒ `ROLLBACK`, zero notifications, zero
  realtime events, zero committed outbox rows, winner UPDATE uncommitted.
- `R3-b`/`R3-b2` commit ⇒ post-commit drain delivers winner + seller +
  bidder notifications and realtime once; second drain is a no-op.
- `R3-b3` producer replay on the same dedup key ⇒ one row, one delivery.
- `R3-c` delivery failure ⇒ row returns to `pending` with attempt
  incremented; retry delivers once and completes.
- `R3-d`/`R3-d2`/`R3-d3` `advanceSecondChanceOffer` stages offer + relist
  emissions on the tx client; nothing escapes pre-commit; rollback
  retracts everything.

`npx tsc --noEmit`: clean (exit 0, zero errors repo-wide at report time).

`src/__tests__/auctionPaymentSettlement.test.ts` was also updated: all 14
`registerAuctionLifecycleRoutes` sites now inject
`drainAuctionOutbox: async () => {}` so the suite stays hermetic — the
default drain would otherwise hit the real pool (previously produced a
caught-and-logged ECONNREFUSED mid-test; tests still passed, but the log
noise and the latent hang risk on non-refusing networks are gone).

Related suite re-run on the final state: `auctionOutbox` (8),
`auctionPaymentSettlement` (26), `notificationContract` +
`routeRegistration.smoke` + `coOwnOutboxDrain` (24 combined),
`auctionLifecycleClosure` + `auctionConvergence` +
`auctionTransactionIntegrity` + `auctionPreBids` + `auctionBidRetraction`
(200 combined) — all pass. Docker was down — unit tests only, per
constraints.

## Registration wiring — done + one optional follow-up

**Done (this task):** `src/workers/handlers/index.ts` exports and
`src/workers/index.ts` `handleOutboxDrainJob` extension (see above).
Production runs the standalone worker process, so committed
`auction_outbox` rows are now drained at the ~2s domain-outbox cadence
for crash recovery — with the 30s `auction_sweep` tick as the floor and
post-commit drains at every producer for latency.

**Optional follow-up for the `src/index.ts` owner (NOT owned, not
touched):** the API process's inline `handleOutboxDrainJob`
registration (~line 43214) still drains only `domain_outbox`. Harmless
— production sets `RUN_BACKGROUND_WORKERS=false` on the API service,
and the sweep tick drains regardless of where it executes — but for
symmetry the owner may add the same `await processAuctionOutboxBatch()`
(failure-isolated) there. The handler is already exported from
`workers/handlers/index.ts`.

## Residual observations (pre-existing, out of scope)

- `POST /auctions/:id/cancel` bidder notifications and
  `POST /auctions/:id/accept-highest-bid` realtime+notification emit
  *post-commit* — no phantom risk, but a crash between COMMIT and emit
  loses them permanently. Same outbox could absorb them later; not in the
  owned scope.
- `liveLotSweepHandler.ts` was not audited — separate domain.
