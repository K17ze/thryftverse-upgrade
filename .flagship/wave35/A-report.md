# Wave 35 — Agent A report: product-tile & feed-unit media chrome

Scope owned: `web/src/components/cards/**`, `web/src/components/feed/**`.

## The change — bare media is now the default

The verified "AI-assembled" tell was the dark `bg-overlay` rounded chip pinned
bottom-left on every tile carrying seller identity (avatar + @handle + verified
tick). Vinted/Grailed tiles are bare media; Depop uses at most a minimal avatar.
A repeated dark pill on every cell of a dense wall is the loudest chrome on the
page — removed everywhere it appeared, replaced with the quietest honest
treatment: **identity as a text meta line under the media**.

## What changed (file:line)

### `web/src/components/cards/ProductTile.tsx`
- Removed the entire on-media seller chip block (previously ~L182–204):
  `bg-overlay rounded-md` pill, 20px avatar, `@handle`, verified icon.
- Removed now-unused `Avatar`/`Icon` imports (L26–27).
- Seller gate retargeted from chip to metadata: `showSellerMeta` now requires
  `seller != null && sellerHandle != null` (L115–123) — a bare avatar with no
  username is not identity, so the handle is the gate (previously the gate was
  a usable avatar, which could render an avatar-only chip).
- `tileLabel` still appends `, by @handle` when the attribution line renders
  (L125–130) — accessible name unchanged in shape.
- `TileMetadata` now receives `seller={showSellerMeta ? seller : null}` (L189).
- Doc comments updated (header L3–19, prop L65–70).

### `web/src/components/cards/TileMetadata.tsx`
- New optional `seller?: DiscoverySellerSummary | null` prop (L9–16).
- Likes line merged with seller attribution into **one** muted footer row so
  the metadata block doesn't gain a line: `[avatar 16px] @handle [✓ trust] · ♥ N`
  (L121–153). Honest gates preserved: only a real handle, only a real positive
  like count, avatar only when `isUsableUri`, verified tick only when
  `seller.verified === true` (now `text-commerce-trust`, matching the
  authenticity tick in the facts row).
- Density: the block's worst case is unchanged — disclosure + brand/title +
  facts + price + one footer line.

### `web/src/components/feed/FeedUnits.tsx`
- `LookTile`: removed the bottom `from-media-overlay-scrim` gradient band with
  avatar + @creator + item-count (old L119–134). Identity now renders as a
  fixed `h-8` meta line under the media: 16px avatar (only when usable),
  `@creator` or `Look` fallback, `· N items` (L124–138).
- `PosterTile`: removed the top gradient band with ringed avatar + @author
  (old L164–171); same `h-8` under-media author line (L168–180). The box
  renders even with no author so the height reservation never lies.
- `MoodboardTile`: removed the bottom gradient band + title; title now a quiet
  `text-caption` line under the media (L206–211).
- `EditorialTile`: **kept** the gradient overlay — the headline + kicker are
  the unit's art direction (a cinematic hero, `clamp-2` variable height that
  can't be a deterministic caption), consistent with the brief's "single
  subtle overlay only where the reference proves it."
- `UnitTypeChip`, quick-save, stretched-link grammar untouched.

### `web/src/components/feed/masonry/MasonryTypes.ts`
- New `SOCIAL_META_PX = 32` + `metaReservePx(unit)` (L68–88): the look/poster/
  moodboard caption is a fixed `h-8` box, so the deterministic span estimate
  reserves it verbatim — no measure pass, no reflow, `heightIsDeterministic`
  semantics unchanged.
- `showSeller` prop doc updated (chip → attribution line).

### `web/src/components/feed/masonry/MasonryBand.tsx`
- `estimateFor` now adds `metaReservePx(unit)` for deterministic units
  (L276–279). Stale "seller chip" comment updated (L43).

### `web/src/components/feed/StoryRail.tsx`
- Removed the per-tile `bg-overlay` name chip (old L119–134) — same dark-pill
  tell at story-rail scale. The handle now renders as a `text-meta` line under
  the tile, only when it fits whole (existing truncation-is-noise reasoning
  kept); the unwatched state still reads from the brand ring + "N new" badge;
  the `visibleLabel`/aria-label ordering (WCAG 2.5.3) is unchanged.

## Deliberately kept

- `MediaBadge` (Paused, play icon) — already the thin scrim grammar
  (`h-6 rounded-md bg-overlay`, single shape, status-only). Verified, not
  changed (component lives in `ui/`, not mine).
- `SoldOverlay` full scrim — an honesty state, not decoration.
- Quick actions — 44px transparent hit areas, `drop-scrim` glyphs, no filled
  circles. Already compliant.
- Editorial hero overlay (see above).
- Story "N new" `bg-brand` count badge — honest count, status accent, only on
  the first unwatched tile.
- `showSeller` prop name and every caller (HomeFeed, ExploreFeedCanvas,
  RefinedResults, ListingRail/MasonryGrid plumbing) — semantics narrowed to
  "render seller identity", callers untouched.

## Verification

- `npx tsc --noEmit` (web/) → clean, exit 0.
- `npx eslint` on all 6 touched files → clean, exit 0.
- `node scripts/anti-patterns.mjs` → **13/13 enforced detectors clean, 0
  violations**.
- Live DOM probe (playwright, localhost:3023):
  - `article .bg-overlay` chips: **0** on /explore, /browse, /home (the 2 hits
    on home are MediaBadge status badges — intended).
  - Seller meta lines render: 9/9 explore, 27/27 browse, 17/19 home (2 tiles
    have no seller handle — the honesty gate working, not a bug).
  - Masonry span-vs-content overflow cells: **0** — the SOCIAL_META_PX
    reservation is exact; no reflow.
  - Story handles under tiles: 6 rendered on home. Page errors: 0.
- Screenshots (post-change), `research/audit-views/wave35-live/`:
  - `post-a-browse-1440.png`, `post-a-browse-390.png`
  - `post-a-explore-1440.png`, `post-a-explore-390.png`
  - `post-a-home-1440.png`, `post-a-home-390.png`
  - Before-state refs: `C:\Users\User\AppData\Local\Temp\w35\tv\tv-browse-1440.png`
    (etc.) — every tile's bottom-left dark pill is gone.
  - Capture script: `web/_w35-post-a-shots.mjs` (adapted from `_w35-shots.mjs`).

## Remaining concerns

- The grid now reads media-first; the remaining text-block density is the
  metadata stack itself (brand 18/600 + title + facts + price + footer). If a
  later wave wants Vinted's leaner "price+size only" browse density, that's a
  `TileMetadata` row-budget decision, not a chrome one — flag to the
  orchestrator rather than unilaterally cutting honest fields (size/condition
  is real marketplace data).
- `TILE_INFO_ESTIMATE_PX` (88px) still covers the worst-case metadata block;
  the merged footer means the estimate remains a slight over-reserve on
  seller-less tiles — safe direction (no under-reserve reflow).
- Editorial units keep their overlay by design; if reviewers want absolute
  uniformity the editorial hero would need a caption treatment too — but its
  `clamp-2` headline can't be a fixed-height deterministic line without
  changing `heightIsDeterministic` semantics.
