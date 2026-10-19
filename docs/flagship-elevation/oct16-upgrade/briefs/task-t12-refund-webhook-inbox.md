# Task T12 — R13 (P1) remote refund precedes durable anchor + R14 (P1) unmatched shipping webhooks acknowledged without durable inbox

## R13 — Observed path (verbatim)

The immediate-execution refund route opens a transaction, locks the order and generates an execution UUID if no existing request-hash row exists. It calls the PSP through `executeRefundRails` BEFORE inserting the new `refund_executions` row and committing (`backend/api/src/routes/refunds.ts` — executeRefundRails ~902, INSERT ~982; also 646, 794, 980; Stripe key derives from that execution ID; `index.ts:7128` reference). A process death after the remote refund but before local commit removes the operation anchor; a retry can generate another execution ID and remote idempotency key. Holding order locks across network I/O adds contention.

**Required fix:** commit a durable command/reservation (the `refund_executions` row in a 'processing'-style state with its stable execution ID + request hash) BEFORE provider I/O; use that stable ID for every remote attempt; finalize/reconcile in a subsequent transaction. Keep maker/checker, remaining-refund balance and return-case linkage intact.

**Acceptance:** crash immediately after provider acceptance → restart and retry → one logical execution and one provider refund, linked to the original return/order; delayed results cannot over-release balances or emit premature refund confirmation.

## R14 — Observed path (verbatim)

The shipping webhook (`backend/api/src/index.ts` ~33880-33960) verifies signature, attempts order/tracking association, and if unresolved returns `{ok:true, accepted:true, unresolved:true}` BEFORE retaining the event for replay — an acknowledged event the carrier will not redeliver is lost.

**Required fix:** persist the verified webhook identity/payload in a durable inbox BEFORE association (dedupe on provider + providerEventId — check for an existing `shipping_webhook_events`/inbox table first and reuse); unresolved association retries via an existing worker/sweep or a bounded re-check, with an operator recovery path. Invalid signatures stay rejected; resolved events keep their transactional apply path.

**Migration prefix assigned: 370** for the inbox table if needed.

**Acceptance:** deliver a valid event before the shipment link is visible → create association later → restart workers → order converges once, with auditable source event.

## Ownership

You may modify ONLY: `backend/api/src/routes/refunds.ts`, `backend/api/src/index.ts` (shipping webhook region ~33880-34000 and any minimal payment-registration touches strictly required by R13 — T11 already edited the reconciler region; coordinate by keeping your index.ts edits inside the shipping webhook function), new lib/worker files (inbox writer, association retry), migration 370 files, test files.

## Tests + verify

- Unit tests: refund durable-reservation ordering (call order via mocks); retry reuses stable execution ID; webhook dedup + unresolved inbox row survives ack.
- `cd backend/api && npx vitest run <files>`; `npx tsc --noEmit`.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t12-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
