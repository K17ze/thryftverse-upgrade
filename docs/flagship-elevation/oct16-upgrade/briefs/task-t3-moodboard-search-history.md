# Task T3 — R4 (P1) idempotent moodboard creation + R5 (P1) truthful scoped search-history clearing

## R4 — Observed path (verbatim)

When no route board ID exists, `loadAll` immediately creates a board (`frontend/src/components/moodboard/useMoodboardBoard.ts:131` area — `createMoodboard` at ~149). Retry re-enters creation. The request has no creation key and the server generates a new UUID (`backend/api/src/routes/moodboards.ts:1008` area). Transactional writes do not make separate retries idempotent.

**Required fix:** authoring-session creation identity with backend uniqueness/replay and lookup recovery; keep the identity until creation outcome is resolved. Client generates a stable creation key per authoring session (persisted so relaunch recovers), sends it on create; backend dedupes on (user, creation key) — replay returns the originally created board; a lookup/recovery path lets the editor find an orphaned board after response loss.

**Migration prefix assigned: 371** if a column/unique index is needed.

**Acceptance:** commit creation, drop response, retry three times and relaunch → one board and one owner membership exist; the editor recovers that board rather than accumulating untitled duplicates.

## R5 — Observed path (verbatim)

Settings removes the unsuffixed `@thryftverse_recent_searches` (`frontend/src/hooks/settings/useSettingsActions.ts:40` area); the canonical owner reads/writes `@thryftverse_recent_searches:${userId|guest}` (`frontend/src/services/searchHistory.ts:4`, clear at `:64`). Actual recents survive while the user sees success. The canonical clear function also swallows persistence failures.

**Required fix:** active-identity scoped clearing through the canonical service (resolve the current userId or 'guest' exactly how searchHistory's own readers do), observable persistence result (clear reports failure instead of swallowing), and refresh/invalidation of mounted recents consumers (find how Search/UnifiedDiscovery load recents — query cache invalidation, emitter, or reload contract; use the existing mechanism).

**Acceptance:** account A clears → Search and UnifiedDiscovery show no A recents; account B untouched; a rejected storage delete does not announce success.

## Ownership

You may modify ONLY: `frontend/src/components/moodboard/useMoodboardBoard.ts`, `frontend/src/services/moodboardApi.ts`, `backend/api/src/routes/moodboards.ts`, `frontend/src/hooks/settings/useSettingsActions.ts`, `frontend/src/services/searchHistory.ts`, the recents-consumer files in `frontend/src/screens/` strictly needed for invalidation (SearchScreen.tsx / UnifiedDiscoveryScreen.tsx — read and patch minimally), new files (creation-key persistence, migration 371, tests), `frontend/src/i18n/locales/en.json` (append-only, feature section).

## Tests + verify

- Vitest: three same-key creates → one board; relaunch recovery; clear scoped per identity; failed delete reports failure; consumers refresh.
- `cd frontend && npx vitest run <files>`; `cd backend/api && npx vitest run <files>`; both `tsc --noEmit` once at end.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t3-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
