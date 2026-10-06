# Wave 34 — H-4 report: visual-search capability parity (regions[], union facets, aspect, detected chips)

**Scope:** `.flagship/wave33/H-report.md` Surface 1, track H-4. Files touched: `frontend/src/services/listingsApi.ts`, `frontend/src/hooks/visualsearch/useVisualSearchResults.ts`, `frontend/src/hooks/visualsearch/useVisualSearchImage.ts`, `frontend/src/__tests__/visualSearchResults.test.tsx`. Backend untouched — its schema (`backend/api/src/routes/visualSearch.ts:36-135`) is the source of truth and all changes are additive contract alignment.

---

## Item 1 — `regions[]` multi-object framing → **contract-aligned; multi-frame UI documented as a separate build**

### The decision

I read `VisualSearchRegionCropper.tsx` in full before choosing. It is **structurally single-frame**, not merely single-region-by-default:

- One `rect` state + one `rectRef` + one `dragStartRef` (`:120-128`). All five PanResponders (4 corners + 1 move) are closures over that single rect (`:190-225`).
- The scrim is **four concrete panels computed around exactly one rect** (`:399-402`). Multiple framed regions can't be expressed — a multi-object UI needs a different dimming strategy (per-region outlines or a mask), not more panels.
- There is no region-creation gesture vocabulary at all: no "add object" affordance, no tap-to-select-active-frame, no delete. PanResponder grants are first-come on Android, so selecting between overlapping frames would need a responder-arbitration layer that doesn't exist.
- The accessibility model assumes exactly one adjustable region — one `adjustable` frame + four corner handles sharing one `accessibilityValue` (`:404-431`). Multi-frame needs per-frame focus, selection announcements, and an answer to "which of N frames does increment adjust?"

Shipping a half-gesture (e.g. an "add region" button that spawns a second responder set over a scrim built for one) would violate the honesty bar. So per the brief I implemented the **contract side**:

- `visualSearch()` gained an additive `regions?: VisualSearchRegion[]` param, forwarded verbatim (`listingsApi.ts:447-456, 506`). `region` is retained and documented as the legacy singular field.
- `useVisualSearchResults.runSearch` now sends `regions: regionRef.current ? [regionRef.current] : undefined` (`useVisualSearchResults.ts:136-140`) — **behaviour-identical**: the backend resolves `regions.length>0 → effectiveRegions` the same as singular `region` (`routes/visualSearch.ts:714-719`), emits `queryScope:'region'` through the same `onRegionApplied` path, and `multiObject = length > 1` means no spurious `objectIndex` annotations. The request shape is now the shared W26-G contract, so a future multi-frame build only changes the cropper.
- `objectIndexById` — already collected by `visualSearch()` since O27 (`listingsApi.ts:516-540`) — is now plumbed into hook state with the same S20-02 provenance discipline as `matchMethodById`: cleared on error, cache substitution, reset, and image change (`useVisualSearchResults.ts:46-51, 148-155, 188, 217, 265-271, 300-306`). It surfaces as **one quiet clause appended to the existing disclosure line** — `N items matched a secondary framed object` (`:371-381`) — only for displayed items whose best score came from `objectIndex > 0`. No badges, no per-tile chrome. Dormant today (backend only emits `objectIndex` when >1 region was framed, `routes/visualSearch.ts:846-863`), truthful if it ever arrives.

