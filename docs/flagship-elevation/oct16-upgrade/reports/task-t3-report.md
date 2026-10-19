# Task T3 — R4 (P1) idempotent moodboard creation + R5 (P1) truthful scoped search-history clearing

## STATUS: COMPLETE (audited prior work, added missing hook-level coverage, verified end-to-end)

## What was wrong

**R4** — `useMoodboardBoard.loadAll` creates a board eagerly when no route id
exists. The create carried no identity, so a dropped response (timeout, app
kill, offline-queue replay) retried as a brand-new request and each attempt
minted a new UUID server-side — accumulating duplicate "Untitled" boards and
duplicate owner memberships.

**R5** — Settings "Clear search history" removed the *unsuffixed*
`@thryftverse_recent_searches` while every canonical reader/writer used the
scoped `@thryftverse_recent_searches:${userId|guest}` key. The user's actual
recents survived behind a success toast, and the canonical clear swallowed
storage failures.

## Audit of prior work (this lane)

The prior session had already landed the core implementation; I verified each
piece end-to-end and found it correct:

### `frontend/src/services/moodboardCreationSession.ts` (new, verified)

- AsyncStorage-backed record `{ key, boardId }` under
  `@thryftverse_moodboard_creation:${userId|guest}` — persists across remount
  AND app restart (AsyncStorage, not in-memory or sqlite).
- `beginMoodboardCreation` reuses a persisted *unresolved* key (the
  retry/relaunch recovery path) and rotates on a resolved or corrupt record.
- `markMoodboardCreationResolved` stamps the board id rather than deleting —
  a failed stamp write can never resurrect a resolved key; an in-memory
  `spentKeys` set additionally covers same-process remounts.
- Identity-scoped: account B can never inherit account A's pending key.

### `frontend/src/components/moodboard/useMoodboardBoard.ts` (verified)

- New-board branch: `beginMoodboardCreation(currentUserId || undefined)` →
  `createMoodboard(title, theme, { creationKey })` → on throw, recovers via
  `fetchMoodboardByCreationKey(creationKey)` before reporting failure →
  `markMoodboardCreationResolved` only after a board is confirmed. An
  unresolved outcome keeps the key, so the next attempt lands in the same
  server-side dedupe slot.

### `frontend/src/services/moodboardApi.ts` (verified)

- `CreateMoodboardOptions.creationKey` sent on `POST /moodboards`.
- `fetchMoodboardByCreationKey` hits
  `GET /me/moodboards/by-creation-key/:key` with `skipDedup: true` (a fresh
  read, never a shared in-flight GET) and maps 404 → `null` via
  `ApiRequestError.status` — other errors propagate honestly.

### `backend/api/src/routes/moodboards.ts` (verified)

- `creationKey: z.string().trim().min(1).max(120).optional()` on the create
  schema — keyless clients keep the old path.
- Pre-insert replay SELECT on `(creator_id, creation_key, deleted_at IS
  NULL)` returns the original board verbatim (items included).
- The insert itself is race-safe: `INSERT ... ON CONFLICT (creator_id,
  creation_key) WHERE creation_key IS NOT NULL AND deleted_at IS NULL DO
  NOTHING RETURNING id`, then an in-transaction winner SELECT when the
  insert is skipped (bounded 2-attempt loop covering the winner-trashed
  edge); an unresolvable outcome rolls back and 409s rather than returning
  a phantom board. Membership is inserted only on the winning branch —
  retries can never accumulate owner rows.
- `GET /me/moodboards/by-creation-key/:creationKey` (registered before the
  POST, distinct from `/me/moodboards` — no route shadowing) is
  creator-scoped: another user's key is a plain 404.

### `backend/api/src/db/migrations/371_moodboard_creation_key.sql` (+down, verified)

- `creation_key TEXT` + partial unique index
  `moodboards_creator_creation_key_idx ON (creator_id, creation_key) WHERE
  creation_key IS NOT NULL AND deleted_at IS NULL` — exactly matching the
  ON CONFLICT arbiter predicate; soft-deleted boards release their key.
  `deleted_at` confirmed present on `moodboards` (migration 186). Down
  migration drops index + column.

### `frontend/src/services/searchHistory.ts` (verified)

- `subscribeRecentSearches` emitter — writers (`recordRecentSearch`,
  `clearRecentSearches`) notify with the changed scope; throwing listeners
  are isolated.
