# Task T2 — R3 (P1) auction events/notifications escaping rolled-back transactions

## Where this fits

The auction sweep handler runs multi-pass settlement inside one DB transaction but emits realtime events and user notifications before COMMIT through the global pool — a later ROLLBACK leaves visible winner notifications/events with no committed winner. Benchmark: AWS transactional-outbox guidance; eBay's separated transport/ack/recovery model.

## Observed path (verbatim from report)

The sweep wraps multiple passes in one transaction (`auctionSweepHandler.ts` BEGIN ~line 240, COMMIT ~258) but publishes realtime and calls `queueUserNotification` before COMMIT (e.g. lines ~309-321, ~413-513 — publishRealtimeEvent + queueUserNotification inside `sweepEndedAuctions`/`sweepExpiredSecondChanceOffers` which receive `client`). `queueUserNotification` writes through global `db` (`backend/api/src/lib/workerRuntime.ts:114`), independently of the sweep client. Second-chance advancement has a similar producer boundary (`backend/api/src/routes/auctions.ts:1925` area).

**Required fix:** write domain-outbox rows through the SAME transaction client and publish after commit via a replayable deduplicating worker. A post-commit callback alone still leaves crash-between-commit-and-publish loss — so persist outbox rows in-tx, then drain them (immediately post-commit for latency + sweep/scheduled retry for crash recovery; dedupe key so consumers tolerate redelivery).

**First investigate existing infrastructure** — the repo already has `payment_webhook_events`, a worker runtime (`src/workers/`, `src/lib/workerRuntime.ts`), `coOwnOutboxDrain.test.ts` (suggests an existing outbox convention), and realtime publish helpers. Reuse/extend the existing pattern rather than inventing a parallel one.

**Migration prefix assigned: 367** — create `367_<name>.sql` + `367_<name>_down.sql` only if a new table/columns are required; prefer reusing an existing outbox/events table if one exists.

**Acceptance:** inject failure in a later sweep pass → no winner notification escapes rollback. Crash after commit and before publish → restart delivers the event once logically, with consumers tolerant of redelivery.

## Ownership

You may modify ONLY: `backend/api/src/workers/handlers/auctionSweepHandler.ts`, `backend/api/src/lib/workerRuntime.ts`, `backend/api/src/routes/auctions.ts` (second-chance producer boundary only), new files (outbox writer/drainer, migration 367, tests). Do NOT touch `backend/api/src/index.ts` — another task owns it; if the drain worker needs registration there, note the required wiring in your report.

## Tests + verify

- Unit tests proving: outbox rows written inside tx roll back with it; post-commit drain publishes once (dedupe); redelivery tolerance.
- `cd backend/api && npx vitest run <files>` (or `node scripts/run-unit-tests.mjs` subset). `npx tsc --noEmit`.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t2-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
