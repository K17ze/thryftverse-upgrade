# Wave 18 · E — Media & Timers (inbox / visualsearch / media / livehost / poster / look)

## Scope re-measure

- Raw `<img>` in scope at wave start: **10 sites** — inbox 8
  (GroupAvatarMosaic, GroupInfoHero, EditGroupSheet, SharedMediaGrid,
  MediaAttachment ×2, StagedAttachmentPreview, MediaLightbox),
  visualsearch 2 (VisualSearchRegionPicker, VisualSearchQueryPanel).
  `media/SortablePhotoStrip` already routed through `AppImage` (prior
  wave); its `<img` hit was a comment only.
- `setTimeout`/`setInterval` sites in scope: most already cleaned in
  prior waves (verified individually — see below). Remaining uncleaned:
  `PollBlock`, `useConversationListWorkflow`, `SortablePhotoStrip`, and
  the five module-level `tick` fixture-latency helpers.

## `<img>` sweep

### Converted → AppImage (8 sites, 7 files)

| File | Notes |
|---|---|
| `inbox/GroupAvatarMosaic.tsx` | `isLocalUri` branch collapsed — AppImage's internal blob/data fallback covers staged picks; dead helper removed. |
| `inbox/GroupInfoHero.tsx` | Cover banner → AppImage (`fill`, sizes kept); dead `isLocalUri` helper removed. |
| `inbox/EditGroupSheet.tsx` | Cover preview → AppImage (`fill` + `h-24` frame); dead `isLocalUri` helper removed. |
| `inbox/SharedMediaGrid.tsx` | Local-media `<img>` merged into the AppImage branch — identical output (AppImage renders plain img for blob:/data:). |
| `inbox/bubble/MediaAttachment.tsx` | Both `isLocalMediaUri` branches → AppImage `aspectRatio={4/3}` — now matches the remote branch's reserved frame (removes a bubble-height CLS gap for staged local media); dead import removed. |
| `inbox/composer/StagedAttachmentPreview.tsx` | Staged blob preview → AppImage `fill` inside the existing fixed 56px frame (`sizes="56px"`). |
| `visualsearch/VisualSearchQueryPanel.tsx` | Blob preview → AppImage `aspectRatio={0.8}` (was `aspect-[4/5]` object-cover — same geometry, reserved before decode). |

### Kept raw `<img>` (2 sites — documented in-file)

| File | Reason |
|---|---|
| `inbox/media/MediaLightbox.tsx` | Local-URI branch is contain-fit at intrinsic size (`max-h-[78dvh] max-w-full`). AppImage's local branch renders `h-full w-full object-cover` inside a fixed frame — would crop portrait blob picks instead of letterboxing. Comment added. |
| `visualsearch/VisualSearchRegionPicker.tsx` | Measurement surface: scrim/frame overlay is positioned as fractions of the rendered element's rect and pointer coords map 1:1 onto image pixels; the frame height IS the image's natural aspect (`h-auto w-full`). AppImage's reserved-ratio wrapper can't express "size to whatever this upload is". Comment expanded. |

## Timer hygiene

### Fixed (3 component-level sites)

- `inbox/bubble/PollBlock.tsx` — in-flight marker `setTimeout(400)` → `useTimeoutRef().scheduleTimeout` (cleared on unmount).
- `inbox/list/useConversationListWorkflow.ts` — deferred focus-park `window.setTimeout(0)` inside the block-write `.then` → `scheduleTimeout`.
- `media/SortablePhotoStrip.tsx` — `announceTimer` cleared before re-set but never on unmount; added unmount cleanup effect.

### Fixed (5 fixture-latency `tick` helpers)

Each `tick` is a `new Promise(r => setTimeout(r, ms))` inside a
react-query `queryFn`. Now accept the query's `AbortSignal` (v5 passes
`{ signal }` to `queryFn`): on abort (cancel/GC on unmount,
`cancelQueries`) the pending timer is `clearTimeout`'d and the promise
resolves — delay semantics unchanged on the happy path.

- `inbox/useConversationAgents.ts` — `await tick(signal)`
- `poster/viewer/usePosterWorkflow.ts` — `await tick(signal)`
- `poster/activity/PosterActivityPrimitives.tsx` (+ `usePosterActivityWorkflow.ts` caller)
- `look/LookCommentsSheet.tsx` — `await tick(signal)`
- `look/RelatedLooks.tsx` — `await tick(signal)`

### Verified already-clean (no change)

- `inbox/panel/useChatStreamNavigation.ts` — flashTimer cleared on re-arm, thread change, and unmount.
- `inbox/panel/OfferCardRow.tsx` — 30s offer-clock interval has cleanup.
- `inbox/composer/useVoiceRecorder.ts` — elapsed interval has cleanup; recorder/mic unmount teardown present.
- `inbox/composer/useTypingSignal.ts` — both timers cleared via `clearTypingTimers` + unmount stop.
- `inbox/bubble/VoiceAttachment.tsx` — transcript poll interval has `dead` flag + `clearInterval`.
- `livehost/broadcast/useHostChatModeration.ts` — chat resync interval has cleanup.
- `livehost/HostLiveRoom.tsx` — both intervals + `endTimerRef` all cleaned.
- `livehost/HostChatPanel.tsx` — per-line `setTimeout` array cleared in effect cleanup.
- `livehost/room/ElapsedClock.tsx` — interval cleaned.
- `poster/viewer/usePosterWorkflow.ts` — frame-progress `setInterval` and `holdTimer` already had cleanups.

## Reduced motion

- `inbox/media/MediaLightbox.tsx` — lightbox `<video autoPlay>` → `autoPlay={!useReducedMotion()}`. Controls stay live; reduced-motion viewers get a paused player.
- Camera-viewfinder `autoPlay` sites deliberately left: `media/CameraSheet.tsx`, `visualsearch/VisualSearchCamera.tsx`, `livehost/HostBroadcastRoom.tsx`, `livehost/room/HostBroadcastBackstage.tsx` — the live preview IS the feature (capture/broadcast framing); suppressing autoplay would break the function, not defer decoration.
- `poster` progress interval is the story auto-advance clock (functional, not decorative).
- CSS animation/transition sites (`animate-pulse` typing/recording dots, `animate-spin` upload ring, `transition-*`) are covered by the global `prefers-reduced-motion` squash in `globals.css` (per `lib/motion/GOVERNANCE.md` — do not re-implement per component).

## Verification

- `cd web && npx tsc --noEmit` → exit 0.
- `npx eslint` on all 18 touched/inspected files → exit 0.
- No `next build`/`next dev` run, per constraints.
