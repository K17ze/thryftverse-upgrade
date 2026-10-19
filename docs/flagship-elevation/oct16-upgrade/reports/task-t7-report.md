# Task T7 — R10 (P2) report evidence truncated + R11 (P2) support approval expiry unenforced

## Status: COMPLETE

Two findings closed:

- **R10**: `POST /ugc/reports` no longer risks silently losing evidence.
  Attachments are validated per-URI and persisted as first-class
  `ugc_report_evidence` rows; `details` keeps its 2000-char cap for the
  reporter's own note and is never folded with attachment references.
- **R11**: support action confirm now validates expiry and resource version
  atomically inside the state-transition UPDATE, confirm is idempotent
  (replays the recorded outcome on a consumed proposal), and a new
  `executeActionProposal` drives the explicit
  `confirmed → executing → succeeded/failed/unknown_outcome` lifecycle
  with a durable `support_action_executions` row and private case-event
  audit trail. Duplicate execution replays the recorded outcome — the
  tool never re-runs.

## Files changed

### Migrations

- `backend/api/src/db/migrations/374_support_action_execution_lifecycle.sql`
  (+ `_down.sql`) — adds `confirmed_by`, `confirmed_at`, `execution_result`
  to `support_action_proposals` and a `(proposal_id, created_at DESC)` index
  on `support_action_executions`. Also repairs a latent write:
  `recordExecutionResult` always wrote `execution_result`, which migration
  151 never created.
- `backend/api/src/db/migrations/376_ugc_report_evidence.sql` (+ `_down.sql`)
  — **renumbered from 374** (collision with the lifecycle migration; 375 is
  taken by payment retry state). Creates `ugc_report_evidence`: one row per
  attachment (`position`, submitted `uri`, resolved `media_asset_id`
  nullable + `ON DELETE SET NULL` so the evidence audit outlives the asset),
  `UNIQUE (report_id, uri)` for idempotent re-attach, indexes on
  `(report_id, position)` and partial on `media_asset_id`.

### `backend/api/src/lib/ugcReportEvidence.ts` (new)

- `validateUgcReportEvidence` — one batched lookup resolving each submitted
  URI against `media_assets.original_object_url` / `canonical_url`.
  Per-attachment classification: owned + verified-status → `accepted`;
  in-flight statuses (`created`, `upload_authorised`, `object_received`,
  `processing_failed`) → `not_ready` (retryable); terminal statuses
  (`quarantined`, `rejected`, `revoked`, `deleted`, `integrity_failed`,
  `upload_expired`, unrecognised forward states) → `unusable`; unknown or
  foreign-owned → `unknown` (deliberately indistinguishable — no
  cross-user asset enumeration).
- `persistUgcReportEvidence` — single-transaction per-row insert,
  `ON CONFLICT (report_id, uri) DO NOTHING`, so deduplicated report replays
  heal rows a crashed first attempt never wrote.

### `backend/api/src/routes/ugcReports.ts`

- `evidence_uris` (≤6) added to the body schema — validated *before* any
  write; any rejection returns `422 UGC_REPORT_EVIDENCE_REJECTED` with a
  per-URI `rejectedEvidence` list (explicit per-attachment failure, client
  can fix and resubmit under the same idempotency key).
- Accepted evidence rides the `recordConsumerReport` subject snapshot
  (`evidenceUris`/`evidenceMediaAssetIds`) so the safety case graph sees
  refs immediately, then persists as `ugc_report_evidence` rows keyed to
  the resolved report id — including on deduplicated replays.
- Response now returns `evidence` (uri + resolved mediaAssetId).

### `backend/api/src/support/actionBroker.ts`

- `confirmActionProposal` — the UPDATE's WHERE clause is the whole
  validation: `state='proposed' AND expires_at > NOW() AND
  resource_version = expected` in one atomic statement; zero-row outcomes
  are classified into `ACTION_NOT_FOUND` / `ACTION_EXPIRED` (410) /
  `ACTION_RESOURCE_VERSION_MISMATCH` / `ACTION_NOT_PROPOSED`.
  **Idempotent**: a proposal that already left `proposed` (confirmed or
  terminal execution state) replays the recorded outcome instead of a
  409 — but never against a different asserted `resource_version`, and
  `rejected` still rejects. Records `confirmed_by`/`confirmed_at` +
  `action_confirmed` case event in the same transaction.
