# Wave 35 — Agent D report: auction + PDP media chrome

Scope owned: `web/src/components/auctions/**`, `web/src/components/pdp/**`,
`web/src/components/poster/ArchiveCards.tsx`,
`web/src/components/look/RelatedLooks.tsx`,
`web/src/components/profile/LooksGrid.tsx`,
`web/src/components/bundle/BundleBuilder.tsx`,
`web/src/components/orders/OrderSaleReceiptSection.tsx`,
`web/src/components/coown/EducationBand.tsx`.

## The change — scrim labels and filled chips off, canvas meta on

The remaining AI tells on the auction/PDP surfaces were of three kinds:

1. **Scrim-label cards** — gradient bands + white overlay text + counts on
   media (discovery world tiles, the lead hero's full lockup).
2. **Filled `rounded-full` Chip rows** — category/price filters, star-rating
   filters, offer suggestions and expiry — where the house's text-toggle
   grammar (quiet group label, hairline-separated options, weight = active)
   is the authored pattern.
3. **Media-overlay chips restating canvas meta** — runway countdown chip,
   viewer-bid chip, "Sold" stamps, collection piece-count badges,
   archive view/frame pills — all facts that live truthfully in the
   metadata stack below the media.

Containment is now reserved for meaning: `LiveBadge` (status), the watch
affordance (control), `MediaBadge` status marks (play/count/paused), and
the poster status pill ("Nh left"/"Archived"). Everything else reads on
canvas.

## What changed (file:line)

### `web/src/components/auctions/hub/AuctionsFilterSortBar.tsx`
- Dropped the `Chip` import; category facets and price bands are now the
  sort bar's own text-toggle grammar — `Category`/`Price` group labels in
  `text-meta`, `aria-pressed` buttons at `text-body`, `h-3.5 w-px
  bg-border-subtle` separators, `font-semibold text-text-primary` on the
  active option, `after:-inset-y-1` hit padding (L91–164). Live facet
  counts preserved as quiet `tnum` suffixes on category options. Facet,
  price-band and sort gating logic untouched.

### `web/src/components/auctions/hub/AuctionsBoardToolbar.tsx`
- Desktop search field `rounded-full` → `rounded-md` (L57) — a field is a
  utility surface, not a pill. Clear affordance keeps its `rounded-full`
  transparent hit target (a control affordance, not a filled chip).

### `web/src/components/auctions/hub/AuctionsDiscoveryTail.tsx`
- Category world tiles: removed the bottom `from-media-overlay-scrim`
  gradient + white name/count overlay. Now bare `h-24 sm:h-28` rounded
  media with `displayName` as a `clamp-1` semibold caption and
  `N auctions` as `text-meta` beneath (L55–77). Same filter action, same
  listitem/button semantics, same axe-safe naming (visible text is the
  accessible name — comment preserved).

### `web/src/components/auctions/AuctionLead.tsx`
- `AuctionLeadHero` re-authored (L105–163): the full media scrim lockup
  (gradient + overlay title/countdown/bid/CTA) is gone. Bare `rounded-xl`
  media carries only `LiveBadge`; the copy lockup sits in flow under the
  media below sm, and from sm up floats as a flat `rounded-lg` bordered
  `bg-surface-elevated` panel on the media's leading edge — Vinted's hero
  grammar (the words sit on a surface, media stays bare). Countdown is
  ink escalation (`text-primary`/`warning`/`danger`, `role="timer"`,
  minute-granularity polite live region + aria-hidden tick leaf, both
  `suppressHydrationWarning`). "Place a bid" is the one `bg-brand`
  action. One link still owns the whole lockup.

### `web/src/components/auctions/FeaturedLot.tsx`
- `FeaturedLotSkeleton` re-tuned to the new lead silhouette — media
  `h-40 sm:h-56 lg:h-64`, then a `h-4 w-40` countdown stub and `h-6 w-2/3`
  title line, so skeleton → lead still never re-flows the board (L35–38).

### `web/src/components/auctions/AuctionRunwayCard.tsx`
- `AuctionRunwayCard` media is now bare: image + `LiveBadge` + watch
  affordance only (L55–72). The countdown moved off the media into the
  tile's own status line — the first meta row, `tnum text-caption` toned
  by `auctionStatusTone` (L74–78). Viewer bid position rides the bid
  count line (`· Leading`/`· Outbid`, `viewerStatusTone`) instead of a
  separate on-media chip (L110–119). The `ViewerBidChip` component is
  retired.
- `AuctionSupportingTile` unchanged in structure — it already carried
  countdown + viewer status as text meta; kept.

### `web/src/components/auctions/AuctionCard.tsx`
- New exported `auctionStatusTone` (L89–102) — the on-canvas escalation
  ramp shared by the compact tile's status line and the runway card:
  `text-text-muted` while the window has room, `warning` under the hour,
  `danger` in the final five, ended lots read the ledger outcome tones.
- New exported `viewerStatusLabel`/`viewerStatusTone` (L118–129) — the
  viewer's position as canvas meta (`winning`/`won` → success, `outbid`/
  `lost` → danger, `active` → secondary), shared with the runway and
  supporting tiles. `auctionChipLabel`/`auctionChipUrgency` unchanged —
  every countdown still ticks from the real endsAt/startsAt.

### `web/src/components/auctions/index.ts`
- Barrel updated: `ViewerBidChip` export removed; `auctionStatusTone`,
  `viewerStatusLabel`, `viewerStatusTone` exported from `./AuctionCard`
  (L1–8). Zero remaining references to `ViewerBidChip` in `src/`.

