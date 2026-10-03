# Wave 18 — C: Horizontal Rail Carousel Semantics

## Status: complete

Benchmark target (Vestiaire): a horizontally scrolled strip is announced as a
named, bounded carousel (`"…carousel of N items"`) with per-item position
(`"Item 1-3 out of 16"`). Implemented as the APG pattern everywhere:
named region (`role="group"` / landmark + `aria-roledescription="carousel"` +
count in the accessible name) → scroller `role="list"` → items
`role="listitem"` + `aria-roledescription="slide"`. No visual styling, scroll
behavior, or data flow changed — all added structure is layout-neutral
(unstyled wrappers or `display:contents`).

## Files changed

### `web/src/components/home/modules/Rail.tsx` (shared primitive)
- New optional `count?: number` prop; falls back to `Children.count(children)`.
- Outer wrapper is now `role="group" aria-roledescription="carousel"
  aria-label="{label}, {N} items"` (plain label when count is 0/unknown).
- Scroller keeps `role="list"` + `aria-label={label}` + `id` for the existing
  `aria-controls` on the edge arrows (arrows already have aria-labels).
- Items: `Children.map` + `cloneElement` injects `aria-roledescription="slide"`
  onto each child's root node. Chosen over a wrapper div because every caller
  already tags its items `role="listitem"` — a wrapper would produce nested
  listitems; cloneElement adds zero DOM and preserves snap/gap exactly.
  Fragments are skipped (can't take props); non-element children pass through.
- Effect: all existing callers (ListingRail, MemberEditsRail, LooksRail,
  FeaturedSellersRail, EntryBand, CategoryShelf, FeedCategoryPills,
  CuratedEditsRail) now announce a counted carousel with slide items with no
  call-site changes needed. Composite children that don't forward props
  (e.g. `SellerCell`) keep their root `role="listitem"` — they announce as
  list items with position, just without the "slide" phrasing.

### `web/src/components/feed/StoryRail.tsx`
- Wrapped the scroller in `role="group" aria-roledescription="carousel"
  aria-label="Poster stories, {sorted.length} items"`; scroller keeps
  `role="list"`; tiles keep `role="listitem"` and gain
  `aria-roledescription="slide"`.

### `web/src/components/closet/ClosetBrandRail.tsx`
- `<nav>` landmark kept (it's a filter row) + `aria-roledescription="carousel"`
  and name `Filter this closet, {N} filters` where N counts Price drops + All +
  brand chips. Chips intentionally keep native `button`/`aria-pressed` (filter
  toggles, not slides — `role="listitem"` would strip toggle semantics).

### `web/src/components/collections/CuratedRail.tsx`
- Section region: `aria-roledescription="carousel"` +
  `aria-label="Curated collections, {cards.length} items"` (plain label while
  live data loads / count unknowable).
- Scroller → `role="list" aria-label="Curated collections"`.
- Cards wrapped in `role="listitem" aria-roledescription="slide"
  className="contents"` (keeps the card's snap/width as the flex item — the
  card root is a `<button>` that can't take listitem without losing button
  semantics). Skeleton placeholders tagged listitem/slide directly.
- `CuratedRailSkeleton` export: same region/list/listitem semantics + carousel
  roledescription for parity.

### `web/src/components/coown/asset/RelatedAssets.tsx` (rail markup only)
- Fixed dangling `aria-labelledby="related-heading"` — the id didn't exist;
  now on the h2. Added `id="related-count"` on the visible count and included
  it in `aria-labelledby` → region name reads "More markets N items"
  (count text now reads "6 items" instead of bare "6").
- `aria-roledescription="carousel"` on the section; `<ul>` keeps native list
  semantics + `aria-label="More markets, {N} items"`; `<li>` gets
  `aria-roledescription="slide"`.
- Note: the strip becomes a non-scrolling grid on ≥sm — region semantics are
  still accurate (a bounded, countable group).

### `web/src/components/bag/BagBundleSuggestions.tsx`
- Per-seller `<section>`: `aria-roledescription="carousel"` +
  `aria-labelledby` to the group heading (new id `bundle-sugg-{sellerId}`).
- Scroller (already `role="list"`) gains
  `aria-label="Bundle suggestions from @{user}, {N} items"`; items gain
  `aria-roledescription="slide"`.

### `web/src/components/bundle/BundleUpsellRow.tsx`
- Rail scroller wrapped in unstyled `role="group"
  aria-roledescription="carousel" aria-label="More items from @{seller}, {N}
  items"` (count = `visibleItems.length`, tracks active filters). Scroller
  keeps `role="list"` + plain label; picks gain `aria-roledescription="slide"`.
- The separate filter chip `role="group"` above the rail was already labelled;
  untouched.

### `web/src/components/galleria/GalleriaCollectionRail.tsx`
- Scroller wrapped in unstyled `role="group" aria-roledescription="carousel"
  aria-label="Featured collections, {collections.length} items"`; scroller
  keeps `role="list"`; each `<article>` gains `role="listitem"
  aria-roledescription="slide"`.

### `web/src/components/search/SearchAuctionRail.tsx`
- `railAuctions = auctions.slice(0, RAIL_LIMIT)` hoisted so the announced count
  matches rendered slides. Section: `aria-roledescription="carousel"` +
  `aria-label="Auctions, {railAuctions.length} items"`. Scroller →
  `role="list" aria-label="Auctions"`; cards → listitem/slide.
- Loading state gets the same region/list/item semantics (aria-busy kept).

## `count` prop adoption

No in-scope file renders the shared `Rail` — the `Children.count` fallback
covers every existing call site automatically, so all out-of-scope callers get
correct counts untouched. In-scope rails pass their known array lengths into
their own accessible names (`sorted.length`, `cards.length`,
`related.length`, `group.suggestions.length`, `visibleItems.length`,
`collections.length`, `railAuctions.length`, chip count).

## Verification

- `cd web && npx tsc --noEmit` → exit 0
- `cd web && npx eslint <9 touched files>` → exit 0

## Deviations / notes

- Shared `Rail` items get `aria-roledescription="slide"` via `cloneElement`
  rather than a wrapper (avoids nested `listitem` — all callers already tag
  listitems; preserves layout exactly). Fragment children are skipped.
- `RelatedAssets` visible count text now reads "N items" (was a bare number)
  so the `aria-labelledby` region name includes the unit — minimal text
  change, no styling change.
- `ClosetBrandRail` keeps `nav` + button semantics; carousel is conveyed via
  `aria-roledescription` and the counted name rather than list/listitem,
  which would strip the chips' toggle semantics.
