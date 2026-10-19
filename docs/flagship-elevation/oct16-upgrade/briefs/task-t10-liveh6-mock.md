# Task T10 — R12 (P1) liveH6Contracts test suite cannot execute (i18n mock)

## Observed path

`frontend/src/__tests__/liveH6Contracts.test.tsx` fails during import: `No "EN_TRANSLATIONS" export is defined on the "../i18n" mock` (vitest, 2026-10-16 16:01 run — 4 of 5 targeted suites passed, this one errored at import). Chain: test mocks `../i18n` as `{ t: (key) => key }` (line ~126), but `src/utils/readerLocale.ts:21` → `src/i18n/i18n.ts:72` (`buildLegacyResource`) reads `EN_TRANSLATIONS` from the real module, which the mock swallows.

**Required fix:** align the test's module mocks with actual module contracts — the `../i18n` mock must expose what its consumers import (e.g. `EN_TRANSLATIONS` sourced from `../i18n/locales/en.json` — the file already `require`s en.json at line ~96 — or an `importOriginal` partial mock). Do not suppress errors, and do not weaken the suite's assertions. Keep the suite actually exercising the H-6 contracts it documents (likes / buy-now / pinned chat on the production service branch).

**Acceptance:** `cd frontend && npx vitest run src/__tests__/liveH6Contracts.test.tsx` executes the suite's tests to completion (pass or legitimately-fixed failures — no import error).

## Ownership

You may modify ONLY: `frontend/src/__tests__/liveH6Contracts.test.tsx`. If a supporting mock helper file is needed you may create one under `frontend/src/__tests__/`. Nothing else.

## Report

Write report to `docs/flagship-elevation/oct16-upgrade/reports/task-t10-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
