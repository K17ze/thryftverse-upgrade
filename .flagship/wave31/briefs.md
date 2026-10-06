# Wave 31 — Merchandising density + seller culture (web/)

Ground truth (verified): DiscoveryListingSummary.seller (avatar/username/verified) ships on every tile but ProductTile shows none — the wall is anonymous. Six module bands exist but no ending-soon or trending-brand merchandising. /browse opens bare facets+grid. Mixed units + span-2 featured tiles already work in MasonryGrid.

## T-A — Feed merchandising depth
New modules EndingSoonRail (live auctions ending first, compact rail cards w/ suppressed countdown leaves via MediaBadge + role=timer, aria-live off) and TrendingBrandsRail (top brands derived from the units prop — count/cover from real listings, link to /browse?brand= facet, omit when <3 brands). Re-cadence MODULE_BANDS: RecentlyViewed 8, EndingSoon 16, FreshDrops 24, Looks 32, TrendingBrands 40, MemberEdits 48, FeaturedSellers 56, Galleria 64. Self-omit live-mode when empty. Owns: home/modules/{EndingSoonRail,TrendingBrandsRail}.tsx (new), HomeFeed.tsx band array + imports ONLY.

## T-B — Seller presence on tiles (Depop signature)
ProductTile gains opt-in showSeller → avatar chip overlaid bottom-left on media: 20px avatar + @username, verified dot when seller.verified. Reuse MediaBadge tone grammar for the chip; no glass/gradient. Thread through MasonryGrid + MasonryBand listing branches (feed walls opt in) and ListingRail. Hide chip when seller is null — never fabricate. Applies on mobile 2-col too (Depop parity). Owns: cards/ProductTile.tsx, feed/MasonryGrid.tsx, feed/masonry/MasonryBand.tsx, home/modules/ListingRail.tsx.

## T-C — Browse + search composition
/browse top gains a category tiles rail (real covers + real counts — reuse the auctions-hub Categories tile pattern) plus a compact trending-brands chip row derived from the result set/facets. /search gains a related-brands/facet chip strip under the query header when results exist. Hides entirely when empty — no invented data. Owns: app/browse/*, app/search/* (+ co-located components only).

## T-D — Auctions hub featured lockup
/auctions gets a featured-lot lockup: soonest-ending live auction as composed hero (reuse LeadSpotlight data path useAuctionBoard('live',{sort:'endingSoon'}); same suppression discipline), tighter rung than home lead (h-40 sm:h-56 lg:h-64), plus an ending-tonight secondary rail when >=2 more live lots. Featured lot deduped from its own grid by id. Owns: app/auctions/*, components/auctions/FeaturedLot.tsx (new).

## Gates (all tracks)
tsc · eslint · anti-patterns (timer/live-region rules for countdowns) · no raw colors/one-off classes — tokens only · skeleton parity for async modules · 44px hit grammar · live-mode honesty (omit, never fabricate) · sentence-case module titles via existing ModuleSection text-module-title rung.
