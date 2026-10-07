# Wave 36-F — Chip collapse + ui//layout/ primitive audit + drift reports

**Status:** done · **Scope:** `web/src/components/ui/**`, `web/src/components/layout/**`,
`web/src/components/flagship/**`, `web/src/components/charts/**`,
`web/src/components/search/OutlineChip.tsx` (file only — all other search/ files untouched).

---

## Task 1 — one chip, at the root

`ui/Chip` and `search/OutlineChip` already emitted the identical class string and
the identical prop surface (`selected`, `icon`, `onRemove`/`removeLabel` token mode,
`href` link mode, aria-pressed toggle). Verified line-by-line — the only difference
was that `OutlineChip` exported its class builder as `outlineChipClass` (consumed by
`profile/BoardSortControl.tsx:12,32` and `closet/ClosetSortControl.tsx:12,34`, both
outside this track's scope).

**Decision: collision-safe alias (the option the brief steered to).** ~15 importers
in `search/`, `closet/`, `explore/`, `home/modules/`, `profile/` import
`OutlineChip`/`outlineChipClass` — a codemod would edit files owned by tracks
36-A/C/E. So:

- `ui/Chip.tsx` — extracted the class string into an exported
  `chipClass(selected, className)` builder; the component resolves through it.
  Docblock updated: this file is THE chip; the search module is a deprecated alias.
- `search/OutlineChip.tsx` — now an 18-line `'use client'` re-export:
  `export { Chip as OutlineChip, chipClass as outlineChipClass }`.
  Both import names resolve to the same component/function identity — rendered
  output is identical by construction, and every legacy call shape keeps working.

**Rendered-output proof (live, dev server :3021):** `GET /browse` (renders
`OutlineChip` via `search/BrowseClient.tsx` → the alias) emits exactly
`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-body
font-medium after:absolute after:-inset-y-1 after:content-[""] disabled:opacity-40
disabled:pointer-events-none border-border text-text-primary hover:border-text-muted`
at rest and `… border-text-primary text-text-primary` selected — byte-identical to
the `chipClass` source in `ui/Chip.tsx`, and to what `Chip` importers (e.g.
`layout/SearchSuggestions` brand chips) emit on the same page.

## Task 2 — primitive audit, tells fixed

| File | Tell | Fix |
|---|---|---|
| `ui/Button.tsx` | `secondary` was a filled grey slab (`bg-surface-alt`) beside the ink primary — the classic two-filled-buttons tell | Now the hairline stroke grammar (`border-border → hover:border-text-muted`, transparent). `outline` kept as a call-site alias of the identical grammar — Vinted's flat outlined secondary |
| `ui/SegmentedControl.tsx` | `bg-surface-alt` grey capsule track — the iOS-defaults look | Track is now a 1px `border-border` capsule; the border carries the grouping, the flat `bg-brand` thumb carries selection |
| `ui/MediaBadge.tsx` | `font-semibold` at `text-meta` on every on-media badge — over-weighted label chrome | `font-medium`; the scrim carries the contrast, the ink stays quiet |
| `ui/Skeleton.tsx` | `MasonrySkeleton` tile drew `rounded-lg` while the real `ProductTile` frame is `rounded-xl` — skeleton re-shaped when media landed | `rounded-xl` (media rung) |
| `ui/Rail.tsx` | Prev/next were bespoke circled buttons (`contained` + `border` + `shadow-subtle` override) floating over media | `quiet` edge IconButtons — bare chevrons at the rail's edge; the mask fade already clears the clipped media under them. Same aria-label/aria-controls/disabled/hit-area |
| `ui/Toast.tsx` | `shadow-modal` **and** `border border-border` — double elevation cue | Border-only; the hairline is the edge |
| `charts/PriceChart.tsx`, `CandleChart.tsx`, `DepthChart.tsx` | Empty state = silent `rounded-lg bg-surface-alt` grey slab (placeholder-grade) | Unified with `LineChart`/`BarChart` empty grammar: dashed hairline frame + quiet `text-meta` label ("No price history" / "No market depth") |
| `charts/ChartTooltip.tsx` + `PriceChart` readout | `shadow-subtle` / `shadow-floating` **and** border — double chrome, and inconsistent between the two tooltip sites | Both now border-only, identical chrome |
| `flagship/StateGate.tsx` | Bespoke `rounded-lg border bg-surface-alt` stale/offline bar duplicating `ui/Notice` | Now renders `<Notice>`: `neutral` for stale, `warning` tone for offline (honest severity — previously a neutral bar with only a tinted icon) |

**Audited, judged correct, unchanged:**
- `Tabs.tsx` — quiet labels on a hairline, 2px ink underline indicator. The
  canonical grammar; `layout/header/HeaderDepartmentRail` mirrors it exactly.
- `Sheet.tsx` — scrim + `shadow-modal` on the floating dialog is meaningful
  containment; hairline title separator; real drag-to-dismiss. Clean.
- `IconButton.tsx` — the one-flag chrome axis (default/onMedia/quiet/elevated…)
  is exactly the "containment for meaning" contract. Untouched.
- `Badge.tsx` — flat `rounded-md` tint fills, text-grade ink; deliberate.
- `Notice.tsx`, `CheckMark.tsx`, `RangeSlider.tsx`, `DataTable.tsx`,
  `EmptyState.tsx`, `Avatar.tsx`, `AppImage.tsx` (shimmer + icon fallback, never
  a dead grey box), `SoldOverlay.tsx`, `OfflineBanner.tsx`, `ListEnd.tsx` — all
  hairline/tint grammar already.
- **Input/Field radius:** no `Input`/`Field` primitive exists in `ui/` (fields
  are bespoke per-surface; other tracks own them). The one field in my scope —
  `layout/header/HeaderSearchForm` — is the deliberate `rounded-full` global
  search grammar the brief carves out. Unchanged.

**layout/ audit:**
- **"Sell now"** (`header/HeaderUtilities.tsx:82`) — `Button primary sm`:
  `rounded-md` black-ink rectangle, one consistent shape; matches the Depop
  black-rectangular CTA reference. Kept.
- **CountBadge** — 1 unread → bare 8px dot; ≥2 → 18px count pill, `border-header`
  ring cuts it free of the glyph. Earned containment, kept.
- **DepartmentNav** flyouts — hairline `border-border-subtle` + `shadow-subtle`
  elevated panel; correct for a floating layer. Active link = ink underline, same
  2px stroke grammar as Tabs.
- **AccountMenu** — `rounded-lg border shadow-floating` menu; legit floating
  surface. **CollapsibleChrome** — pure transform/visibility mechanism, zero
  chrome. **Footer** — hairline-separated link columns, quiet type. **MobileTabBar**
  — hairline top, ink center-action circle, dot-then-count badge parity with
  CountBadge. All clean.

## Task 3 — reports for other tracks (no edits made)

### Radius drift — `rounded-lg` on media-bearing elements outside ui//layout/

Media rung is `rounded-xl` (`cards/ProductTile.tsx:134`). These sites use `lg`
(the 8px utility rung) on media frames — component owners should re-runge:

- `components/auctions/AuctionConfirmSheet.tsx:63`, `create/AuctionItemPicker.tsx:39`, `hub/AuctionsDiscoveryTail.tsx:57`
- `components/bag/BagBundleSuggestions.tsx:93` · `components/bundle/BundleItemCard.tsx:44`
- `components/coown/asset/MarketHeader.tsx:105` · `coown/AssetThumb.tsx:18`
- `components/feed/FeedExplanationSheet.tsx:280` · `feed/NotInterestedReasonSheet.tsx:52`
- `components/galleria/GalleriaCollectionRail.tsx:40` · `GalleriaFeaturedAssets.tsx:31` · `GalleriaSkeleton.tsx:31,66`
- `components/inbox/media/MediaLightbox.tsx:108,120`
- `components/live/ReplaysGrid.tsx:54` · `UpcomingRail.tsx:47` · `livehost/create/CreateStreamCoverPicker.tsx:29` · `CreateStreamPrimitives.tsx:11`
- `components/media/CameraSheet.tsx:169` · `SortablePhotoStrip.tsx:165`
- `components/moodboard/MoodboardCanvas.tsx:217,239`
- `components/outfits/OutfitBuilder.tsx:163` · `OutfitCanvas.tsx:90` · `OutfitTray.tsx:106`
- `components/pdp/CuratedCollectionsRail.tsx:103` · `PdpCoOwn.tsx:49` · `SeenInLooksRail.tsx:44,49`
- `components/poster/CreateHighlightSheet.tsx:248`
- `components/profile/ClosetGrid.tsx:40,184` · `ShopRail.tsx:178`
- `components/sell/SellPreviewCard.tsx:35` · `seller/storefront/StorefrontFeaturedRail.tsx:43,75` · `StorefrontPrimitives.tsx:37`
- `components/visualsearch/VisualSearchClient.tsx:44` · `VisualSearchQueryPanel.tsx:28,79` · `VisualSearchRegionPicker.tsx:186`
- `app/galleria/collection/[id]/GalleriaCollectionClient.tsx:110,206,238` · `app/live/loading.tsx:16` · `app/live/[id]/replay/ReplayEmptyStates.tsx:28` · `ReplayMoreRail.tsx:22` · `app/look/[id]/LookClient.tsx:83,349` · `app/moodboards/page.tsx:52` · `app/outfits/[id]/page.tsx:217` · `app/poster/archive/page.tsx:177`

(Excluded: `rounded-lg` on non-media surfaces — menu panels, bordered cards,
dashed dropzones — which may be legitimate utility-radius uses for their owners
to judge.)

### Verified-icon density — 61 sites

`name="verified"` on `<Icon>`: **56** sites; `icon="verified"` prop (Badge /
StatusIcon / settings row): **5**. Spread across ~35 directories — pdp (6),
inbox+newMessage (7), profile (4), settings (2), pulse (2), live (3), coown (3),
auctions (3), and one-offs in sell, search, saved, poster, orders, moodboard,
look, layout, home, explore, discovery, collections, cards, bundle, bag +
app routes. 22 render the `filled` variant — two different icon weights for the
same mark.

**Proposed density policy:**
1. Tick only where it resolves identity: **identity-header** (profile hero, PDP
   seller card, inbox member rows, search member suggestions) and **tile-footer /
   attribution** positions (ProductTile metadata, rail cards). Cap ~2 per viewport
   region.
2. Never inline in body copy, buttons, or status rows — `Badge variant="trust"`
   already covers "verified" as a claim.
3. One weight: outline 12–14px `text-commerce-trust` on canvas;
   `filled` scrim-text only when sitting on media scrims.
   (`pulse/PulseCard`, `live/LiveViewerOverlay`, `poster/viewer` already follow
   the on-media rule; `pdp/PdpBuyDock.tsx` renders a bare 12px untinted tick —
   likely a leak.)
4. Highest-density offenders for owners: `pdp/` (6 sites — price block, buy dock,
   seller card, rails, QA, shipping all tick the same seller) and
   `inbox/newMessage/` (4 sites in one flow).

## Gates

- `npx tsc --noEmit` — clean (exit 0)
- `npx eslint` on all 13 touched files — clean
- `node scripts/anti-patterns.mjs` — **13/13 enforced detectors PASS, 0 violations**
- Live DOM probe — `/browse` renders the exact `chipClass` string through the
  `OutlineChip` alias (rest + selected states), identical to `Chip` importers

## Concerns

- `Rail` arrows lost their circle: on hover the bare `quiet` chevron reads
  against the mask-faded edge, but on very light media edges at `disabled` it's
  near-invisible — acceptable (disabled = no affordance) but worth a VRT glance.
- `Button secondary → outline` changes the visual weight of every "Try again" /
  secondary CTA app-wide (EmptyState, StateGate, sheets). That's the intended
  direction; surfaces that *relied* on the grey fill for a second filled action
  beside primary now get correct stroke hierarchy.
- `SegmentedControl` keeps a filled `bg-brand` thumb inside the bordered capsule —
  deliberate (containment = selection), but it is now the one place a dark fill
  means "selected"; consistent with Vinted, divergent from the chip's
  stroke-selection rule. Flagging so a reviewer doesn't "fix" it back.
