# Wave 31 — Merchandising density + seller culture

User push: "I need eBay-scale merchandising density and Depop's photo culture level." Verified ground truth: seller (avatar/username/verified) shipped on every DiscoveryListingSummary but ProductTile rendered none; six bands existed but no ending-soon/brand merchandising; /browse opened bare.

## Tracks (4 parallel implementers, disjoint ownership)

- **T-A home depth**: `EndingSoonRail` (live board endingSoon, compact lot cards, AuctionCountdownChip suppressed leaves, role=timer aria-live=off) + `TrendingBrandsRail` (top-8 brands derived from feed units, most-liked cover, ?brand= facet links). MODULE_BANDS re-cadenced: RecentlyViewed 8 / EndingSoon 16 / FreshDrops 24 / Looks 32 / TrendingBrands 40 / MemberEdits 48 / FeaturedSellers 56 / Galleria 64.
- **T-B seller presence**: ProductTile opt-in `showSeller` — 20px avatar + @handle + verified dot, bg-overlay chip bottom-left on media, pointer-events-none + aria-hidden (folds ", by @h" into the tile's accessible name; never a nested link). Null seller/dead avatar → nothing renders.
- **T-C browse/search**: `BrowseCategoryRail` (real covers+counts from category directory, ?department= canonical scope — NOT ?category which is suppressed on browse) + `BrandFacetChips` (relaxed-base brandFacets tally, Chip links merge via writeFilterParams, selected chip links to removed set). Preamble slots on /browse + /search results.
- **T-D auctions hub**: `FeaturedLot` — soonest-ending live lot as section-lead hero inside the live tabpanel, featuredId dedupe through AuctionsContentArea, suppressed while filters active.

## Independent review → repairs

P1s fixed:
- FeaturedLot's secondary "Ending soon" rail re-sold lots 2–5 the runway grid re-renders → rail REMOVED (runway already is the ending-soon story).
- FeaturedLotHero ≈ LeadSpotlight's AuctionLead verbatim → extracted shared `components/auctions/AuctionLead.tsx` (`AuctionLeadHero` variant feed|section + shared `auctionEndsIn`/`auctionBidLine`). Also caught reviewer-missed tone bug: FeaturedLot used surface `text-danger-text` on media where scrim tones (`text-scrim-danger`) are authored — shared component uses scrim tones.
P2s fixed: home EndingSoonRail skips live[0] (hero's lot — same board key); TrendingBrands counts fixture-only (live feed-sample counts misstate catalogue, EntryBand rule) + status==='sold' + cover-before-threshold; showSeller threaded as opt-in prop through MasonryGrid/Band/RenderUnit/ListingRail (opted in: HomeFeed chunks, RefinedResults browse/search, ExploreFeedCanvas, FreshDrops/RecentlyViewed rails — NOT moodboards/collections/related-looks/bag/PDP rails/SearchLanding); BrandFacetChips hrefs read live window.location.search + drop stale ?page; BrowseCategoryRail scrim → canonical via-media-overlay-scrim/60; seller chip → logical start-/ps-/pe- props (RTL).
Kept: mobile /browse shows both chips (scope control) + tile rail (merchandising) — Depop does the same; documented.

## Gates (repaired build)

tsc 0 · eslint clean · anti-patterns 13/13 enforced (0 violations, advisories foreign) · build 117 routes · route smoke 89/89 · 0 console errors · visual re-capture verified.

## Visible delta

/browse + /search + /explore + home walls now carry seller identity on every tile (Depop). /auctions opens on a real featured lot. Home feed has 8 authored bands incl. real urgency + brand shelves. /browse leads with category tiles + trending brands.
