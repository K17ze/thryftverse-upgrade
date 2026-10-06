# Wave 32 — B report: natural-dims media contract (O4)

Branch: `feat/product-detail-contract-media-device-closure`
Scope: open finding **O4** — no per-image `naturalWidth`/`naturalHeight`
contract, so CLS could not be verified for arbitrary imagery and media
crops carried no art-direction signal. Additive typing only; no builds or
dev servers — verified with `npx tsc --noEmit` + `npx eslint` +
`node scripts/anti-patterns.mjs`. Nothing committed.

---

## What already existed (finding vs. reality)

The listing path was further along than the finding implied:

- `ListingMediaRecord` (`web/src/lib/contracts/domain.ts`) already carried
  optional `width`/`height` + `focalPoint` + `lqip` + `derivatives`, and
  `Listing`/`DiscoveryListingSummary` already carried `mediaAspectRatio` /
  `mediaWidth` / `mediaHeight`, all threaded by `mappers.ts`
  (`collectMediaRecords`, `mapBackendListingToListing`).
- `resolveListingMediaAspectRatio` (`lib/utils/media.ts`) already resolved
  primary-media aspect from `mediaAspectRatio` → `mediaWidth/Height` →
  record `width/height`, and `unitRatio` + `PdpGallery`/`ProductTile` reserve
  their boxes from it.

**The real gap:** the per-image dims contract existed only on `media[]`
records and the row-level primary. Everything else that renders an image
through an authored aspect box — look/poster/moodboard/editorial feed
units, `Look`/`Poster`/`Moodboard` entities, live-session and galleria
covers — had *no* natural-dims fields at all, the feed mappers dropped the
serve-stamped `mediaAspectRatio`, and `AppImage` could not reserve a box
from dims alone (a caller with `width`/`height` but no `aspectRatio` got a
0-height wrapper → CLS).

## Contract shape (additive, optional everywhere)

```ts
// domain.ts — image-bearing covers/feed units
Look.coverWidth / coverHeight          Poster.coverWidth / coverHeight
Moodboard.coverWidth / coverHeight
LookFeedUnit.coverWidth / coverHeight  PosterFeedUnit.coverWidth / coverHeight
MoodboardFeedUnit.coverWidth / coverHeight
EditorialFeedUnit.mediaWidth / mediaHeight   // mediaUri, not a "cover"

// fixtures-media.ts — media-department covers
LiveSession.coverWidth / coverHeight
GalleriaHero.mediaWidth / mediaHeight        // mediaUri hero, not a cover
GalleriaCollection.coverWidth / coverHeight
GalleriaArchiveIssue.coverWidth / coverHeight
```

Naming follows the existing convention (`mediaWidth`/`mediaHeight` for
`media[]`-adjacent payloads, `coverWidth`/`coverHeight` for `coverUri`
fields) rather than DOM `naturalWidth`/`naturalHeight`, so the wire and the
render prop read the same fact. `AppImage` exposes them as
`naturalWidth`/`naturalHeight` — the DOM meaning — and documents the rule:

- **Declared ratio wins.** `aspectRatio` / `coverAspectRatio` / a fixed
  `aspect-*` slot is the authored crop. Dims never override it — the crop
  is authored, not accidental, so nothing distorts.
- **Dims fill the gap.** With no declared ratio, `AppImage` derives the
  box from `naturalWidth/naturalHeight` (previously it emitted no
  `aspect-ratio` at all → collapse). Non-fill and local-`<img>` renders
  emit real `width`/`height` attrs; `fill` renders keep the box.
- **Null means unmeasured.** No fixture, mapper, or component fabricates a
  plausible-looking number — `null`/`absent` stays `null`/`absent`.

New helpers in `lib/utils/media.ts` — shared, single-source semantics:

- `resolveCoverAspectRatio(declaredRatio, w, h)` — declared wins, dims
  fill, `null` otherwise.
- `resolveListingMediaDims(listing)` — cover record dims → row-level dims.
- `getMediaRecordForUri(media, uri)` — per-image record lookup so galleries
  resolve the *active* frame's dims/focal/LQIP instead of borrowing the
  cover's.

## Threading (wire → domain)