- `rejectActionProposal` — same transactional shape + `action_rejected`
  audit event.
- `executeActionProposal` (new) — three-phase lifecycle: (1) atomic claim
  under `FOR UPDATE` row lock with replay check (existing execution row →
  replayed outcome, never re-executes), state/expiry/version checks,
  `unknown_outcome` execution row + `action_execution_started` event;
  (2) executor runs outside the transaction — a crash leaves proposal
  `executing` with an `unknown_outcome` row, the honest unresolved state;
  (3) outcome recorded on both execution row and proposal
  (`execution_result`) + completed/failed audit event. Thrown executors
  record `failed`, never swallowed. `23505` races on the unique
  idempotency key translate to `ACTION_IDEMPOTENCY_CONFLICT`.
- `listActionExecutions` (new) — read contract for the recorded outcome.
- `recordExecutionResult` — now only writable from `executing` state so
  the lifecycle can't skip the claim phase.

### Pre-existing wiring (kept from partial attempt, not re-touched)

- `backend/api/src/routes/support.ts` — `POST /support/actions/:id/execute`
  + `listActionExecutions` on the GET, typed `replyWithActionError` mapping
  broker codes → HTTP (404/409/410), `resourceVersion`/`idempotencyKey`
  body schemas.
- `backend/api/src/support/actionExecutors.ts` — explicit executor
  registry; unregistered tools refuse with 501 and nothing is recorded.
- `frontend/src/services/ugcReportsApi.ts` — already posts `evidence_uris`
  and reads `rejectedEvidence`/`evidence`.

### Tests

- `backend/api/src/__tests__/actionApprovalLifecycle.test.ts` (vitest) —
  atomic confirm (asserts `expires_at > NOW()` + `resource_version = $2`
  in the UPDATE), expired → 410, stale version → 409, duplicate-confirm
  replay on consumed+expired proposal, replay with mismatched asserted
  version → 409, rejected → 409, full execute lifecycle, duplicate-execute
  replay (executor not re-run), unconfirmed/expired execute refusal,
  thrown executor → `failed`, `listActionExecutions`.
- `backend/api/src/__tests__/ugcReportEvidence.test.ts` (vitest) — URI
  resolution on both URL columns, foreign/unknown indistinguishability,
  status classification, max-length note + 2 attachments persisting as
  separate fields (verbatim details + ordered evidence rows + snapshot
  URIs), 422 per-attachment rejection with nothing persisted, idempotent
  persist on conflict.
- `backend/api/src/routes/reportSafetyBridge.test.ts` (node:test, from
  partial attempt) — `POST /ugc/reports persists evidence as rows` passes.

## Verification

- `npx tsc --noEmit` — clean on all touched files.
- `npx vitest run actionApprovalLifecycle ugcReportEvidence` — **19/19 pass**.
- `node --import tsx --test src/__tests__/ugcReportIntake.test.ts` —
  8/8 pass (process then hangs on the pre-existing ioredis localhost:6379
  connection — environment has no Redis; unrelated).
- `node --import tsx --test src/routes/reportSafetyBridge.test.ts` —
  17/17 test cases pass; the file-level result reports fail only because
  the process can't exit on the same dangling Redis handle.

## Concerns / residuals

- `operatorSupport.ts` operator approve/reject routes call the broker
  without `expectedResourceVersion` (optional param — still compiles) and
  flatten broker error codes to `ACTION_NOT_PROPOSED` on that surface;
  approvals are still correctly blocked, only the operator-facing code is
  less precise. Outside this task's file scope.
- `resourceVersion` on confirm/execute is caller-asserted but optional —
  clients that omit it skip the staleness check (enforced atomically when
  sent). Making it mandatory is a contract decision left to the API owner.
- Evidence write is post-commit (report transaction → evidence
  transaction): a crash between leaves a report without evidence rows;
  client retry under the same idempotency key heals via upsert.
- `reportSafetyBridge.test.ts` was already modified before this pass —
  its user/listing evidence tests belong to the concurrent session's work.