- `clearRecentSearches` returns `Promise<boolean>` — `true` only when the
  scoped `removeItem` actually resolved; a rejected delete returns `false`
  and emits no notification.

### `frontend/src/hooks/settings/useSettingsActions.ts` (verified)

- `handleClearSearchHistory` calls
  `clearRecentSearches(useStore.getState().currentUser?.id)` — the
  call-time identity resolved exactly how the readers do (`undefined` →
  `'guest'`), not a captured render value. Success toast gated on `true`;
  failure shows `toast.searchHistoryClearFailed`.

### `frontend/src/screens/SearchScreen.tsx` (verified — the one recents surface)

- `reloadRecentSearches` re-reads the scoped list on every focus (a search
  submitted on a pushed surface writes the same key).
- `subscribeRecentSearches` subscription with a scope guard — a Settings
  clear or a write on another mounted surface refreshes the row live; a
  foreign identity's write doesn't churn it.
- The autocomplete's own "Clear" row now clears local state only when the
  delete reports `true`.
- Note: `UnifiedDiscoveryScreen` renders no recents list — it only records
  into the same scoped store via `useDiscoverySearch`, so the R5 acceptance
  ("Search and UnifiedDiscovery show no A recents") is satisfied through the
  shared store + SearchScreen subscription.

## What I added this pass

- **`frontend/src/__tests__/useMoodboardBoardCreation.test.tsx`** (new, 5
  tests) — the missing editor-level R4 coverage. Mounts the real
  `useMoodboardBoard` + real `moodboardCreationSession` against a faked
  AsyncStorage and mocked `moodboardApi`:
  - committed-but-lost create → adopts the orphan via
    `fetchMoodboardByCreationKey`, stamps the resolved record, no error;
  - create fails + lookup finds nothing → honest error, key stays
    unresolved;
  - three mount/retry cycles all send the SAME `creationKey` (one dedupe
    slot) → one board resolved;
  - a resolved session rotates — fresh mount sends a new key;
  - creation identity is scoped per account.

## Tests

- `frontend`: `npx vitest run` on
  `moodboardCreationSession.test.ts` (6), `useMoodboardBoardCreation.test.tsx`
  (5 — new), `searchHistoryScopedClear.test.ts` (7),
  `settingsClearSearchHistory.test.tsx` (4),
  `searchRecentsConsumerRefresh.test.tsx` (4) — **26/26 pass**.
- `backend`: `npx vitest run src/routes/__tests__/moodboardCreationKey.test.ts`
  — **4/4 pass** (three same-key creates → one row + one membership; ON
  CONFLICT winner adoption; orphan recovery + cross-user 404; keyless creates
  stay distinct). Backend route tests use the vitest dialect per
  `vitest.config.ts`/`run-unit-tests.mjs` classification — correct runner.
- `cd frontend && npx tsc --noEmit`: **0 errors in any owned file** (4
  pre-existing errors in concurrent-lane files:
  `liveDirectoryPagination.test.tsx`, `AIPhotoEnhancementScreen.tsx`).
- `cd backend/api && npx tsc --noEmit`: **0 errors**.

## Concerns / handoff notes

1. **Concurrent i18n lane has missing keys (not mine to fix).** The
   uncommitted `useAppTranslation` migration in `SearchScreen.tsx` /
   `SearchAutocomplete.tsx` references keys absent from
   `src/i18n/locales/en.json`: `search.placeholderMarketplace`,
   `search.filters.openSearchHint`, `search.autocomplete.*` (13 keys),
   `search.errors.syncUnavailable`. i18next echoes the raw key (dev warns
   `[i18n] Missing translation key`). i18n was on my do-not-touch list —
   flagging for the i18n lane owner.
2. **`useCommandPalette.loadRecentSearches()`** (hooks/, outside my file
   list) calls `loadRecentSearchStrings()` with no userId → always reads the
   `:guest` scope. Pre-existing scoping bug; a signed-in user's recents never
   reach the palette and a signed-in clear can't affect what it shows.
   Worth a one-line follow-up (`currentUser?.id`).
3. **`useDynamicAlgorithmSignals`** re-reads recents only on
   `currentUser?.id` change — after a clear, a "because you searched" signal
   chip can remain until remount. Not a rendered-history surface so it
   doesn't break the acceptance, but it is a mounted recents reader that
   could also subscribe if the lane wants full invalidation coverage.