| Site | Change |
|---|---|
| `services/feed.ts` `mapFeedRow` | look/poster read `coverAspectRatio`/`aspectRatio` (`coverAspectRatio`, `aspect_ratio`, `mediaAspectRatio`, envelope `row.mediaAspectRatio`) and `coverWidth`/`coverHeight` — previously dropped entirely. Moodboard keeps `aspectRatio: null` (the serve's 1.0 is a placeholder — existing honesty comment) but now threads `coverWidth`/`coverHeight`. |
| `services/social.ts` | new `numOrNull` helper; `mapLookRow`, `mapPosterRow`, `mapMoodboardRow` read `coverWidth/Height` + `mediaWidth/Height` + snake_case aliases — null when the wire omits them. |
| `services/live.ts` | `BackendStreamRoom` gains optional `thumbnailWidth/Height` (+ snake_case); `mapRoom` → `LiveSession.coverWidth/Height`. |
| `api/client.ts` | fixture + live unit assembly copy `coverWidth`/`coverHeight` entity → feed unit. |
| `components/look/RelatedLooks.tsx` `toUnit` | copies `look.coverWidth/Height` → `LookFeedUnit`. |

Fixture data: **no dims were fabricated.** Every fixture image is a remote
`images.unsplash.com` URL; the stored-file pixel dims are genuinely unknown
(`fit=crop&w=N` requests a rendition width, it is not the source's natural
geometry). All `coverWidth`/`coverHeight`/`mediaWidth`/`mediaHeight` fields
stay absent on fixture rows — the existing authored `aspectRatio` values
remain the declared crops.

## Render sites updated

| Site | What changed |
|---|---|
| `ui/AppImage.tsx` | `naturalWidth`/`naturalHeight` props; box ratio = `aspectRatio ?? w/h`; `useFill = fill ?? !width` (unchanged default); width/height attrs on raw `<img>` + non-fill `<Image>` (explicit caller pair wins; intrinsic pair backstops only when no explicit `width`). |
| `feed/masonry/MasonryTypes.ts` `unitRatio` | look/poster/moodboard/editorial branches now `resolveCoverAspectRatio(declared, w, h) ?? <per-type default>` — same values as before when a ratio is declared. |
| `feed/FeedUnits.tsx` | all four tiles now pass `aspectRatio={unitRatio(unit)}` — the *same* resolver the distributor's span estimate uses (the old comment demanded parity; now it's enforced structurally) — plus `naturalWidth`/`naturalHeight`. |
| `cards/ProductTile.tsx` | cover + hover-alt images pass per-record dims; the alt image now uses **its own** record's `focalPoint` (was the cover's) — the art-direction signal the finding asked for. |
| `pdp/PdpGallery.tsx` | stage resolves `stageMedia` per active frame (dims + LQIP); the stage box keeps the single listing `ratio` — one authored geometry for the whole gallery so paging never reflows (documented in code). |
| `pdp/PdpLightbox.tsx` | new optional `media` prop; active frame's own dims + focal resolve through `getMediaRecordForUri`. |
| `app/look/[id]/LookClient.tsx`, `profile/LooksGrid.tsx` | cover aspect via `resolveCoverAspectRatio` + `naturalWidth`/`naturalHeight` passed. |

**Kept as authored rungs (documented, not flagged):** PDP thumbnail
`aspect-product` rails, `LooksRail` `aspect-portrait`, live
`aspect-landscape`/replay `aspect-product`, poster `aspect-story`, masonry
skeletons. These are uniform slots where the crop *is* the design — dims
are threaded underneath but the rung stays the geometry.

## Detector (report-only, burn-in)

`web/scripts/anti-patterns.mjs` check 16 —
`media-intrinsic-dims-ignored` — flags `<img>`/`<Image>`/`<AppImage>`
elements with **zero** geometry mechanism (no `aspectRatio`, `aspect-*`
class, `width`/`height`, `naturalWidth`/`naturalHeight`, `fill`) in files
that have natural-dims fields in scope. `sizes` deliberately does not count
as a reservation (an AppImage with only `sizes` renders fill into a
height-less wrapper and collapses). Report-only per the burn-in rule;
registered in the refinement notes. Current run: **0 hits** — every
dims-in-scope render already reserves geometry.

## What remains genuinely unknown

- **Fixture unsplash imagery** — no stored-file dims; fields stay absent.
- **Wire coverage** — the backend listing pipeline emits
  `media[].width/height` today; look/poster/moodboard/live-thumbnail/
  galleria payloads do not project dims *yet* (the mapper reads are honest
  pass-throughs, so the fields appear the moment the serializers emit
  them). Galleria `ApiCollection` has no dims field at all — contract
  fields were added to the galleria types for parity but nothing populates
  them; same for avatars, category tiles, `CuratedCollectionMeta`, order/
  review thumbs — no measuring data path exists, so no dims contract was
  declared there.
- **Remote images without metadata** — any URL arriving without dims falls
  through to the declared `aspectRatio`/rung or the per-type default; the
  contract is a floor, not a guarantee, until the pipeline measures.

## CLS story

Every reserved-geometry surface now derives its box in one of three honest
ways: declared authored ratio → natural dims → per-type fallback, in that
order, via shared resolvers (`resolveListingMediaAspectRatio`,
`resolveCoverAspectRatio`, `unitRatio`). The masonry distributor and the
tile render literally call the same function, so the span estimate can no
longer lie about a unit's height. `AppImage` can now reserve a frame from
dims alone — the previous silent-collapse path is closed — and emits real
`width`/`height` attrs wherever it renders a sized or local `<img>`.
Verified: `npx tsc --noEmit` clean; `npx eslint` clean on all touched
files; `node scripts/anti-patterns.mjs` 13/13 enforced clean, detector
burn-in at 0 hits.
