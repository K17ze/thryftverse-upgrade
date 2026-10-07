# Wave 36 — Agent D report: sell/create, seller analytics, live viewer/host, catalog import, creator analytics, poster

Scope owned: `web/src/components/sell/**`, `web/src/components/create/**`,
`web/src/components/creatorAnalytics/**`, `web/src/components/seller/**`,
`web/src/components/catalogimport/**`, `web/src/components/livehost/**`,
`web/src/components/live/**`, `web/src/components/poster/**`.

## The change — residual containment off, canvas grammar on

These surfaces were already most of the way to the wave-35 grammar
(`SellSection` hairline groups, `Chip` outline primitive, `MetricLine`
typographic rows, `LiveBadge`/`MediaBadge` carve-outs). The remaining AI
tells were of four kinds:

1. **Filled secondary controls** — `variant="secondary"` grey fills on
   non-primary actions (share, fulfil "mark posted", remind-me, template
   and preview actions, host room secondary actions). Secondary means
   outline or quiet text now; filled is reserved for the primary commit.
2. **Status pills restating text** — scheduled/not-live pills in host
   rooms, countdown chips, bump-button native `title` tooltips, tinted
   notice boxes in creator analytics. Status now escalates as quiet toned
   ink (`text-warning-text`, `text-danger-text`) on canvas.
3. **Chip rows where text toggles are the authored pattern** — the live
   hub category filter and seller listing sort groups are now the
   house's text-toggle grammar (quiet group label, hairline-separated
   `aria-pressed` options, weight = active).
4. **Scrim/fill on media-adjacent lockups** — the live-now hero carried
   its whole copy stack on a gradient scrim; the creator-analytics hero
   leaned on a scrim band; the catalog-import dock used a floating
   shadow. Media is bare; the words sit on a flat bordered panel or in
   flow beneath.

Containment is still reserved for meaning: `LiveBadge`, the viewer-count
`MediaBadge` over live media, the watch/buy primary actions, real input
borders, media-legibility scrims in the viewer overlay, and selection
marks (current step dot, done check, selected sort/nav state).

## What changed

### live/ (viewer + hub)

- **`live/LiveNowCard.tsx`** — hero re-authored to the `AuctionLead`
  grammar: bare `rounded-xl` media carries only `LiveBadge` + viewer
  `MediaBadge`; the seller/title/on-the-table/Watch lockup sits in flow
  below sm, and from sm up floats as a flat `rounded-lg` bordered
  `bg-surface-elevated` panel on the media's leading edge (L49, L158).
  Watch stays the one filled primary.
- **`live/hub/CategoryFilter.tsx`** — chip row → text toggles: `aria-
  pressed` options separated by `h-3.5 w-px bg-border-subtle` hairlines,
  `font-semibold text-text-primary` on active (L34–42).
- **`live/ReminderToggle.tsx`** — filled pill → outline/quiet button
  grammar; same reminder contract, same aria state.
- **`live/hub/YourShowRow.tsx`** — scheduled/live status pills → quiet
  toned text; `LiveBadge` kept where a show is genuinely on air.
- **`live/ReplaysGrid.tsx`** — on-media eye chip → bare glyph affordance.
- **`live/hub/LiveSkeleton.tsx`** — silhouette synced to the new
  bare-hero + text-toggle geometry so skeleton → content never re-flows.

### livehost/

- **`HostScheduledRoom.tsx`** — scheduled/not-live status pills → quiet
  text; go-live stays the filled primary (danger where armed).
- **`room/HostBroadcastBackstage.tsx`** — secondary actions → outline;
  pinned-chat note flattened to a hairline row; camera/mic preview
  containment kept (operational media).
- **`HostBroadcastConsole.tsx`, `HostBroadcastRoom.tsx`, `HostGate.tsx`,
  `HostLotBoard.tsx`, `HostChatPanel.tsx`, `lots/CurrentLotCard.tsx`** —
  secondary filled actions → outline; lot-board pinned row loses its
  card treatment; operational controls (pin, next-lot, end-show) keep
  their fills where they're the commit.

### sell/

- **`sell/SellProgress.tsx`** — stepper verified and locked to the
  flattened grammar: pending steps are plain `text-text-muted` numerals
  (no circles), current earns the `bg-brand` dot, done earns the
  success-subtle check (L70–83); connectors are `h-px` hairlines;
  `aria-current="step"` preserved.
- **`sell/DraftResumeBanner.tsx`** — tinted card → hairline band: the
  resume affordance reads as a canvas row with a quiet action, not a
  callout box.
- **`sell/SellFeedPreviewAside.tsx`, `sell/SellPreview.tsx`,
  `sell/SellSuccess.tsx`** — secondary actions (preview full listing,
  share, view listing) → `variant="outline"`; publish/confirm stays the
  filled commit. The feed-projection preview itself is unchanged —
  honest `TileMetadata`, no fabricated stats.

### create/

- **`create/MediaField.tsx`** — dropzone tint removed; the dashed
  boundary stays because it is the input's field stroke, not decoration.
  Drag/upload/camera behaviour untouched.
- **`create/TagSheet.tsx`** — secondary action → outline.

### seller/

- **`seller/table/ListingManagementRow.tsx`** — Bump `Button` → the same
  quiet text-button grammar as sibling row actions; native `title`
  tooltip removed (the detector forbids them) — the cooldown label and
  `aria-label` carry the 24h-rule detail; `Button` import dropped.
