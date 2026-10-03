# F-report — Web Creator Depth Pass (Wave 17)

**Scope:** `web/src/components/{galleria,poster,look,outfits,moodboard,create}/**` + page bodies under `web/src/app/{galleria,poster,look,outfits,moodboards}/`. Boundary files (error/loading/not-found) are agent A's; raw `<img>` sites in `create/` are agent E's — both left untouched.

**Result:** The audit's headline findings (0 `useQuery` in galleria, "card-between-media" arbitrary values, dead states) were largely *measurement-location debt*, not missing capability. Most surfaces already carry the mobile decision grammar. Real fixes were made where violations existed; compliant surfaces documented as compliant. **UPGRADE, never strip** — no live/fixture branch, remote host, or feature was removed.

---

## 1. Galleria — verdict: REAL/LIVE, honest fixture fallback

**Data architecture (correct as-built, verified end-to-end):**

- `src/lib/api/services/galleria.ts` (202 lines) is a **real backend service** mirroring mobile `services/api/galleriaApi.ts` — same four endpoints (`/galleria/editorials`, `/collections`, `/collections/:id`, `/editorials/:id`), same `parse_galleria_*` field names, same cursor pagination.
- `src/app/galleria/page.tsx` owns `useQuery(['galleria', 'home', DATA_MODE])`. The audit's "0 useQuery" counted only the component directory — the page is the orchestrator, matching the codebase's page-owns-query convention.
- **Live mode:** editorials + collections + featured asset pairs fetched in one query; listing details resolved via `listingsService` for items carrying valid `listingId`; archive intentionally empty (no live endpoint — documented in file header and §6 below).
- **Fixture mode:** bundled editorial/collection/archive data + an honest `MediaBadge` "Preview issue" caption — no fabricated live copy.

**Client routes (also real):**

