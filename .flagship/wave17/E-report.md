# Wave 17 — Agent E report: media optimization + tile alt + reduced motion

Scope: `web/src/components/{create,orders,review,report,verification,media,ui}/**` + `feed/**`, `cards/**`, `home/**`, `explore/**`. Audit refs: §1.8 (raw `<img>`, alt-text, reduced-motion), §2.1 (feed/home/cards).

## 1. Raw `<img>` audit — every site checked

### Owned scope — verdicts

| File:line | Before | Verdict |
|---|---|---|
| `ui/AppImage.tsx:83` | raw `<img>` | **KEEP** — this *is* the sanctioned blob:/data: branch; `isLocalMediaUri()` routes local URIs here because the next/image optimizer only fetches http(s). Carries its own eslint-disable + complete-check ref. |
| `media/SortablePhotoStrip.tsx:168` | comment only | **KEEP** — the grep hit is a comment; the poster already renders via `AppImage` (line 171). No raw element. |
| `create/MediaField.tsx:181` | `<img>` blob preview, `aspect-[4/5]` | **CONVERTED** → `AppImage aspectRatio={0.8}`. Stale comment claimed blob can't go through next/image — AppImage's local branch handles it; remote receipt URLs now get the optimizer + failure fallback. |
| `create/CreateFlow.tsx:287` | `<img>` draft thumb `h-14 w-11` | **CONVERTED** → `AppImage aspectRatio={11/14}, sizes="44px"`. Reserved 44×56 box. |
| `verification/response/DemandResponseReceipt.tsx:30` | `<img>` `h-14 w-14` | **CONVERTED** → `AppImage aspectRatio={1}, sizes="56px"`. |
| `verification/response/DemandResponsePrimitives.tsx:75` | `<img>` `h-[88px] w-[88px]` | **CONVERTED** → `AppImage aspectRatio={1}, sizes="88px"`; uploading dim moved to `imgClassName`. |
| `orders/EvidencePhotoField.tsx:97` | `<img>` `h-[72px]` object-URL preview | **CONVERTED** → `AppImage aspectRatio={1}, sizes="72px"`. Blob while fixture/staged, remote after live upload — both branches handled. |
| `review/ReviewComposer.tsx:146` | `<img>` `h-[72px]` | **CONVERTED** → `AppImage aspectRatio={1}, sizes="72px"`. |
| `review/ReviewPublishedView.tsx:75` | `<img>` in `h-16` span | **CONVERTED** → `AppImage aspectRatio={1}, sizes="64px"` (span wrapper folded into AppImage className — wrapper already carries overflow-hidden). |
| `report/ReportEvidenceGrid.tsx:27` | `<img>` `h-[72px]` | **CONVERTED** → `AppImage aspectRatio={1}, sizes="72px"`. |

**Conversions: 8.** All gain reserved geometry (aspect-ratio box, kills CLS), the premium icon fallback on error, lazy loading, and next/image optimization for remote sources while blob/data URIs render through AppImage's internal plain-`<img>` branch. `feed/`, `cards/`, `home/`, `explore/` had **zero** raw `<img>` — already on `AppImage`.

### Excluded scope — findings for other agents (not edited)

- `inbox/` — 8 raw sites: `media/MediaLightbox.tsx:108`, `SharedMediaGrid.tsx:141`, `bubble/MediaAttachment.tsx:52,85`, `GroupAvatarMosaic.tsx:91`, `composer/StagedAttachmentPreview.tsx:46`, `GroupInfoHero.tsx:75`, `EditGroupSheet.tsx:164`. All are AppImage-convertible except any lightbox zoom-measurement case.
- `visualsearch/` — `VisualSearchRegionPicker.tsx:155` is a **legitimate keep candidate**: the `<img>` is `h-auto w-full` and its *natural* rendered geometry defines the region-draw overlay's coordinate space — AppImage's aspect-box/object-cover would break the pointer mapping. `VisualSearchQueryPanel.tsx:57` (`aspect-[4/5] object-cover` preview) **is** convertible to AppImage.
- `sell/model/sellDraftTransform.ts:66`, `visualsearch/engine/imageDecode.ts:27` — comments only.

## 2. Tile alt generation (Vinted pattern)

