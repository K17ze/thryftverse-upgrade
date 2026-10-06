# Wave 33 — D report: O8 mobile long-press visual-search parity (verify + complete)

A prior agent partially implemented O8 and its work was committed wholesale
inside `8b95cbbd`. This pass audited the landed state, completed the
half-wired surfaces, and verified the contract end-to-end. Verdict: the
landed gesture/component work was correct but **incomplete** — the shared
`onMediaLongPress` / `onSearchImage` props existed with no caller passing
them, so the PDP had dead wiring. That is now closed.

## API contract (verified end-to-end)

- `POST /visual-search` — `backend/api/src/routes/visualSearch.ts:52-53`
  accepts `{ imageUrl?: z.string().url(), imageBase64?: string, region?, facets?, ... }`.
  Remote URIs are fetched server-side (`safeFetchMediaBuffer`, line 365);
  local captures go as base64.
- Mobile caller: `frontend/src/services/listingsApi.ts:346` `visualSearch()`
  POSTs JSON `{imageUrl, imageBase64, ...}` — matches web's
  `web/src/lib/api/services/visualSearch.ts:172` `runVisualSearch()` exactly
  (same endpoint, same JSON body, same response shape). No multipart upload
  on either platform.
- Web parity reference: `web/src/components/feed/FeedItemMenu.tsx:142`
  "Find visually similar" → `/search/visual?image=<cover>` (remote URL seed).

## Entry points — landed vs completed

| Surface | Path | State |
|---|---|---|
| Home feed tile | long-press tile → peek card → "Search image" row → `VisualSearch{initialImageUri: posterUri \|\| uri}` | Landed (`HomeScreen.tsx:598-606, 791-806`) — verified |
| Discover feed tile | long-press tile → feed-control sheet → "Search image" row → seed `images[0]` | Landed (`DiscoverScene.tsx:335-345, 753-768`) — verified |
| Unified discovery tile | same sheet idiom, seed `images[0]` | Landed (`UnifiedDiscoveryScreen.tsx:483-490`) — verified |
| PDP main image | long-press media page → overflow sheet → "Search image" row → VisualSearch | **Was half-wired — completed this pass** |
| Livestream lot still | `LiveItemSheet` lot image → long-press → VisualSearch seeded with `lot.imageUri` | **Missing — added this pass** |

### PDP completion detail (ItemDetailScreen.tsx)