- `collection/[slug]/CollectionClient.tsx` — `useQuery` with server-resolved `initialData` (partial/seed state); media-only items render as non-linkable editorial cards, listing-backed items as `ListingCard`s (mobile's two-way binding preserved); empty → "restocking" `EmptyState`.
- `editorial/[slug]/EditorialClient.tsx` — `useQuery` + `notFound()` on null; fixture fallback in fixture mode; related editorials section.

**States:** page skeleton (`GalleriaSkeleton` — silhouette, no invented content), `StateGate` error+retry, `MemberGate` 401 sign-in, per-section self-omit.

**Fixes:**

- `GalleriaHero.tsx`: `sm:text-[56px]` → `sm:text-editorial-hero`. New `--text-editorial-hero` token in `globals.css` (56px / 58px line / −0.02em / serif 700) — above the `--text-display-large` 40px cap because this is the one editorial-masthead surface; named token, not an arbitrary value.
- `galleria/page.tsx`: "Featured collections" and "Featured pieces" section headers now render only when their lane is non-empty — same self-omit grammar the archive already used (live mode previously rendered an orphaned "Shop the issue" header with an empty body below it).

**Fixture vs live ledger:**

| Lane | Live | Fixture |
|---|---|---|
| Hero editorial | `/galleria/editorials` | `fixtures-media` editorial |
| Collections | `/galleria/collections` | bundled collections |
| Featured pieces | `listingId`-backed, resolved via `listingsService`; media-only = non-linkable editorial card | fixture assets |
| Archive | **no endpoint — omitted, not faked** | `fixtures-media` issues |

---

## 2. Poster — verdict: compliant architecture; hygiene fixes applied

**Viewer (`app/poster/[id]/PosterClient.tsx` + `components/poster/viewer/`):**

- Full-bleed story stage: `AppImage fill` inside a pillarboxed `bg-black` stage (`max-w-[560px]`/`640px` = stage constraint for desktop pillarboxing, **not** card-behind-media — verified). Media reaches the stage edge in the 9:16 column; black bars are the correct desktop story grammar.
- `usePosterWorkflow.ts` owns the live/fixture query, frame timer (cleaned), press-and-hold, options/archive/delete via ConfirmSheet.
- `PosterHotspots` — shoppable tag dots at normalised x/y, `MediaBadge` labels.
- States: loading skeleton, `PosterRemoved`/unavailable, populated; archive page has `StateGate` (loading/error/empty), guest gate, per-filter and search-empty states; activity page (`activity/`) has full gates + per-tab empties + honest "Fixture dataset" caption when `!isLive` (real service path via `socialService.fetchPosterStoryActivity` exists in live mode, with a 401/403 → owner-only wall partial state).

**Fixes:**

- `usePosterWorkflow.ts` + `app/poster/highlight/[id]/page.tsx`: added `useEffect` unmount cleanup for the press-and-hold `holdTimer` ref (previously a pending timeout could fire after unmount). Existing frame-interval cleanup untouched.
- `PosterBottomScrim.tsx`: send button `h-10` → `h-11` (44px effective target); 18px glyph unchanged.
- `PosterHotspots.tsx`: hit area `p-3` (36px) → `p-4` (44px); 12px dot unchanged.

**Icon grammar:** scrim bar 4 primary controls (comment/like/share/options), standard 20–22px glyphs in `text-scrim-*` on-media tokens — within bands, single family (Ionicons via `Icon`).

---

## 3. Look — verdict: compliant; one error-state fix

- `app/look/[id]/LookClient.tsx`: data-driven `aspectRatio` hero (`AppImage fill`, focal point) — media *is* the stage. `aspect-[3/4]` elsewhere is skeleton geometry, not card-behind-media.
- `LookTagCanvas` (create + viewer): pins at normalised x/y on the media itself; canvas-as-media grammar matches mobile.
- States: page skeleton, error/unavailable, item-resolution skeleton (partial), populated.
- `LookCommentsSheet`: **was silently degrading** — `commentsQuery.error` rendered as "No comments yet". Now shows a real error+retry state mirroring `CommentsSheet` grammar (warning icon + `parseApiError` message + Retry button).

**Fix:** `LookTagCanvas.tsx` pin targets 40px → `h-11 w-11` (44px), callout remove button 28px → `h-11 w-11` — glyphs unchanged (16px / 12px).

---

## 4. Outfits — verdict: compliant, no defects

- `OutfitCanvas.tsx`: deliberate flat-lay slot collage — `aspect-[4/5]` grid **is** the composition; media fills each slot cell (`AppImage fill`). Mirrors mobile's slot-preview grammar, not card-behind-media.
- `OutfitCard`: 2×2 cover collage + `MediaBadge` count; delete control is a 44px hit area already (`h-11 w-11`, restrained 17px glyph).
- Hub page: `StateGate` hydration/loading/empty/populated; builder: hydration skeleton + ConfirmSheet; detail: skeleton + `notFound()`.
- `sparkles` in the suggestion UI resolves to `IoBulb` via the icon registry's sanctioned mapping — the banned-metaphor concern is handled at the registry level, no surface change needed.

---

## 5. Moodboard — verdict: compliant architecture; eslint + states + targets fixed

**Hub (`app/moodboards/page.tsx`, ~371 lines):** per-lane states are *correct* as-built — owned-board lane (loading skeleton / error+retry / guest gate), discovery lane (`StateGate`: loading/error/offline/empty/filtered-empty/populated), masonry. A single page-level `StateGate` would *reduce* coverage (one dead lane would blank the live one). Left as-is per §38 partial-state rule.

**Detail (`app/moodboard/[id]/MoodboardClient.tsx`):** `MoodboardSkeleton` / `MoodboardErrorState`+retry / `MoodboardNotFoundState` / `MoodboardPrivateWallState` (via `MoodboardStatusStates`), invite-token acceptance (`useMoodboardInvite` — live contract, honest 410/404/expired toasts), live board query (`useMoodboardLiveQuery` → `socialService.fetchMoodboard` + listing hydration; fixture path via `MOODBOARDS`/`MOODBOARD_ITEM_IDS`).

**Fixes:**

- `MoodboardViewArea.tsx`: removed 4 dead props (`rowIdByListing`, `boardActions`, `trackLive`, `show`) + dead `itemToLayer` import → all 5 eslint warnings cleared. Mutation logic lives in `MoodboardClient`/`useMoodboardItemActions` where the values are actually used; view area is now purely presentational. Call-site props removed in `MoodboardClient.tsx` (out-of-scope dir, required for `tsc`).
- `MoodboardCommentsSheet.tsx`: `commentsQuery.error` previously fell through to "No comments yet" → real error+retry state added.
- `MoodboardVersionsSheet.tsx`: `versionsQuery.isError` rendered as "No versions yet" → dedicated error+retry; 36px restore/rename/delete buttons → `h-11 w-11`.
- `MoodboardCollaboratorsSheet.tsx`: `membersQuery.error` rendered silently empty → error+retry block; member-row action buttons `p-1` (36px) → `h-11 w-11`.
- `useMoodboardCollaboratorsWorkflow.ts`: `removeBusy` state added — remove buttons now `disabled` while their mutation is in-flight (double-tap guard).
- `MoodboardCanvas.tsx` remove buttons, `collab/CollaboratorItem.tsx` + `CollaboratorInviteItem.tsx` respond buttons: all 36–40px → `h-11 w-11` (44px).
- `MoodboardSelectionBar.tsx`: Remove/Cancel text buttons ~30px → `min-h-11` inside the floating pill.
- `detail/MoodboardEditToolbar.tsx` + `CreateMoodboardSheet.tsx` theme swatches: visual swatch stays 24px; press target wrapped to `h-11 w-11` grid center (hit-area ≠ visible-shape rule).
- `detail/MoodboardEditToolbar.tsx` `ToolButton`: `size-9` (36px) → `h-11 w-11`.

**Fixture vs live ledger:**

| Lane | Live | Fixture |
|---|---|---|
| Hub owned boards | `useMoodboards` → API | boardPrefs + `MOODBOARDS` |
| Hub discovery | `useDiscoverMoodboards` → API | `MOODBOARD_LISTS` masonry |
| Detail board/items/positions | `socialService.fetchMoodboard` + `listingsService` hydration | `MOODBOARDS` + `MOODBOARD_ITEM_IDS` + `MOODBOARD_CANVAS` |
| Comments/versions/collaborators | `useMoodboardComments`/`useMoodboardVersions`/`useMoodboardMembers` (each `enabled: isLive`) | fixture rows via `useMoodboardData` |
| Versions sync | `useMoodboardEdits.syncIssues` (local store) | fixture version rows |

---

## 6. Contracts that genuinely don't exist — omitted, never fabricated

- **Galleria archive (live):** no `/galleria/archive` endpoint on either platform — live mode returns `archive: []` and the section self-omits. Fixture issues render only in fixture mode.
- **Galleria editorial items without `listingId`:** render as non-linkable editorial cards (media + name + price only). No fake `/item/` links — mirrors mobile's "media-only" path.
- **`sparkles` icon:** registry maps to `IoBulb` — the mobile-mapped metaphor, kept rather than introducing a banned novelty glyph.

---

## 7. Create — verdict: compliant; hit-target fixes only

- `MediaField.tsx`: `aspect-[4/5]` media field — once media is chosen it fills the field edge-to-edge (`fill`); the field IS the stage. Blob URL revoked on unmount (existing).
- `CreateFlow.tsx`: session skeleton, guest gate, drafts loading/error/empty states; composers (`PosterComposer`, `LookComposer`) validate honestly.
- **No uncleaned timers in create/** — audit's "poster 3 setTimeout/1 clear" was the press-and-hold timer (fixed in §2); `tick()` helpers are inside query fns, not leaks. `usePosterWorkflow`'s `setTimeout`s all in cleaned refs now.
- `CreateCameraSheet`: lazy `dynamic()` wrapper around shared `CameraSheet` — correct code-split pattern.
- `TagSheet.tsx`: `useMyListings` real query with loading skeleton / error+retry / empty states.
- Fixes: `LookTagCanvas` pins + callout-remove → 44px (§3); `MediaField` corner buttons 36px → `h-11 w-11`.
- Raw `<img>` sites in `create/` — agent E's scope, untouched.

---

## 8. Icon grammar audit

- `IconGrammar` tokens in `theme/tokens.ts`: standard 22, metadata 16, badge 12, hero 28.
- Audited all icon call sites in owned dirs: standard controls 18–22px (in-band), metadata 13–16px, badges 12–13px. `size={13}` is the app-wide verified-badge/meta convention — kept for consistency.
- One family throughout (Ionicons via `components/ui/Icon`); filled = selected, outline = resting, per `Icon.tsx`.
- Tool rails ≤4 primaries verified (viewer scrim 4; edit toolbar 4 + overflow sheet; options move to `More`).

---

## 9. Files changed

| File | Change |
|---|---|
| `web/src/app/globals.css` | `--text-editorial-hero` token + `.text-editorial-hero` utility |
| `web/src/components/galleria/GalleriaHero.tsx` | `sm:text-[56px]` → `sm:text-editorial-hero` |
| `web/src/app/galleria/page.tsx` | gate Collections + Featured-pieces section headers on non-empty lanes |
| `web/src/components/poster/viewer/usePosterWorkflow.ts` | unmount cleanup for `holdTimer` |
| `web/src/app/poster/highlight/[id]/page.tsx` | unmount cleanup for `holdTimer` |
| `web/src/components/poster/viewer/PosterBottomScrim.tsx` | send button → 44px target |
| `web/src/components/poster/viewer/PosterHotspots.tsx` | hotspot hit area → 44px |
| `web/src/components/look/LookCommentsSheet.tsx` | real error+retry state (was silently empty) |
| `web/src/components/moodboard/detail/MoodboardViewArea.tsx` | 4 dead props + dead import removed (5 eslint warnings) |
| `web/src/app/moodboard/[id]/MoodboardClient.tsx` | call-site props removed to match (out-of-scope dir, required for tsc) |
| `web/src/components/moodboard/MoodboardCommentsSheet.tsx` | error+retry state added |
| `web/src/components/moodboard/MoodboardVersionsSheet.tsx` | error+retry state; buttons → 44px |
| `web/src/components/moodboard/MoodboardCollaboratorsSheet.tsx` | error+retry state; buttons → 44px |
| `web/src/components/moodboard/useMoodboardCollaboratorsWorkflow.ts` | `removeBusy` in-flight guard |
| `web/src/components/moodboard/MoodboardCanvas.tsx` | remove buttons → 44px |
| `web/src/components/moodboard/collab/CollaboratorItem.tsx` | action buttons → 44px |
| `web/src/components/moodboard/collab/CollaboratorInviteItem.tsx` | respond buttons → 44px |
| `web/src/components/moodboard/MoodboardSelectionBar.tsx` | Remove/Cancel → `min-h-11` |
| `web/src/components/moodboard/detail/MoodboardEditToolbar.tsx` | `ToolButton` → 44px; theme swatches hit-area ≠ visual |
| `web/src/components/moodboard/CreateMoodboardSheet.tsx` | theme swatches hit-area ≠ visual |
| `web/src/components/create/LookTagCanvas.tsx` | pin + callout-remove → 44px |
| `web/src/components/create/MediaField.tsx` | corner buttons → 44px |

---

## 10. Verification

- `npx tsc --noEmit` → **exit 0**
- `npx eslint` over all owned dirs + touched files → **exit 0, 0 warnings** (only a "css not linted" ignore notice for `globals.css`)

## 11. Integration requests

1. **Agent A:** `app/galleria/collection/[slug]/loading.tsx` and `editorial/[slug]/loading.tsx` are thin `PageSkeleton` stubs — the in-page `GalleriaSkeleton`/`CollectionClient` skeletons are richer; consider whether route-level loading should match (your call — boundary files are yours).
2. **Agent E:** `create/` raw `<img>` sites remain as-is per split; `MediaField` is the canonical AppImage field if you need a reference.
3. **Main agent:** `web/src/app/moodboard/[id]/MoodboardClient.tsx` was edited (prop-removal call site) — flag if route-ownership rules require re-attribution.
4. **Icon registry note for all agents:** `size={13}` metadata glyphs are the established convention; don't "fix" to 14 in isolation.
