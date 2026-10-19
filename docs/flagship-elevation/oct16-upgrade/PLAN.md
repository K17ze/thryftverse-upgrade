# Oct 16 Upgrade Campaign — Comparative Research Findings Implementation

Plan file for SDD ledger. Source spec: `docs/research/apk-comparative-engineering-report-2026-10-16.md` (R1–R17, Section 11 ordering).

## Global Constraints (binding on all tasks)

- Repo root: `C:/Users/User/Desktop/thryftverse-upgrade`. Frontend: `frontend/` (RN/Expo + vitest). Backend: `backend/api` (Fastify + Postgres, `node:test`/`vitest` unit tests, migrations at `src/db/migrations/`).
- **Working tree is dirty with 534 files of prior uncommitted work. Never revert, reformat, or overwrite unrelated changes.** Touch only owned files.
- **No commits, no pushes, no merges.** Leave changes in the working tree.
- **No subagent dispatch by implementers.** No reviewer spawning.
- **Docker/Postgres is DOWN.** No `test:integration`. Use unit/vitest suites only.
- i18n: new user-visible copy goes through `t()`; shared file `frontend/src/i18n/locales/en.json` may be edited ONLY to append keys inside the feature's own section (shared file — use unique anchors, keep JSON valid).
- Migrations use assigned prefixes only. New migration = `NNN_name.sql` + `NNN_name_down.sql`; follow existing conventions (idempotent guards, honest down notes). Never modify an applied migration.
- Code: match repo conventions; type-safe; no `any` to silence; no decorative comments; compact; no over-abstraction.
- Verification each task must run: the task's new/updated tests + `npx tsc --noEmit` for the touched package (frontend or backend/api).

## Wave 1 — parallel implementers (disjoint file ownership)

| Task | Finding | Owner scope |
|---|---|---|
| T1 | R2 (P0) + R6 (P1) | `frontend/src/services/liveShoppingApi.ts`, `frontend/src/hooks/livestream/useLiveBidActions.ts`, `frontend/src/screens/LiveShoppingHomeScreen.tsx`, `backend/api/src/routes/streaming.ts` |
| T2 | R3 (P1) | `backend/api/src/workers/handlers/auctionSweepHandler.ts`, `backend/api/src/lib/workerRuntime.ts`, `backend/api/src/routes/auctions.ts`, new outbox worker/lib, migration 367 |
| T3 | R4 (P1) + R5 (P1) | `frontend/src/components/moodboard/useMoodboardBoard.ts`, `frontend/src/services/moodboardApi.ts`, `backend/api/src/routes/moodboards.ts`, `frontend/src/hooks/settings/useSettingsActions.ts`, `frontend/src/services/searchHistory.ts`, recents consumers, migration 371 |
| T4 | R7 (P1) | `frontend/src/screens/SellerHubScreen.tsx` + its hooks |
| T5 | R8 (P1) | `backend/api/src/routes/coOwn.ts`, trust projections, migration 372 |
| T6 | R9 (P2) | `frontend/src/hooks/wallet/useConvertSubmission.ts`, `frontend/src/services/walletApi.ts`, conversion backend route owner |
| T7 | R10 (P2) + R11 (P2) | `backend/api/src/routes/ugcReports.ts`, `frontend/src/services/ugcReportsApi.ts`, `backend/api/src/support/actionBroker.ts`, `backend/api/src/routes/support.ts`, migration 368 |
| T8 | R15 (P2) + R16 (P2) | `backend/api/src/routes/searchExtended.ts`, `backend/api/src/lib/promotionServing.ts`, `backend/api/src/search/evalRunner.ts`, `backend/api/src/search/evalJudgements.ts`, `backend/api/scripts/run-search-eval.ts` |
| T9 | R17 (P2) | `frontend/modules/thryft-video-export/**` |
| T10 | R12 (P1) | `frontend/src/__tests__/liveH6Contracts.test.tsx` (mock fix only) |
| T11 | R1 (P0) | `backend/api/src/lib/commercePayments.ts`, `backend/api/src/index.ts`, `backend/api/src/lib/commercePayments.test.ts`, migration 369 if needed |

## Wave 2 — after T11 lands (index.ts ownership)

| Task | Finding | Owner scope |
|---|---|---|
| T12 | R13 (P1) + R14 (P1) | `backend/api/src/routes/refunds.ts`, `backend/api/src/index.ts`, new durable-inbox lib + worker, migration 370 |

## Review protocol (adapted SDD — no-commit mode)

- Per task: baseline snapshots in `baseline/<task>/`; implementer report in `reports/`; task reviewer gets brief + report + per-file diffs (baseline vs current).
- Reviewer verdicts: spec compliance + code quality. Fix loop via resume; cap 5 rounds; adjudication rules per SDD.
- Final whole-branch review over the full change set after all tasks.

## Status

Wave 1 dispatched. See progress.md ledger.
