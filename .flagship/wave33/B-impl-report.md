# Wave 33 — B-impl: VerificationRecord routes surface

**Scope:** `backend/api/src/routes/verificationRecords.ts` — the dead stub (1-line
empty file) replaced with the full HTTP surface the contract test
(`src/routes/verificationRecords.test.ts`, 1506 lines) and spec
(`docs/superpowers/plans/verification-record-spec.md` §3) require.

## What already existed (untouched)

- `src/lib/verificationRecord.ts` — the entire domain library: record
  create/rebind, business-day SLA, gate predicates, checklist seed, refund
  machinery engagement (`initiateVerificationRefund`), trust evidence, the
  transactional SLA sweep, and `toPartyVerificationView`.
- `src/routes/verificationRecords.test.ts` — the contract (stateful in-memory
  pg.Pool stand-in + Fastify inject).
- `src/routes/orderFulfilment.ts` — already enforces the
  `409 VERIFICATION_PENDING` dispatch gate; used as the conventions mirror
  (zod parse, `{ok:false,error,code}` envelopes, lazy `queueUserNotification`,
  dep injection).
- `src/workers/handlers/verificationSlaSweepHandler.ts` — worker-side sweep +
  notification fan-out, mirrored by the manual ops trigger.
- `src/index.ts:416,35726` — import + `registerVerificationRecordRoutes({ app, db })`
  call site already in place.
- `src/routes/authentication.ts` — already re-based on `verification_records`
  (durable-vs-ephemeral reporting).

## What I wrote

One file: `src/routes/verificationRecords.ts` (~1610 lines). Registrar shape:

```ts
registerVerificationRecordRoutes({
  app, db,
  queueUserNotificationFn = queueUserNotificationLazy,   // lazy workerRuntime import
  emitOrderCommerceCardFn  = emitOrderCommerceCard,       // lib/orderChatCards.js
})
```

`queueUserNotificationFn` reuses the `QueueUserNotificationFn` structural type
from orderFulfilment (lazy `workerRuntime` import so Redis never instantiates in
tests). `emitOrderCommerceCardFn` is typed `(input: EmitOrderCommerceCardInput)
=> Promise<unknown>` — looser than `typeof emitOrderCommerceCard` on purpose,
because the test's injected stub resolves `{ emitted: true }` (not a full
`EmitOrderCommerceCardResult`); the production default is still the real
emitter. Both annotations give the test's `(input) =>` params at :839/:843
their contextual types, clearing the implicit-any errors.

`request.authUser` is read through a local `authUserOf()` cast helper (pattern:
`authentication.ts`) because `AuthenticatedUser.role` is the narrow `AuthRole`
union — `'inspector'` is a runtime-only role claim, per the spec's flag.

### Route inventory