### Separate build required for true multi-frame UI
A real mobile `regions[]` picker needs: region-array state, an "add object" entry point (web uses detected-object tap targets — mobile has no detector, so it'd be draw-a-box or a "+" mode), tap-to-select with responder arbitration, per-region delete, a scrim that can express N holes, and a per-frame screen-reader model. Estimated as its own surface build, not an extension of this file's gesture architecture.

---

## Item 2 — forced 1:1 gallery crop → **shipped**

Removed `allowsEditing: true, aspect: [1,1]` from `launchImageLibraryAsync` (`useVisualSearchImage.ts:31-38`). Verified before removing:

- `git log -S 'aspect: [1, 1]'` traces the line to the screen-deconstruction commit `f0c992ee` — an extraction, with no comment or contract guard. The only earlier pickaxe hits are unrelated web commits.
- The backend has **no aspect constraint**: `visualSearchRegionSchema` is aspect-free `[0,1]` fractions (`:36-45`), and the image is decoded by sharp at whatever aspect arrives.
- The in-app region cropper already contain-fits any aspect (`VisualSearchRegionCropper.tsx:154-163`), so picker-level cropping was redundant *and* harmful — a forced square could crop the query object out before search.

Gallery picks now arrive at native aspect with `quality: 0.92` unchanged. Framing remains a deliberate user step via the cropper, not an imposed square.

---

## Item 3 — union facets (`categories[]`/`brands[]`/`colors[]`) → **documented: kept singular**

`useVisualSearchFilters` is **single-select end to end**: `selectedCategory: string | null`, `selectedColor: string | null`, `selectedStyle: string | null`, `brand: string` (`useVisualSearchFilters.ts:37-43`), and the refinement bar renders one active chip per dimension. Per the brief's own decision rule, single-select state sends the singular fields — `buildFilterPayload` (`:136-154`) already emits `category`/`brand`/`facets.color`, which the backend merges with the plural fields via `dedupeTerms` (`routes/visualSearch.ts:289-301, 517-539, 569-572`).

Sending union arrays today would require either (a) duplicating each singular value into a 1-element plural field — redundant, since the backend ORs them identically — or (b) fabricating secondary values from nonexistent detections. Neither is honest. The plural fields exist for multi-object requests carrying each framed object's *detected* facets; mobile frames one object and detects none. A locked test asserts the singular fields pass through verbatim and that no plural keys are emitted (`visualSearchResults.test.tsx` H-4 suite). If a future multi-select rail or the multi-frame build lands, the payload builder is the only file that changes.

---

## Item 4 — detected-attribute chips → **documented skip (no honest path)**

Web grounds its suggestion chips in `engine/attributeDetector.ts` running over the decoded upload. Mobile has no equivalent engine, and the backend explicitly does not derive per-region facets itself (`routes/visualSearch.ts:119-128`). Shipping coloured chips from filename heuristics or facet-vocabulary guesses would fabricate detections — explicitly barred.

What mobile *does* have, post-33-D/H-3: `refinementGuides` (server-derived dominant facets of the actual match pool) already drive the category/brand rails via `applyServerGuides` (`useVisualSearchFilters.ts:84-134`) — the grounded-chips function is partially served by that contract today. Detected *per-image* attribute chips remain a real capability gap requiring either a backend detection endpoint or an on-device extractor; neither exists.

---

## Verification

- `npx tsc --noEmit` — **zero errors in any touched file**. The run reports errors only in livestream files (`sellerBroadcastBidTelemetry.test.tsx`, `LiveShoppingHomeScreen.tsx`, `LiveStreamSellerScreen.tsx`) — those belong to the in-flight H-1/H-2 track whose dirty tree coexists in this branch; not introduced here and out of scope.
- `npx eslint` on the four touched files — **0 errors**; one pre-existing warning (`mapBackendListingToListing` unused import, `listingsApi.ts:3`) unrelated to this diff.
- `npx vitest run src/__tests__/visualSearchResults.test.tsx` — **14/14 pass** (8 pre-existing + 6 new):
  - `regions: [region]` is sent on apply, `region` never is, and clearing the frame omits the field entirely;
  - singular facet fields forward verbatim with no fabricated `categories`/`brands`/`colors`;
  - `objectIndex > 0` produces the quiet "secondary framed object" clause; `objectIndex === 0` produces none;
  - `launchImageLibraryAsync` is invoked with no `allowsEditing`/`aspect`; the permission-denied path still short-circuits.

## Honest limits

No simulator — gesture feel of the cropper and the gallery pick flow are verified only at contract/unit level. The `regions:[r]` send is behaviour-identical server-side by inspection of `effectiveRegions` resolution; a live backend round-trip was not run.