- One canonical listing tile exists: `cards/ProductTile.tsx`; every feed/home consumer (`feed/MasonryGrid.tsx:90`, `feed/masonry/MasonryBand.tsx:40`, `feed/FeedUnits.tsx:241` RecommendationBreak, `home/modules/ListingRail.tsx:28`) renders it — no duplicate tiles in owned scope. `discovery/CuratedEditsRail` renders collection cards, not listings.
- **Generator:** `web/src/lib/utils/listingAlt.ts` → `listingTileAlt(item)`. Self-omits absent fields; appends `was {price}` on markdown rows and `Sold` on sold rows.
- **Wiring in `ProductTile.tsx`:** computed once as `tileLabel`, fed to (a) cover `AppImage alt`, (b) `TileVideo` `aria-label`, (c) the stretched `Link` `aria-label` — replacing a divergent hand-built template. All consumers inherit it.
- **Sample rendered:** `"Adidas Samba OG, brand: Adidas, condition: Very good, size: UK 9, £45, was £60"`; sparse row → `"Vintage denim jacket, Sold"` (verified via node against the same logic + `formatPrice`).
- Non-listing feed units (`LookTile`, `PosterTile`, `MoodboardTile`, `EditorialTile`) keep contextual alts — they aren't product rows.

## 3. Reduced-motion adoption (owned scope)

CSS-class motion (`media-zoom`, `tile-alt`, `quick-actions`, `pressable`, `img-fade`, `animate-spin`, `fade-in`…) is already covered by the global `prefers-reduced-motion` squash (`globals.css:479`, `731`, `739`) plus the `html.reduce-motion` mirror in `settings/AccessibilityPrefs.tsx`. JS-driven sites audited:

| Site | Motion | Action |
|---|---|---|
| `home/NewDropsPill.tsx:21` | `scrollTo smooth` — **ungated** | **GATED** via `prefersReducedMotion()` (same API `BackToTop.tsx` already uses). Informational scroll — reduced = instant jump, same destination. |
| `home/modules/Rail.tsx:45` | `scrollBy smooth` via inline `matchMedia` | **SWAPPED** to `prefersReducedMotion()` — also honors the in-app `.reduce-motion` pref the raw media query missed. |
| `cards/TileVideo.tsx` | viewability autoplay via inline `matchMedia` | **SWAPPED** to `useReducedMotion()` (covers `.reduce-motion` class); Save-Data gate kept. Decorative autoplay — reduced = static first frame + play badge stays, so the tile still reads as video. Pause/play toggle (WCAG 2.2.2) untouched. |
| `home/HomeFeed.tsx:266` `animate-spin` | loading spinner | **KEEP** — informational; global squash freezes it, `role="status"` + "Loading more items" is the accessible signal. |
| `home/HomeControlBar.tsx:73` | `motion-safe:animate-spin` | **KEEP** — already variant-gated. |
| `feed/masonry/MasonryBand.tsx:165` | rAF `bumpHeights` | **KEEP** — layout measurement, not animation. |
| Snap rails (`snap-x snap-mandatory` across feed/home/explore) | scroll snapping | **KEEP** — positioning, not animation; global squash already forces `scroll-behavior: auto`. |

## 4. Verification

- `npx tsc --noEmit` → exit 0, no output.
- `npx eslint` on all 13 touched files → clean, no warnings.

## Files changed

1. `web/src/lib/utils/listingAlt.ts` — **new** (generator)
2. `web/src/components/cards/ProductTile.tsx` — tileLabel wired to alt/video/link; dropped now-unused `formatPrice` import
3. `web/src/components/cards/TileVideo.tsx` — `useReducedMotion` + Save-Data
4. `web/src/components/home/NewDropsPill.tsx` — gated smooth scroll
5. `web/src/components/home/modules/Rail.tsx` — `prefersReducedMotion()`
6. `web/src/components/create/MediaField.tsx` — AppImage
7. `web/src/components/create/CreateFlow.tsx` — AppImage
8. `web/src/components/verification/response/DemandResponseReceipt.tsx` — AppImage
9. `web/src/components/verification/response/DemandResponsePrimitives.tsx` — AppImage
10. `web/src/components/orders/EvidencePhotoField.tsx` — AppImage + header doc corrected
11. `web/src/components/review/ReviewComposer.tsx` — AppImage
12. `web/src/components/review/ReviewPublishedView.tsx` — AppImage
13. `web/src/components/report/ReportEvidenceGrid.tsx` — AppImage + header doc corrected

## Integration notes for the orchestrator

- `inbox` (8 raw `<img>`) and `visualsearch/VisualSearchQueryPanel.tsx` are convertible to `AppImage` by their owning agents; `VisualSearchRegionPicker`'s `<img>` should stay raw (natural-geometry measurement surface for the draw overlay).
- If a tile alt is wanted on `pdp`/`profile`/other excluded listing renderers, `listingTileAlt` is importable as-is (`@/lib/utils/listingAlt`).