- **`seller/ListingManagementToolbar.tsx`** — both sort groups →
  hairline-separated text toggles with `aria-pressed`; count/selection
  logic untouched.
- **`seller/RevenueChart.tsx`** — tooltip `shadow-subtle` removed;
  bordered elevated plate is enough containment for a floating value.
- **`seller/detail/ListingManageActionMenu.tsx`** — Share `secondary` →
  `outline`; the quiet icon cluster stays quiet.
- **`seller/FulfilmentRow.tsx`** — "Mark posted" `secondary` → `outline`;
  print-label primary unchanged.
- **`seller/bulk/BulkDraftSheet.tsx`** — photo remove chip: shadow →
  `border border-border` on the elevated circle.
- **`seller/hub/SellerListingsPerformance.tsx`** — performance section
  aligned to hairline rows.
- **`seller/DropoffCodeSheet.tsx`,
  `seller/storefront/StorefrontRollbackSheet.tsx`** — secondary actions
  → outline.

### catalogimport/

- **`ItemStep.tsx`, `LiveItemStep.tsx`** — sticky import dock loses its
  floating `shadow`; `rounded-xl` thumbnails → utility `rounded-md`;
  secondary actions → outline.
- **`ProgressStep.tsx`, `DraftsView.tsx`** — same outline flip on
  secondary actions; draft rows stay hairline-separated.

### creatorAnalytics/

- **`CreatorAnalyticsHero.tsx`** — scrim band removed; hero reads as
  media + canvas meta.
- **`CreatorAnalyticsPrimitives.tsx`** — `HeroDelta` filled containers →
  quiet toned text on the `MetricLine` grammar; partial-error notice →
  a plain text line, not a boxed alert.
- **`CreatorAnalyticsMetrics.tsx`** — aligned to the typographic
  metric-row grammar (labels left, values right, hairline separators).

### poster/

- Audited — **no edits needed**. `ArchiveCards.tsx` was already
  re-authored in wave 35-D (count pills → meta footer, status pill kept).
  Remaining poster containment is legitimate: viewer top/bottom scrims
  are media-legibility for chrome over imagery, progress bars and
  hotspot markers are the mechanism itself, and the highlight-selection
  overlay is selection — every case the budget exists for.

## Deliberately kept

- `LiveBadge` (red product-signature status) and the viewer-count
  `MediaBadge` over live media — status on media earns containment.
- The sell stepper's filled current-step dot and done check — selection
  and state are what the mark is for; pending steps are bare numerals.
- Sell/create field borders, the dashed dropzone stroke, and honest
  preview projection — inputs and previews are the containment cases.
- Live viewer overlay scrims — text-over-video legibility.
- `LiveProductRail`'s `bg-overlay/90` item plates — an operational
  on-media shelf where a bare list would be unreadable over video; the
  plates are the media-contrast case, not decoration.
- Seller-hub `SellerMetricsGrid`'s `gap-px` hairline grid — it renders
  as one flat typographic stat band (verified in the post capture), not
  a card grid.
- All data contracts: reminder/notify subscriptions, sort/filter state,
  bump cooldown math, fulfil transitions, import progress, host lot
  operations, `aria-pressed`/`aria-current` semantics, countdown ticks.

## Verification

- `npx tsc --noEmit` (web/) → clean, exit 0.
- `npx eslint` on all 37 touched files → clean, exit 0.
- `node scripts/anti-patterns.mjs` → **13/13 enforced detectors clean,
  0 violations** (advisory on-media tokens: 38 report-only, all on
  legitimate carve-outs; report:
  `.flagship/upx-2026-10/upx2-anti-patterns.md`).
- Screenshots (post-change), `research/audit-views/wave36-live/`,
  captured with `web/_w36d-shots.mjs` against the running dev server
  (localhost:3021):
  - `post-d-live-1440.png` / `-390.png` — hero is bare media + flat
    bordered lockup panel; category row reads text toggles; remind-me
    buttons are outline; up-next rows are hairline.
  - `post-d-sell-1440.png` / `-390.png` — stepper is one filled current
    dot + plain numerals; dropzone keeps only its dashed input stroke;
    preview aside is honest media + quiet outline action.
  - `post-d-seller-hub-1440.png` / `-390.png` — stat band is typographic
    hairline columns; revenue chart is bare; TO-DO rows are hairline
    rows.

## Remaining concerns

- The live hero's floating lockup panel (`sm:` up) is the same new
  overlap zone wave 35-D introduced on auctions — worth an eyeball pass
  at 768–1024; it clamps to `max-w-[calc(100%-2rem)]` so worst case is
  a taller panel, not clipped copy.
- `LiveProductRail` item plates are kept as on-media contrast (see
  Deliberately kept); if a later pass wants them flatter, the honest
  alternative is a single scrim shelf behind the row, not bare text on
  video.
- Seller-hub mobile shows the section nav as a wrapped text row; it's
  readable and honest but is a candidate for the same text-toggle
  grammar if a future wave touches the chrome.
- The capture script `web/_w36d-shots.mjs` writes alongside the other
  wave-36 tracks' shots in `research/audit-views/wave36-live/`; the
  pre-change `w36-*` refs in the same directory are unchanged.
