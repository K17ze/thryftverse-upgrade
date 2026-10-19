# Task T12 — R13 refund durable anchor + R14 shipping webhook inbox

## STATUS: COMPLETE

## R13 — remote refund preceded durable anchor (P1)

**File:** `backend/api/src/routes/refunds.ts` — `POST /orders/:orderId/refund-execute`
(previously `executeRefundRails` ~line 902 ran before the `refund_executions`
INSERT ~line 982 inside one transaction).

**Change:** the immediate-execution path is now two transactions.

- **Phase 1 (validation + durable anchor):** unchanged idempotency probe
  (`request_hash` FOR UPDATE), order lock, status/remaining-balance/abuse-signal
  checks, maker-check routing — all identical. On the execute-now path the
  `refund_executions` row is now INSERTed (or re-attempt UPDATEd) in `'pending'`
  with its stable `rex_*` execution id and request hash, then **COMMIT** — before
  any provider I/O. Because `'pending'` is in
  `REFUND_COMMITTED_EXECUTION_STATUSES`, the anchor also holds the balance
  reservation, and the order row lock is released before network I/O.
- **Phase 2 (provider execution + finalization):** a fresh transaction
  re-checks the order status (non-locking), calls `executeRefundRails` with the
  anchored `refundExecutionId`, then UPDATEs the anchor with the outcome
  (provider/ref/status/failure_reason), flips the order to `'refunded'` when
  cumulative succeeded refunds cover the total (the row is already finalized so
  `sumSucceededRefundsGbp` includes it — no manual add), writes the
  `operator_override_audit` row, and advances a linked return case via
  `confirmReturnCaseRefund` — all unchanged semantics.

**Crash/retry semantics:** provider idempotency keys derive from the execution
id (`refund_<gateway>_<executionId>`). A crash after phase-1 commit leaves a
`'pending'`/`single_approval` anchor; the request-hash retry falls through to
the re-attempt path and reuses the same id — one logical execution, one remote
refund. A crash inside phase 2 rolls back finalization only; the anchor stays
`'pending'` and resumable. If the order moved to a non-refundable status between
phases, the anchor is marked `'failed'` with the reason (releasing the
reservation) and the route returns 409/404 — no provider call.

The checker-approval route already had a committed row before provider I/O
(pending_check anchors at creation); it is unchanged. Maker/checker,
remaining-balance and return-case linkage are intact.

## R14 — unmatched shipping webhooks acknowledged without durable inbox (P1)

**File:** `backend/api/src/index.ts` — `handleShippingWebhook` (~34300-34470);
new lib `backend/api/src/lib/shippingWebhookInbox.ts`; new migration
`370_shipping_webhook_inbox.sql` (+ `_down.sql`).

**Change:** after signature verification and **before** association, every
verified event is persisted via `recordShippingWebhookEvent` into
`shipping_webhook_events` (carrier, normalized provider, provider_event_id,
event_type, tracking_number, order_id hint, sha256 `payload_hash`, parsed
payload, `received_at`, `resolved_at` NULL, status `'unmatched'`). Dedupe on
`(provider, provider_event_id)` via a partial unique index — a redelivery of an
`'applied'` event is acknowledged without re-applying
(`decideShippingWebhookAction` → `acknowledge_duplicate`); a redelivery of a
still-`'unmatched'` event re-runs association (bounded re-check per delivery)
and bumps `attempt_count`.

- Resolved path: `markShippingWebhookApplied(client, …)` runs inside the apply
  transaction, so the inbox row resolves atomically with the parcel event.
- Unmatched path (`!orderId`) and the `ORDER_NOT_FOUND` 202 path keep the row
  `'unmatched'` with a `resolution_note`; the response now also carries
  `shippingWebhookEventId` for auditability.
- Operator recovery: unmatched rows are queryable by tracking number
  (`shipping_webhook_events_tracking_idx`) and resolvable via the existing
  admin parcel-event path (`source: 'admin'`).
- Environments without the migration keep the old behaviour
  (`shippingWebhookInboxAvailable` to_regclass probe, same pattern as
  `orderParcelEventsTableAvailable`).

Invalid signatures still 401 before any inbox write; the resolved apply path is
unchanged transactionally.

## Files changed

- `backend/api/src/routes/refunds.ts` — R13 two-phase restructure.
- `backend/api/src/index.ts` — R14 inbox write/dedupe/mark in
  `handleShippingWebhook` only (payment reconciler/settlement regions untouched).
- `backend/api/src/lib/shippingWebhookInbox.ts` — new (inbox writer, dedupe
  decision, apply/unresolved markers).
- `backend/api/src/db/migrations/370_shipping_webhook_inbox.sql` +
  `370_shipping_webhook_inbox_down.sql` — new table (prefix 370 = brief-assigned;
  375 taken, 369/370/377+ free, 376 taken concurrently by `376_ugc_report_evidence`).
- `backend/api/src/__tests__/refundDurableAnchor.test.ts` — new.
- `backend/api/src/__tests__/shippingWebhookInbox.test.ts` — new.

## Tests

- `node --import tsx --test` on the two new suites: **14/14 pass** —
  anchor-INSERT+COMMIT strictly precedes `createGatewayRefund` (gateway and
  wallet-funded paths); simulated crash between phases leaves a resumable
  `'pending'` anchor and the retry reuses the same execution id +
  `refundOperationId`; repeated retries mint no second row; maker-check still
  holds without provider I/O; inter-phase order-status change fails the anchor;
  inbox insert/dedupe/attempt-bump/applied/unmatched/unidentified-event cases.
- Adjacent suites (`refundAfterPayout`, `refundDepth`, `refundReviewRouting`,
  `shippingProvider`, `webhookIdempotency`): **73/73 pass**.
- `npx tsc --noEmit` in `backend/api`: **clean (0 diagnostics)**.

## Concerns / follow-ups

- Phase-2 finalization writes `operator_override_audit` with the outcome, so a
  process death between phases leaves a pending anchor without an audit row —
  the execution row itself is the durable record; acceptable per brief, but ops
  dashboards should treat stale `'pending'` `single_approval` rows as retryable
  (a same-hash retry or the reconcile route resolves them).
- `recordShippingWebhookEvent` runs on the pool (autocommit) before association
  by design — a hard crash between inbox insert and apply leaves an
  `'unmatched'` row, which is the intended replayable state.
- No sweep worker was added for unmatched shipping rows; redelivery re-checks
  plus the admin parcel-event path are the recovery surface (brief allows
  "bounded re-check ... with an operator recovery path"). A periodic
  `WHERE status='unmatched' AND received_at < now()-interval` sweeper could be
  added later if redelivery proves insufficient.
