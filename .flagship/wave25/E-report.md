# W25-E — Mobile parity gaps — report

Status: DONE (both requirements implemented; item 2 was NOT blocked — a mobile
visual-search surface exists and accepts a remote image seed).

## Requirement 1 — Live lot extension budget

**Contract finding:** `LiveLot.extensionCount` is already on the wire contract
(`services/liveShoppingApi.ts:1341`, mapped at `:602`) and is kept live by
`useLiveStreamSession.ts:155,196-198,224-226` and `useLiveBidActions.ts:80,113`.
It was simply never rendered. The "max (5)" is the fixed backend constant
`LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS = 5`
(`backend/api/src/routes/liveLotEngine.ts:128`); there is no per-lot
`maxExtensions` field on the live-lot wire contract, so the frontend mirrors the
constant (documented in the helper's doc comment).

**Changes:**

- `frontend/src/components/livestream/livestreamUtils.ts`
  - Added `LIVE_LOT_MAX_EXTENSIONS = 5` (mirrors the backend constant).
  - Added `formatExtensionBudget(extensionCount)` → `'ext n/5'` while budget
    remains, `'final'` once exhausted, `null` before the first extension so an
    un-extended lot stays quiet.
  - Added `describeExtensionBudget(extensionCount)` → full-grammar screen-reader
    phrasing (`'extended 2 of 5 times'` / `'extension budget exhausted'`).
- `frontend/src/components/livestream/LiveLotDock.tsx`
  - Countdown now renders `1:23 · ext 2/5` and `1:23 · final` — the terse
    `·`-separated grammar already used by the dock/auction logic
    (`auctionDetailLogic.ts` resolveBidRule style). No suffix renders when no
    extension has been spent, matching the file's show-less copy conventions.
  - Accessibility: the extension state is appended to the lot pressable's
    `accessibilityLabel` (`View X details, extended 2 of 5 times`). It lives on
    the pressable because the labelled pressable aggregates/hides its children —
    a label on the inner Text would never be announced. The extension count
    changes rarely, so the label stays stable (the ticking clock itself is
    deliberately not in the label).

## Requirement 2 — Long-press "Search image"

**Surface found (not blocked):** `VisualSearchScreen.tsx` is the mobile
visual-search surface; route param `VisualSearch: { initialImageUri?: string }`
(`navigation/types.ts:366`). `useVisualSearchImage` seeds `imageUri` state from
`initialImageUri` and the screen auto-runs `runSearch()` on mount
(`VisualSearchScreen.tsx:99-105`). Remote `https:` URIs are passed through to
the backend as `imageUrl` (`useVisualSearchResults.ts:104-111`), so seeding
with a listing tile's remote photo works end-to-end with no fabrication.

**Changes in `frontend/src/screens/UnifiedDiscoveryScreen.tsx`:**

- Added `handleSearchImage` (~line 483): reads `feedbackItem.images[0]` as the
  query seed, haptic + dismiss + `navigation.navigate('VisualSearch',
  { initialImageUri })`. Early-returns when the tile carries no image.
- Added a "Search image" row to the long-press feed-control sheet
  (~line 752): `images-outline` AppIcon, textPrimary, same
  `feedbackStyles.sheetRow` idiom, `accessibilityLabel` + `accessibilityHint`
  matching the other rows. Rendered only when `feedbackItem.images[0]` exists —
  no dead affordance on image-less tiles.
- Updated the sheet's header comment to describe four actions.

## Verification

- `cd frontend && npx tsc --noEmit` — clean (exit 0, no output).
- `npm run lint:design-tokens` — passes; the 5 reported warnings are
  pre-existing in untouched files (CoOwnAssetProspectus, ReturnCaseActions,
  GalleriaEditorialScreen).

## Files changed

- `frontend/src/components/livestream/livestreamUtils.ts`
- `frontend/src/components/livestream/LiveLotDock.tsx`
- `frontend/src/screens/UnifiedDiscoveryScreen.tsx`

## Concerns / notes for parent

- The "5" is mirrored as a frontend constant because the `LiveLot` wire contract
  carries only `extensionCount`, not `maxExtensions`. If the backend budget is
  ever made configurable per session/lot, the wire contract should gain the
  field and the helper updated — flagged in the constant's doc comment.
- "Search image" is placed first in the sheet (constructive action above the
  suppression group); reordering is a one-line move if the campaign prefers it
  last.
- No i18n keys were added — the new copy follows the file's existing hardcoded
  English convention (e.g. `accessibilityLabel="Complete checkout for won
  lot"`); `formatClock` output is locale-free.
- No commits made; changes left in the working tree.
