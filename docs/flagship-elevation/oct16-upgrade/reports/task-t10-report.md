# Task T10 — R12 (P1) liveH6Contracts test suite cannot execute (i18n mock)

## Status: COMPLETE

## Root cause

`frontend/src/__tests__/liveH6Contracts.test.tsx` mocked `../i18n` (`src/i18n/index.ts`) as a bare `{ t: (key) => key }` object. In this suite's import graph the mock's only real consumer is `src/i18n/i18n.ts` itself: the production-branch service import chain (`liveShoppingApi` → `utils/currency` → `utils/readerLocale` → `../i18n/i18n`) loads the real, unmocked i18n runtime, which reads `EN_TRANSLATIONS` + `ES/FR/DE_TRANSLATION_PATCH` from `./index` at module scope (`buildLegacyResource`, i18n.ts:72, reached via `resources` at i18n.ts:94–108). Vitest's mock proxy threw `No "EN_TRANSLATIONS" export is defined on the "../i18n" mock` during collection, so zero tests ran.

## Fix

Converted the `../i18n` mock to an `importOriginal` partial mock: the real module is loaded (exposing `EN_TRANSLATIONS` and all sibling exports to `i18n.ts`), while `t` keeps its original identity stub — identical observable behavior to the old mock for legacy-`t` callers. No assertion touched; all component copy still resolves through the `useAppTranslation` en.json catalogue mock.

## Files changed

- `frontend/src/__tests__/liveH6Contracts.test.tsx` — `vi.mock('../i18n', ...)` (line ~126) changed from full replacement to `importOriginal` partial mock, with a comment documenting why the real exports must survive.

## Verification

`cd frontend && npx vitest run src/__tests__/liveH6Contracts.test.tsx`

- Before: suite failed at import (`No "EN_TRANSLATIONS" export is defined on the "../i18n" mock`), 0 tests executed.
- After: **16/16 tests passed** (1 file, ~2.8s). Suite executes the production service branch (`__DEV__ = false` re-import) for likes, pinned chat, and buy-now contracts, plus LiveLotDock/LiveChatList component gating — all green, no weakened assertions.

## Concerns

- None blocking. `react-test-renderer` deprecation warnings on stderr are pre-existing harness noise, unrelated to this fix.
