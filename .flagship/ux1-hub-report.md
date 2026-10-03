# UX1 — Auction hub visual/UX polish wave

Status: **complete**. `npx tsc --noEmit` clean; `npx eslint --quiet` clean on all
owned files. No behavior, data-model, or API changes — watchlist toggle,
viewer bid status, lifecycle labels, load-more, query/price/category filters
and live sort all work exactly as before.

## What changed

### `web/src/components/auctions/AuctionCard.tsx` (rewritten tile anatomy)

Before: media carried up to four floating elements (live badge, watch eye,
countdown scrim chip, viewer-status scrim chip); metadata was title →
price+bid-count row → buy-now → progress → seller row; aspect ratio varied
per listing (fixture ratios 0.70–1.00 → ragged grid).

After (Depop/eBay grammar, per the spec stack):

- **Media dominates.** Consistent 3:4 frame (was per-listing ratio), house
  `media-zoom` 3% hover (same as `ProductTile`). On-media chrome is now only
  the live badge (top-left) and the bare 44px watch affordance (top-right,
  `right-0 top-0` matching `TileQuickActions` placement).
- **One tight metadata stack:**
  1. Status/countdown line (`text-caption`, `tnum`, urgency-toned) — quiet
     muted while far, amber under an hour, strong red in the final five
     minutes. Ended lots take the ledger's outcome tones ("Sold" secondary,
     "Reserve not met"/"Payment expired" amber, cancelled/dead muted) instead
     of a flat scrim chip.
  2. Title — `clamp-1`, `text-body font-medium` (was 15px body-emphasis).
  3. Bid line — `£X` at the house price weight (`text-body-large font-bold`,
     same as `TileMetadata`) + `· N bids` muted + `· Outbid/Leading/…` toned
     suffix (the `AuctionSupportingTile` grammar; replaces the second scrim
     chip on media).
- **Reserve honesty, real only:** "Reserve met"/"Reserve not met" on live
  lots where the wire carries `reservePrice` — the contract's sanctioned
  met/not-met read (never the number). Upcoming lots show nothing (no bids
  yet); ended lots already carry the outcome in the status line.
- **Buy-now line** now only renders on live lots (a dead "Buy now" on a
  closed auction was noise).
- **Upcoming lots** read "Opening bid £X" instead of "£X · 0 bids" (the
  `· N bids` count is suppressed pre-open — a zero count on an unstarted
  lot is tautology); inside the final hour the status flips from wall-clock
  "Starts 8:30pm" to ticking "Starts in 4:12".
- **Ended label truthfulness:** `auctionChipLabel` now returns "Sold" /
  "Payment expired" where it previously flattened every non-cancelled,
  non-reserve-miss run to "Ended" (matches `AuctionResultRow` grammar;
  propagates to the runway card and bid dock, which share the helper).
- **Seller row removed** — Depop/Vestiaire omit seller on grid tiles
  (density evidence: Vestiaire +4 items/screen after removal); seller
  identity stays on the runway card and the detail surface. This dropped
  the fixture `userById`/`listingById`/`DATA_MODE` lookups — the tile no
  longer needs the catalogue at all.
- **Bid-war fire glyph removed** — the real count stays ("· 8 bids"); the
  flame icon was decorative escalation (icon-grammar rule: no novelty
  symbols in metadata).
- Progress hairline now `h-px` flat (was h-0.5 rounded pill) and renders
  live-only — upcoming sits at 0 and ended is always full, so the mark was
  dead pixels there.
- Stretched-link aria-label now says "opening bid £X" for upcoming lots
  (was "current bid" over a lot nobody can bid on).

All exports consumed by `AuctionRunwayCard`, `AuctionBidDock`, my-bids and
`SearchAuctionRail` kept with identical signatures.

### `web/src/components/auctions/hub/AuctionsHubPrimitives.tsx`

- New `AUCTION_EMPTY_ACTION` map — scope-empty recovery targets: live→
  "See upcoming auctions", everything else → "Browse live auctions".

### `web/src/components/auctions/hub/AuctionsContentArea.tsx`

- Local `BoardSkeleton` matching the new tile anatomy (3:4 media + status/
  title/price lines) on the content grid's rhythm — the shared
  `AuctionBoardSkeleton` (4:5 media, `xl:grid-cols-4`) no longer matched
  either the tiles or the grid. Shared skeleton file untouched (my-bids
  owns a consumer).
- Watching grid moved to the dense house rhythm: 2 / 3 / 4 / 5 cols +
  `min-[1440px]:grid-cols-6` (Amendment A1: Depop packs ~6 at 1440).
- **Empty states are honest recoveries, not seller prompts.** A scoped
  empty board now routes to the scope with stock via `onSwitchScope`
  (replaces `onNavigateCreate`/`onSwitchLiveScope`; the header already
  carries a persistent Create action). Filter-aware empty unchanged:
  "No auctions match these filters" + Clear filters.
- Watching skeleton count 4→6 to match the new grid density.

### `web/src/components/auctions/hub/AuctionsFilterSortBar.tsx`

- Price bands and the live-sort toggle now share **one toolbar row** —
  filters left, sort right (`ml-auto`), the catalogue convention. Each
  side keeps its own `role="group"` + aria-label; either half alone still
  renders the row. Was two stacked rows (`mt-4`/`mt-3`) with the sort
  group orphaned under the filters.
- Search/category row unchanged (pill field at chip height — pills only
  for chips/search, per policy).

### `web/src/app/auctions/page.tsx`

- Wiring only: `onSwitchScope={setScope}` replaces
  `onNavigateCreate`/`onSwitchLiveScope` props.

## Before/after rationale

The tile previously read as assembled chrome: two scrim chips + a badge +
a button over every image, variable media heights, and a 5-line metadata
column. Now the media carries only motion that means something (live
pulse) and the one action (watch), while the market state lives in a
three-line stack below — the eBay tile anatomy (signal → title → price)
with Depop's bare-tile density. Urgency is honest: tone escalates only
inside real windows (<1h warm, <5m strong), and every claim on the tile
(Reserve met/not met, Sold, bid counts) derives from the wire/contract.

## Concerns / notes for the orchestrator

- **Watch glyph is an eye, not a heart.** `AuctionWatchButton` (outside
  my file boundary) owns the eye-glyph grammar shared with mobile. The
  affordance itself matches spec (bare, always-visible, 44px, invisible
  chrome); swapping eye→heart would fork watchlist behavior and blur it
  with the listing wishlist's heart. Flagging for a global decision, not
  a tile-local override.
- **Live continuation grid unchanged** (`AuctionsLiveScope.tsx` is outside
  my boundary): it still steps 2/3/5 where the watching board now steps
  2/3/4/5/6 — a minor breakpoint mismatch at lg. Recommend aligning it in
  a follow-up to `sm:3 lg:4 xl:5 min-[1440px]:6`.
- `app/auctions/loading.tsx` and `my-bids/` still use the shared 4:5
  skeleton — transient aspect shift only during route-level loads.
- `pressable` tile-scale and stretched-link a11y unchanged; icon-only
  watch button keeps its aria-label via the shared component.