### `web/src/components/pdp/PdpGallery.tsx`
- `AuctionDeadlineChip`: the linked countdown no longer renders as a
  danger-tinted pill — `bg-overlay rounded-md` quiet scrim surface with
  an `auction` glyph and the label toned `text-scrim-warning` /
  `text-scrim-danger` by the shared `countdownUrgency` ramp (L460–483),
  matching `AuctionCountdownChip`'s grammar exactly. Still only renders
  when a real board auction or a payload `auctionEndsAt` exists; the
  payload-only case stays an informational `MediaBadge` with no invented
  destination (L491–497). The 1s tick stays isolated to the chip.

### `web/src/components/pdp/CuratedCollectionsRail.tsx`
- Removed the "Curated by ThryftVerse" eyebrow, the bordered `bg-surface-alt`
  card frame, the on-cover `MediaBadge` piece count, the "Collection"
  kicker and the circled-arrow chrome. Each entry is now a bare
  `aspect-landscape` rounded cover with a single meta line — title left,
  `tnum` piece count right (`text-meta`) — plus an optional `clamp-1`
  subtitle (L88–128). Same link target, `aria-label` still carries
  "{title}. {n} pieces". Unused `Icon`/`MediaBadge` imports removed.

### `web/src/components/pdp/SeenInLooksRail.tsx`
- Removed the `eye` icon prefix and the "Styled by the community"
  subtitle — the section title is the label (L88–90). Unused `Icon`
  import removed.

### `web/src/components/pdp/PdpMarket.tsx`
- Removed the "Sold" `MediaBadge` stamped on every comparable's media —
  the strip's own heading ("Similar sold items") already states it;
  repeating it per-card was label-everything chrome (L361–373). Sale
  price + sold date meta lines unchanged. Unused `MediaBadge` import
  removed.

### `web/src/components/poster/ArchiveCards.tsx`
- `CountPills` retired — the stacked on-media view/frame `MediaBadge`
  pair is gone. The status pill ("Nh left"/"Archived") stays — status
  earns containment — and the counts moved into the meta footer:
  "3d ago · 4 frames · 1.2k views" via the new `countsLabel` helper
  (L42–55, L95–113). Highlight cards keep the bookmark badge and gain a
  quiet `N frames` line under the title when multi-frame (L157–179).

### `web/src/components/pdp/PdpReviews.tsx`
- Star-rating filter `Chip`s → the text-toggle grammar: `Rating` group
  label, `All` + per-star `aria-pressed` buttons separated by hairlines,
  weight on the active option (L350–408). Star glyph kept (it *is* the
  unit); per-level counts still suppress while the histogram already
  carries them. `Chip` import removed; `Fragment` imported.

### `web/src/components/pdp/ListingQA.tsx`
- The question-total count beside the section title was a tinted
  `rounded-full bg-surface-alt` pill around a single digit — now plain
  `tnum text-meta` (L171–178).

### `web/src/components/pdp/OfferSheet.tsx`
- Quick-set suggestion `Chip`s → thin-outline `rounded-md border
  border-border` buttons (commit an amount, not a selection — field
  stroke grammar) (L300–315).
- Expiry `Chip`s (24/48/72h) → single-select text toggles with hairline
  separators and `aria-pressed` (L322–356). `Chip` import removed;
  `Fragment` imported. Offer math, validation, floor feedback and the
  review step untouched.

## Deliberately kept

- `LiveBadge`, `AuctionWatchButton` (media variant), `MediaBadge` status
  marks (play icon, image counter, archive status pill, `SoldOverlay`,
  `SustainabilityChip onMedia`) — status/controls/media-legibility are
  the cases containment exists for.
- `AuctionCountdownChip` itself — its `bg-overlay` scrim is the quiet
  status grammar, already compliant; the board just no longer hangs it
  on the runway media where the meta stack can carry it.
- All live data contracts — countdown tick, bid counts, reserve honesty,
  pre-bid counts, `role="timer"` live regions, hydration suppression,
  stretched links, aria-pressed semantics, list roles.
- `look/RelatedLooks.tsx`, `profile/LooksGrid.tsx`,
  `bundle/BundleBuilder.tsx`, `orders/OrderSaleReceiptSection.tsx`,
  `coown/EducationBand.tsx` — audited, already clean (no chips, no
  scrims, no filled pills); no edits needed.

## Verification

- `npx tsc --noEmit` (web/) → clean, exit 0.
- `npx eslint` on all 16 touched files → clean, exit 0.
- `node scripts/anti-patterns.mjs` → **13/13 enforced detectors clean,
  0 violations** (report: `.flagship/upx-2026-10/upx2-anti-patterns.md`).
- Screenshots (post-change), `research/audit-views/wave35-live/`:
  - `post-d-auctions-1440.png`, `post-d-auctions-390.png` — lead hero is
    bare media + flat copy panel; category rail is bare media + canvas
    meta; filter bar reads text toggles. Capture adapted from
    `web/_w35-shots.mjs` against the running dev server (localhost:3023).

## Remaining concerns

- The lead hero's floating copy panel (`sm:` up) is a new overlap zone —
  worth an eyeball pass at intermediate widths (768–1024); it clamps to
  `max-w-[calc(100%-3rem)]` and `clamp-2` the title, so worst case is a
  taller panel, not a clipped one.
- The countdown in the hero is ink-on-canvas now; in `final` it reads
  `text-danger-text` on the elevated panel — intentionally quieter than
  a gold/red pill, matching the detail clock's ramp.
- The `wave35-live` capture script writes alongside agent A's post shots;
  the `tv-*` pre-change refs in the same directory are unchanged.
- `AuctionsDiscoveryTail` world tiles render an empty `bg-surface-alt`
  media box when `representativeImageUrl` is absent — honest placeholder
  state, kept rather than fabricating art.
