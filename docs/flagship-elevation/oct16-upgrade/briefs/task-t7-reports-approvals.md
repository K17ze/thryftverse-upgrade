# Task T7 — R10 (P2) report evidence truncated + R11 (P2) support approval expiry unenforced

## R10 — Observed path (verbatim)

`backend/api/src/routes/ugcReports.ts` (~106-115) appends evidence URLs after details, then truncates the combined string to 2,000 characters. A valid maximum-length note discards attachment references while the request succeeds. Client: `frontend/src/services/ugcReportsApi.ts:49`.

**Required fix:** persist structured evidence references separately (dedicated column/table — `consumer_reports` schema; check `recordConsumerReport` in the codebase), verify ownership/readiness of referenced media, and make attachment rejection explicit (per-attachment recoverable error). Do not silently treat lost evidence as accepted. Keep the 2000-char cap on `details` itself.

**Migration prefix assigned: 368** for the evidence column/table.

**Acceptance:** longest valid note plus multiple attachments survives as separate fields; bad/unready media rejected per attachment with a recoverable result.

## R11 — Observed path (verbatim)

Proposals receive expiry, but confirmation checks only proposed state (`backend/api/src/support/actionBroker.ts:89`, `:154` — `confirmActionProposal` sets state='confirmed' WHERE state='proposed' with no `expires_at` check). Sampled source contains no call sites for proposal creation/execution-result recording beyond declarations; confirmation is routed (`backend/api/src/routes/support.ts:601`).

**Required fix:** atomically validate expiry, target/resource version, ownership and policy on confirm; establish explicit executor/result/audit lifecycle (confirmed → executing → completed/failed with recorded outcome + audit trail) before exposing consequential approval. Duplicate execution must replay its outcome, not re-execute.

**Acceptance:** expired and stale-version approvals cannot confirm or execute; duplicate execution replays its outcome; UI/API distinguishes confirmed, executing, completed and unresolved.

## Ownership

You may modify ONLY: `backend/api/src/routes/ugcReports.ts`, `frontend/src/services/ugcReportsApi.ts`, `frontend/src/screens/ReportScreen.tsx` (only if evidence UX needs a minimal change), `backend/api/src/support/actionBroker.ts`, `backend/api/src/routes/support.ts`, new lib files, migration 368 files, test files. Do NOT touch `backend/api/src/index.ts`.

## Tests + verify

- Unit tests: max-length note + attachments persist separately; per-attachment rejection; confirm rejects expired proposal; stale resource_version rejected; duplicate execution replays.
- `cd backend/api && npx vitest run <files>`; `cd frontend && npx vitest run <files>`; `tsc --noEmit` for touched packages.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t7-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
