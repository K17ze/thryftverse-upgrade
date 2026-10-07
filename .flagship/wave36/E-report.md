# Wave 36 — Agent E report: community surfaces + the Pulse overlay stack

Scope owned: `web/src/components/galleria/**`, `coown/**`, `pulse/**`,
`outfits/**`, `look/**`, `pools/**`, `verification/**`, `visualsearch/**`,
`media/**`. Evidence: `tv-{galleria,coown,pulse,outfits}-{1440,390}.png`
(`%LOCALAPPDATA%\Temp\w36\`) → post-fix captures in
`research/audit-views/wave36-live/post-e-*` (adapted `_w36-shots.mjs`,
dev server :3021).

## Pulse — the densest overlay stack, quieted

### `web/src/components/pulse/PulseCard.tsx`
- **On-media FOLLOW pill → text action.** The white `bg-scrim-text-primary`
  pill (and its bordered "Following" twin) is gone; follow is now a
  text-weight cue riding the creator row — `text-caption font-semibold
  text-scrim-text-primary drop-scrim`, `Following` recedes to
  `text-scrim-text-secondary`. Transparent target with a full `h-11` hit
  area; `aria-pressed` and the follows-store contract unchanged. This also
  resolves the xl duplication — the rail keeps the single `Button`, the
  card keeps a cue, no longer two filled buttons for one edge (L220–232).
- **Bottom-left LIVE pill + item bar → one strip.** The auction chip and
  the shoppable chips were separate `bg-overlay` objects reading as a
  stacked bar. Now a single `rounded-md bg-overlay` surface whose
  segments are divided by `divide-x divide-scrim-text-primary/15`
  hairlines: live segment (LiveBadge + ticking meta) leads, item
  segments (square `rounded-sm` thumb + title + price) follow, one
  shared overflow scroll. Same links, same aria-labels, same ticking
  status (L344–395). The round product thumb became `rounded-sm` —
  a listing isn't an avatar.
- Kept: top/bottom legibility scrims (media-contrast gradients on
  full-bleed short-form media — the grammar the task carves out), the
  kind chip (badge-weight status/kind mark), the action rail (bare 44px
  `h-11 w-11` glyph targets, `drop-scrim`, zero chrome circles — already
  compliant), `aria-posinset`/`role="feed"` semantics.

### `web/src/components/pulse/PulseContextPanel.tsx`
- **"Open the auction" grey fill → primary.** `variant="secondary"` was
  a grey fill on the card's one canonical action; it now earns
  `variant="primary"` brand fill (L206–215).
- Rail Follow stays the single button-mode follow. Up-next rows were
  already on the quiet grammar (danger dot + `Live auction · £x · n bids`
  text) — verified, no change needed.

## Galleria — cover story kept, bands de-scrimmed

### `web/src/components/galleria/GalleriaCollectionRail.tsx`
- The scrim-label card (gradient + theme kicker + serif title on media)
  is now the bare-media grammar: bare `rounded-xl` cover, then a canvas
  caption — theme kicker (`text-label text-text-muted`), serif title,
  and the curator/piece-count meta row beneath. Matches
  `CuratedCollectionsRail` (35-D) and the issue's own TOC rows;
  `role="listitem"`/`aria-roledescription`/`aria-label` preserved
  (L40–82).

### `web/src/components/galleria/GalleriaFeaturedAssets.tsx`
- Media radius `rounded-lg` → `rounded-xl` (media rung; stretched link
  matched) — the F11 radius drift fix on this family (L31, L67).

### `web/src/components/galleria/GalleriaArchive.tsx`
- Cover radius `rounded-md` → `rounded-xl`; already bare media +
  caption (L19).

### Kept (art direction carve-out)
- `GalleriaHero` — the serif cover-story lockup on the 72dvh cover IS
  the editorial product (same carve-out as `EditorialTile`).
- `GalleriaEditorialList` hairline TOC rows, `GalleriaSectionHeader`
  eyebrow/hairline header — already the target grammar.

## Co-Own — mostly clean; pill tones and box fills quieted

- **`MovePill.tsx`** — the tinted subtle-fill delta badge is now toned
  ink (`text-coown-up`/`text-coown-down`), the LifecycleTag quiet
  grammar. Direction lives in tone; no badge around a bare number.
  Verified in post-e-coown-1440 (`+5.8%` under market prices).
- **`alerts/AlertRow.tsx`** — the 36px tinted icon medallion
  (`bg-brand-subtle`/`bg-surface-alt`/`bg-coown-*-subtle` circles) is
  now a bare toned glyph; column alignment unchanged.
- **`issue/ReportIssueView.tsx`** — asset-context card → hairline band
  (`border-y border-border-subtle`); "How this works" info box → quiet
  meta text block (the pool-terms-note grammar). The success medallion
  stays — outcome status earns containment.
- Audited clean, no change: `FeaturedHero` (bare media + canvas lockup),
  `MarketRow`/`MarketTapeView`/`HubMarketControls` (hairline table +
  outline Chips + border fields), `LifecycleTag`, `PoolStatusTag`,
  `PoolDetailView`/`PoolRow`/`PoolMeter`, `TradeFormComposer` (segmented
  side control matches `ui/SegmentedControl` family — selection thumb
  earns its fill), `EducationBand` (35-D verified), tabs/nav.

## Outfits / look / pools / verification / visualsearch / media

- **`outfits/OutfitCanvas.tsx`** — `SlotChip` badges now render only in
  builder (editable) mode; in view mode the link's aria-label names the
  slot, so five `MediaBadge`s stopped stamping media. The remove
  affordance dropped its `bg-overlay` chrome circle → bare
  `drop-scrim` glyph on a 44px target (TileQuickActions grammar).
- **`outfits/OutfitCard.tsx`** — count `MediaBadge` kept (image-count is
  the legit on-media status mark); card is already bare-media + caption.
- **`media/PhotoEditSheet.tsx`** — tool switcher (bg-brand/bg-surface-alt
  filled buttons) → hairline-separated text toggles, weight marks active
  (the 35-D filter-bar grammar); `aria-pressed` + 44px `::after` hit pad
  preserved.
- **`media/photoEdit/CropRotateControls.tsx`** — aspect presets → same
  text-toggle grammar; rotate/flip outline buttons unchanged.
- **`media/photoEdit/EnhanceControls.tsx`** — "Apply enhancement"
  `secondary` → `primary` (the commit action of the tab); Chip rows
  already outline post-35-F.
- **`visualsearch/VisualSearchDropzone.tsx`** — URL-row Search submit
  `bg-surface-alt` → field-stroke outline (`border border-border`).
  Region-picker `bg-overlay` markers and camera shutter stay — functional
  viewer/instrument chrome, per the audit's own carve-out.
- **`verification/Dac7Section.tsx`** — TIN field `bg-surface-alt` →
  `bg-input` (field fill token, not card fill).
- **`look/LookCommentsSheet.tsx`** — comment field `bg-surface-alt` →
  `bg-input` for the same reason.
- Audited clean: `verification/` status medallions + `DeadlineBadge`
  (status containment), stepper/progress circles (functional),
  `pools/` (hairline ledger grammar), `media/` camera/upload chrome
  (shutter ring, progress ring, sort handles — viewer-functional).

## Verification

- `npx tsc --noEmit` (web/) → clean, exit 0. (First run caught track 36-A
  mid-edit syntax errors in `convsearch/ChatTurns.tsx` +
  `orders/list/OrdersListContent.tsx` — outside this scope; second run
  after their save passed clean.)
- `npx eslint` on all 15 touched files → clean, exit 0.
- `node scripts/anti-patterns.mjs` → 13/13 enforced detectors clean,
  0 violations.
- Captures (`research/audit-views/wave36-live/`): `post-e-pulse-1440` —
  quiet text Follow, single divided bottom strip, one rail Follow, black
  "Open the auction"; `post-e-pulse-390` — same at mobile; 
  `post-e-galleria-collections-{1440,390}` — bare covers + canvas
  captions; `post-e-coown-1440` — hub past the onboarding gate
  (`localStorage 'thryftverse:coown-hub-tour' = '1'`), hairline
  positions/ledger with ink-tone deltas; `post-e-outfits-{1440,390}`.
  Capture script: `web/_w36-post-e-shots.mjs`.

## Concerns / notes

- Pulse text-follow relies on `drop-scrim` for legibility on bright
  media — consistent with the rail glyphs; watch a worst-case white
  cover image (same caveat TileQuickActions already carries).
- `MovePill` is now a misnomer (no pill) — rename to `MoveDelta` left as
  a cosmetic follow-up; call sites are all coown-internal.
- The tv-coown captures show the onboarding gate, not the hub — the
  gate itself is clean (flat type, honest stepper); hub verified via the
  seen-flag bypass in the post-e script.
- `media/` left untouched beyond the two clear tells — viewer chrome
  (crop handles, camera shutter, upload ring, sort grip) is functional
  containment, not decoration.