- `pressedMediaItem` state records the page the long-press actually touched
  (`CommerceMediaStage` passes the pressed `ProductMediaItem` up, so the
  seed is the touched photo, not the pager's last-reported index).
- `onMediaLongPress` → haptic + `overlay.open.overflow()` — the media
  context-menu tier opens the same "More actions" sheet the ⋯ rail opens.
- ⋯-rail open clears `pressedMediaItem`, so that path seeds the currently
  displayed page (`mediaItems[media.activeIndex]`).
- `ItemDetailSheets onSearchImage` is supplied only when the target resolves
  to a scorable still: image → `uri`; video → `posterUri ?? null` (the
  backend cannot decode a stream URI); otherwise the row is omitted per the
  prop's contract.
- Seed contract matches web's FeedItemMenu: a remote `imageUrl`.

### Livestream lot still (LiveItemSheet.tsx + LiveStreamViewerScreen.tsx)

- `LiveItemSheet` gains `onSearchImage?: () => void`; the lot still is
  wrapped in a plain `Pressable` (not `AnimatedPressable` — a lone tap has
  no action and must not fire a press haptic) with `onLongPress`, disabled
  when no seed exists, `imagebutton` role + hint when it does.
- Viewer screen supplies it when `currentLot.imageUri` is non-empty: closes
  the sheet, navigates `VisualSearch{initialImageUri}`.

### VisualSearchScreen re-seed fix (VisualSearchScreen.tsx:99-111)

`useVisualSearchImage` reads `initialImageUri` once via `useState`. A later
`navigate('VisualSearch', …)` that pops back to an already-mounted instance
(VisualSearch → result PDP → long-press → Search image) updates
`route.params` but never re-seeded — the stale photo would remain. Added an
effect that re-seeds `imageUri` when the param changes; the hook's existing
image-change effect then aborts the pending request, clears the framed
region and re-runs the search.

## Screens verified

- `VisualSearchScreen` reads `route.params?.initialImageUri` (line 40),
  auto-runs `runSearch` on seed (lines 100-105), and `useVisualSearchResults`
  sends remote seeds as `imageUrl` / local captures as base64 with AbortController
  + monotonic sequencing (`useVisualSearchResults.ts:94-188`). Loading /
  error / empty / offline / partial states all render via `VisualSearchResults`.
- Gesture safety: `MediaPage` long-press is `.enabled(Boolean(onLongPress))`,
  400ms dwell, 12px max distance, raced against `Exclusive(doubleTap, singleTap)`
  and `pan`, simultaneous with `pinch` (`CommerceMediaStage.tsx:194-208`) —
  cannot steal paging or zoom. Accessibility action `longpress` also fires it.

## Deliberately skipped surfaces (gesture fights / no still to seed)

- **PDP video pages** (`VideoPage`): playback chrome; no `onLongPress` wired
  by design. A video active-page seed still resolves via `posterUri`.
- **PDP fullscreen viewer** (`media.openViewer`): pinch-zoom/pan context.
- **Livestream live video plane** (`LiveKitVideoSurface`): a stream has no
  fetchable frame; the lot still in `LiveItemSheet` is the honest seed.
- **LiveStreamReplayScreen**: dominant media is `ReplayPlayer` (scrub/playback
  gestures); the dead agent's only change there was an a11y color token.
- **ChatMediaPreviewScreen / PosterViewerScreen / CollectionDetailScreen /
  CoOwnFeaturedAsset / livestreamUtils**: the +2-line diffs were 33-A
  contrast-token changes, not O8 scope.
- **LookDetailHero / LookMediaCarousel**: separate carousel implementation
  (not `CommerceMediaStage`); look media is editorial, not listing media.

## Remaining parity gaps (documented, not wired — out of named scope)

- **AuctionDetailScreen / AuctionDetailHero**: `CommerceMediaStage` consumer;
  `onMediaLongPress` unwired and `AuctionOverflowSheet` has no "Search image"
  row. Wiring path: pass-through prop on the hero → open overflow, plus a row
  in `AuctionOverflowSheet` seeded from `auctionMediaItems[fullscreenMediaIndex]`.
- **AssetDetailScreen (co-own)**: same shape — `CommerceMediaStage` at line
  1033, overflow sheet inside `AssetDetailModals`; no seed row exists.
- **Feed tile *media* vs tile**: parity is tile-level (long-press opens
  sheet/peek containing the row) — same granularity as web's FeedItemMenu.
  Per-photo-in-tile long-press does not exist on either platform.

## Checks

- `npx tsc --noEmit` — clean (also clean pre-edit; the dead agent left no breakage).
- `npx eslint` on all touched files — 0 errors; warnings are the repo's
  pervasive `i18next/no-literal-string` style warnings, consistent with peers.
- `vitest` — visualSearchResults, flagshipProductionDetailPass,
  stateTruthfulnessRepairs, pkg09CommerceSurfaces, structuralArchitecture,
  directDetailFlagshipClosure: all pass. One pre-existing failure in
  `productDetailFlagshipReconstruction.test.ts` (`CoOwnOrderBook`
  `numberOfLines={2}` source assertion) — confirmed failing on HEAD with
  this work stashed; unrelated to O8.

## Files changed this pass

- `frontend/src/screens/ItemDetailScreen.tsx` — pressed-media state,
  `handleMediaLongPress`, seed resolution, `onMediaLongPress`/`onSearchImage` wiring.
- `frontend/src/screens/VisualSearchScreen.tsx` — re-seed effect for
  pop-back navigation with a new `initialImageUri`.
- `frontend/src/components/livestream/LiveItemSheet.tsx` — `onSearchImage`
  prop + long-press on the lot still.
- `frontend/src/screens/LiveStreamViewerScreen.tsx` — supplies `onSearchImage`
  seeded with `currentLot.imageUri`.