| Route | Gate | Behaviour |
|---|---|---|
| `GET /orders/:orderId/verification` | buyer/seller/admin; 401 anon, 403 non-party | `{ ok, verification }` — `toPartyVerificationView` (checks + events + resolved `media_assets` evidence urls); `verification: null` when no record or pre-migration. |
| `POST /orders/:orderId/verification/accept` | buyer only | `verdict_recorded`+undecided → `accepted`/`verified`/`dispatch_released`; `buyer_accepted` + `dispatch_released` record events, `order.verification_verified` order event, `order.verification.completed` outbox row; post-commit `order_verified` card + seller notification. Same-decision replay → `200 {idempotent:true}`; decided/closed → 409. |
| `POST /orders/:orderId/verification/request-refund` | buyer only | → `refund_requested`/`rejected`, `initiateVerificationRefund` in-transaction (buyer_protection ticket + `refund_executions` pending_check on the order's `total_gbp`); `order.verification_rejected` order event, completed outbox; post-commit `order_verification_failed` card + refund-initiated notifications to both parties. Replay → idempotent, no second refund execution. |
| `GET /ops/verification/queue?status=&breached=&limit=` | inspector/ops/admin | SLA-sorted worklist; default set is the in-flight statuses; per-record `unchecked_required` count. |
| `GET /ops/verification/:recordId` | inspector/ops/admin | Internal detail view — keeps `inspectorId`/`checkedBy`/event actor ids the party view strips. |
| `POST /ops/verification/:recordId/claim` | inspector/ops/admin | 404 unknown, 409 terminal/claimed-by-other; guarded `UPDATE` → `in_review` + `inspector_id`, seeds the versioned checklist (`seedVerificationChecks`), `claimed` + `order.verification_in_review` events. |
| `PUT /ops/verification/:recordId/checks` | inspector/ops/admin | Validates before writing: unknown `checkCode` → 422 `VERIFICATION_UNKNOWN_CHECK`; `not_applicable` without note → 422 `VERIFICATION_CHECK_NOTE_REQUIRED`; optional `version` guard → 409. Upserts rows (`checked_at`/`checked_by` cleared on `unchecked`), bumps record version (promotes `requested`/`in_triage` → `in_review`), `checks_updated` event. |
| `POST /ops/verification/:recordId/verdict` | inspector/ops/admin | `{verdict, verdictNotes?, authenticityResult?, method?, methodDetail?, certificateId?}`. Refuses with 422 `VERIFICATION_INCOMPLETE` (lists `incompleteChecks`) while any **required** catalogue check is `unchecked` **or unseeded** — the catalogue is the contract, not just existing rows. `matches` → `verified` + `dispatch_released_at` + `order_verified` card + `order.verification.completed` outbox; `differs_*` → `verdict_recorded` + `buyer_decision_due_at = now+72h` (`BUYER_DECISION_WINDOW_HOURS`) + `order_verification_decision_required` buyer notification. `counterfeit`/`differs_drastically` → `recordVerificationTrustEvidence`. Verdict is write-once: same verdict replays `200 {idempotent:true}`, contradicting → 409 `VERDICT_ALREADY_RECORDED`. |
| `POST /ops/verification/sla-sweep` | inspector/ops/admin | `{batchSize?}` → `runVerificationSlaSweep(db, { batchSize, slaBusinessDays: config.verificationSlaBusinessDays })`; 503 when tables absent; post-commit fan-out of `result.notifications` through the injected queue with per-(event,record,user) idempotency keys — identical copy/behaviour to the worker handler. Response: `breachedCount`, `autoRefundedCount`, `healedCount` + id arrays + `notificationsSent`. |

## Verification

- `npx tsc --noEmit` (backend/api): **clean, 0 errors.**
- `npx tsx --test src/routes/verificationRecords.test.ts`: **19/19 pass**
  (lib tests + all route tests + the orderFulfilment dispatch-gate pair).

## Honest gaps / notes for the parent agent

- **Fixture-only coverage.** The tests run against the in-memory query router;
  SQL correctness on real Postgres (e.g. the `FOR UPDATE` claim guard, the
  queue's `$1::text IS NULL` filter, the `CASE`-gated `dispatch_released_at`
  write) is written to the schema but not exercised by a live DB in this wave.
- **Role model.** `inspector`/`ops` are accepted as role claims but are not in
  `AuthRole` (`lib/auth.ts`); real inspector JWTs/claims need their own change
  (spec §3 explicitly flags this decision). Until then only `admin` passes in
  production.
- **Claim ownership is not enforced on writes.** `PUT checks` / `POST verdict`
  allow any ops-role caller, not strictly the claiming inspector — the spec
  gates on role, not on claim ownership. Easy tightening later if desired.
- **`Idempotency-Key` header** on verdict is accepted implicitly via
  write-once verdict semantics (the record's verdict IS the dedup anchor); the
  header itself is not parsed — dedup keys are deterministic, so replays are
  safe either way.
- **Expired-but-unswept windows** still accept a buyer decision (guarded
  `UPDATE` keeps it race-safe against the sweep); the spec lets the sweep own
  the timeout transition.
- No commit performed, per instructions. Other dirty files in the worktree
  (`index.ts`, `orderFulfilment.ts`, web/*, etc.) are pre-existing wave work —
  untouched by this task.
