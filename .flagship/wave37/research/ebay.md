# eBay UI/UX live research — marketplace surfaces (2025→2026)

**Research date / access date:** 2026-10-07 (UTC)
**Scope:** point-to-point UI/UX of eBay's marketplace surfaces — result cards, PDP, filters/sort, auctions, trust modules, loading/empty states, motion, and 2025–2026 design-system changes — benchmarked against ThryftVerse web (`web/src/components/{cards,search,pdp,auctions,filters,feed}`).
**Method:** live web search + fetches of ebayinc/engineering blogs, eBay Playbook (Evo), eBay Help, a live `ebay.co.uk/itm` page DOM, machine-readable DOM maps of the current SRP, Baymard Institute research, and Reddit/forum/community reporting as secondary evidence. Repo state verified by direct reads/greps — nothing inferred.
**Note on eBay parity:** ThryftVerse is already unusually deep (proxy bidding, reserve honesty, applied-filter tokens, price histogram, saved searches, buyer-protection disclosure). Findings below are deliberately *remaining* deltas — each grep-verified as absent or partial.

---

## 1. Sources

| # | URL | Publisher | Date | Accessed | Type | Claim(s) used |
|---|-----|-----------|------|----------|------|----------------|
| S1 | https://innovation.ebayinc.com/stories/ebay-introduces-intuitive-search-redesign-to-elevate-shopper-experience/ | eBay Inc (Innovation) | 2024-08-08 | 2026-10-07 | PRIMARY DOC | SRP redesign: larger hi-res images, rounded image corners, uniform image sizes, "Shopping View" (full-width gallery, no sidebar ads), centralized delivery/shipping options, interactive price graph filter, redesigned top filters + left nav |
| S2 | https://www.valueaddedresource.net/ebay-image-scrolling-in-search-results/ | Value Added Resource (Liz Morton) | 2025-07-01/02 | 2026-10-07 | SECONDARY ANALYSIS + COMMUNITY REPORT | SRP tiles show up-to-4-image scrolling: dots under the thumbnail + hover arrows, no click-through needed; "shop visually similar" magnifier icon bottom-left on some card images (excluded from sponsored cards); community-sourced details |
| S3 | https://www.valueaddedresource.net/ebay-moves-ads-description-item-specifics-item-page/ | Value Added Resource | 2025-10-31 (upd 11-10) | 2026-10-07 | SECONDARY ANALYSIS | Current VI page module order: eBay Live/Promoted Stores banner → ad row → gallery/title → seller panel → CTAs → 2 ad rows → Item Specifics → Description → About Seller/Feedback → Promoted Stores ad → Reviews → ad wall. Test variant moves description above specifics; eBay's stated goal (since 2023): specifics + description above ads |
| S4 | https://www.ebay.co.uk/itm/394220026154 | eBay UK (live item page) | n/a (live DOM) | 2026-10-07 | DIRECT OBSERVATION | VI anatomy: seller name + (feedback score) + "99.7% positive" + private-seller rights note; price + "or Best Offer"; "Condition: Used"; CTAs Buy it now / Add to basket / Make offer / Watch this item; Postage cost + service + "See details"; "Located in: Kelseyville, California"; "Delivery: Estimated between Fri, 21 Jun and Wed, 26 Jun to 97229"; "Returns: No returns accepted. See details"; Payments row; "Shop with confidence — eBay Money Back Guarantee — Get the item you ordered or your money back" module; "About this item" specifics; item number + Report item |
| S5 | https://playbook.ebay.com/ and /foundations/motion | eBay Playbook (Evo) | live, © 2026 | 2026-10-07 | PRIMARY DOC | Evo system: proprietary typeface (Market Sans), accessible color pairs labeled AA/AAA, iconography/illustration libraries, motion tenets Purposeful/Complementary/Natural, product transitions, motion tokens page, layout grammar Uniform/Masonry/Mosaic image ratios, Interaction levels + states, Object styles |
| S6 | https://playbook.ebay.com/articles/ebay-design-2025-in-review | eBay Design | 2026-01-22 | 2026-10-07 | PRIMARY DOC | 2025 shipped: eBay Live overhaul surfaced front-and-center; AI conversational search ("present when it adds value, quiet when it doesn't"); "See on Model" AI imagery on PDP for select fashion items + style suggestions; eBay Balance; magical listing (photo→full listing); My Closet (AU) |
| S7 | https://www.figma.com/blog/how-ebay-built-a-bridge-between-brand-and-product-with-figma/ | Figma blog (feat. eBay OneExperience) | 2025 | 2026-10-07 | SECONDARY ANALYSIS | Evo announced Nov 2024; Playbook = 280+ pages, 2,700+ media, in-house; accessibility annotations (Include plugin) baked into workflow |
| S8 | https://www.ebay.ca/help/selling/selling-tools/ebay-authenticity-guarantee?id=4644 + ebay.co.uk equivalents | eBay Help | live | 2026-10-07 | PRIMARY DOC | Authenticity Guarantee = **blue checkmark/badge** shown in search results AND top-right of item page AND checkout AND purchase history; auto-applied, no opt-in/out; covers sneakers, watches (£1,500+), etc. |
| S9 | https://www.ebay.co.uk/help/selling/listings/creating-managing-listings/cancelling-listing?id=4146 | eBay Help | live | 2026-10-07 | PRIMARY DOC | Auction mechanics vocabulary: "reserve price not met/met" is the canonical grammar; 12h end-early boundary; bids cancel vs sell-to-highest |
| S10 | https://browse.sh/skills/ebay.com/search-products-i9m1v2 (mirrored at explainx.ai) | browse.sh / explainx.ai agent skill docs | live (2026 DOM) | 2026-10-07 | SECONDARY ANALYSIS (DOM map of live SRP) | Current `li.s-card` anatomy: `.s-card__image`, `.s-card__title`, `.s-card__subtitle` (condition + key item specifics), `.s-card__price`, attribute rows incl. "or Best Offer", "+$27.11 delivery", "Located in Canada", "12 watchers", coupon rows, seller row "buybackboss 99.6% positive (34.3K)" in Sold mode, "View similar" action; `h1.srp-controls__count-heading` = "776 results for …"; `.srp-applied-filter` chips; left-rail `ul.x-categories__list` dept tree; popular-filter shortcuts above results; LH_BO/LH_FS/LH_BIN/LH_Auction/LH_Sold facet params |
| S11 | https://apify.com/fetch_cat/ebay-marketplace-scraper.md + https://apify.com/memo23/ebay-search-scraper-ppe/api/openapi | Apify actor docs | 2026 | 2026-10-07 | SECONDARY ANALYSIS | SRP-exposed card fields confirmed: condition, shipping cost, listingType (auction/BIN/best_offer), bestOffer flag, bids, timeLeft, watchers "when shown", seller feedback % + count, freeReturns; Sold mode adds soldPrice/soldDate/listingStatus/bestOfferAccepted |
| S12 | https://www.valueaddedresource.net/ebay-explore-ai-discoverability-fashion-shopping/ | Value Added Resource | 2025 | 2026-10-07 | SECONDARY ANALYSIS | eBay Explore (UK→US): AI-curated fashion feed; **tiles show only price + sometimes brand — no titles, no seller**; every thumbnail carries a "search visually similar" icon lower-left; personalization interest picker; reactivated at ebay.com/explore in latest app |
| S13 | https://www.valueaddedresource.net/ebay-visual-search-shop-similar-app/ | Value Added Resource | 2025 | 2026-10-07 | SECONDARY ANALYSIS | App home feed: press-and-hold a tile → "share / shop similar" sheet → visually-similar results; Shop-the-Look rollout in app |
| S14 | https://reddit.sentinel-team.org/subreddits/Ebay/snapshots/2026-04-16T01%3A28%3A40.202621Z | Reddit sentiment snapshot (r/Ebay) | 2026-04-16 | 2026-10-07 | COMMUNITY REPORT | User report: search facet limiters (e.g., size XL) appeared to stop filtering — accuracy complaints; Poshmark cited as improved |
| S15 | https://www.valueaddedresource.net/ebay-ai-magical-listing-complaints/ | Value Added Resource | 2025–2026 | 2026-10-07 | COMMUNITY REPORT + SECONDARY | Forced AI listing flow (no opt-out) produced sustained seller backlash — wrong metadata causing INAD risk; "no way to say no" is the complaint pattern |
| S16 | https://baymard.com/research-articles/product-listing-information + /list-item-design-ecommerce | Baymard Institute | ongoing benchmark | 2026-10-07 | SECONDARY ANALYSIS (UX research) | 50% of sites fail to show adequate list-item attributes; 5 essential attributes; consistency of attributes across items is critical; 64% fail presentation |
| S17 | https://baymard.com/research-articles/how-to-design-applied-filters + /current-state-product-list-and-filtering | Baymard Institute | 2025 benchmark | 2026-10-07 | SECONDARY ANALYSIS | Applied-filters overview required (~20–28% fail): confirmation, one-click removal, list context |
| S18 | https://baymard.com/blog/horizontal-filtering-sorting-design | Baymard Institute | ongoing | 2026-10-07 | SECONDARY ANALYSIS | Horizontal filter toolbars break down past ~6–8 filter types; sidebar rail better for many-facet catalogs |
| S19 | https://apps.apple.com/us/app/ebay-online-shopping-selling/id282614216 + apkmirror | Apple App Store / APKMirror | through 2026-10-05 | 2026-10-07 | PRIMARY DOC | Weekly release cadence (v6.276.0, Oct 2026); boilerplate notes — features ship server-side/A-B |
| S20 | https://www.valueaddedresource.net/ebay-ai-item-detail-highlights/ | Value Added Resource | 2025 | 2026-10-07 | SECONDARY ANALYSIS | eBay.AI generated "item detail highlights" on VI pages near CTA; mockups show AI-summarized truncated description with disclaimer (controversial — see anti-patterns) |
| S21 | https://innovation.ebayinc.com/stories/how-ebay-modernized-the-most-important-page-on-our-platform/ | eBay Inc (Innovation) | 2023–2024 | 2026-10-07 | PRIMARY DOC | VI page = 250M views/day; module-by-module migration; speed/availability budgets govern page quality |
| S22 | https://roverextension.com/ebay-auction-countdown | Rover (3rd-party watchlist tool) | live | 2026-10-07 | SECONDARY ANALYSIS | Market gap evidence: eBay desktop lacks real-time outbid/ending alerts (app-only pushes); watchlist cards want countdown + bid count + outbid marker + "ending soon" hero raise |
| S23 | https://baxity.com/ebay-launches-ai-shopping-agent-for-personalized-shopping | Baxity | 2026-08-21 | 2026-10-07 | SECONDARY ANALYSIS | Agentic AI shopping assistant launched (US): inline predictive messages + on-request recommendations during browse |
| S24 | https://www.linkedin.com/posts/raul-romero-martinez_its-incredible-to-see-how-much-the-ebay-activity-7420252611045535745-uRRY | LinkedIn — Raul Romero (eBay Sr TPM) | 2026-01 | 2026-10-07 | COMMUNITY REPORT (employee source) | "See on Model" tested on PDP for select fashion items late-2025→rolled; purpose = fit/style confidence |
| S25 | https://www.amansinghsarna.me/ebay-search-results-page-redesign | Aman Singh (eBay SRP designer) | ~2024 | 2026-10-07 | SECONDARY ANALYSIS (designer case study) | SRP redesign rationale: clutter/density overwhelmed users; redundant filter entry points; non-standardized cards; gallery view for visual categories vs list for technical; left-nav changes drove +$144M GMV claim |
| S26 | https://www.valueaddedresource.net/ebay-moves-category-bottom-of-listing/ + /ebay-reneges-ad-placement-item-page/ | Value Added Resource | 2024–2025 | 2026-10-07 | SECONDARY ANALYSIS + COMMUNITY REPORT | Anti-pattern evidence: breadcrumbs moved to page bottom; ad modules kept above item specifics despite promise; 300+ sponsored rows with infinite ad-insertion on scroll |

---

## 2. What eBay actually does today (verified state, Oct 2026)

**Result card (`li.s-card`, S10/S11):** image → title (2-line clamp) → subtitle line carrying **condition + key item specifics** → price (with strikethrough was-price when discounted) → attribute rows appended per available fact: `or Best Offer` · `+$X delivery` / `Free shipping` · `Located in X` · `N watchers` · coupon text · `Authenticity Guarantee` tick · auction rows `N bids` + `Time left` · seller row `username %positive (score)` in Sold/comp layouts. Sponsored cards carry a "Sponsored" disclosure. Density: 3–5 grid columns desktop; List view retains the richest attribute stack.

**Tile interactions (S2):** hover arrows + 4-dot pager browse up to 4 photos in-place; magnifier "shop visually similar" icon bottom-left on eligible non-sponsored cards.

**Filters (S1/S10):** left-rail department tree + collapsible facet groups with counts, "All Filters" overlay, popular-filter shortcuts above results, `.srp-applied-filter` removable chips, sort dropdown ("Best Match / Time: ending soonest / Time: newly listed / Price + Shipping: lowest first / Distance: nearest first"), "Save this search" heart→bell subscription, `h1` result count "N results for X".

**PDP (S3/S4):** gallery left (thumbnails, hover-magnifier on desktop, lightbox; in-app swipe pager) + right lockup: seller panel (name, feedback score, `% positive`, private-seller rights note) → price + `or Best Offer` → Condition row → CTA stack (Buy It Now / Add to basket / Make offer / Watch) → Postage `cost · service · See details` → `Located in` → `Delivery: Estimated between <dates>` → `Returns:` → Payments → **"Shop with confidence — eBay Money Back Guarantee — Get the item you ordered or your money back"** named module → About this item (item specifics ledger) → description → About this seller/feedback → reviews → ad modules. Blue AG tick top-right on authenticated items.

**Auction UX (S9/S11/S22):** `Time left` near top; `N bids`; `Reserve not met/Reserve met` honesty; proxy/auto bidding with max-bid model; watchlist with outbid + ending-soon push alerts (app only — a real desktop gap per S22); bid history ledger.

**Trust (S4/S8):** Money Back Guarantee as a *named, always-visible* module directly under the CTA block; Authenticity Guarantee blue tick repeated at every funnel step (SRP → VI → checkout → purchase history).

**2025→26 deltas (S2/S3/S5/S6/S12/S20/S23):** multi-image SRP browse; visually-similar affordances everywhere; Explore bare-media feed; See-on-Model PDP imagery; AI item-detail highlights + planned AI description summaries; conversational + agentic AI search; Evo tokens/AA-AAA palette + motion tenets; continued VI-page ad-order churn (heavily criticized, S26).

---

## 3. Findings

Each: **WHAT** eBay does · **WHY** it works · **WHERE** ThryftVerse diverges (verified in repo) · **SEVERITY** · **ACCEPTANCE** criterion.

---

### F1 — In-place multi-photo browse on result tiles — P1

**WHAT:** On SRP cards eBay lets buyers page up to 4 listing photos without opening the PDP — dot indicators under the thumbnail plus left/right arrows on hover (S2). Sellers/community received it strongly positively; it meaningfully pre-qualifies condition before click-through for used goods.
**WHY:** For secondhand inventory the *condition evidence lives in photos 2–4* (soles, tags, flaws). Removing the PDP round-trip cuts the evaluate-and-return loop that Baymard flags as the core cost of thin list items (S16). Dots = presence cue ("more evidence exists"); arrows = direct manipulation. It raises qualified PDP entries rather than raw CTR — the same intent as eBay's larger-image SRP bet (S1/S25).
**WHERE:** `web/src/components/cards/ProductTile.tsx:104–165` — desktop hover crossfades to **a single** second image; no dots, no arrows, no paging beyond image #2. Mobile/touch gets nothing (single `media-zoom`). `TileQuickActions.tsx` has no image-pager affordance.
**SEVERITY:** P1 — directly hits used-goods confidence at the exact surface where ThryftVerse asks users to judge 1-of-1 condition.
**ACCEPTANCE:** On hover-capable pointers, tiles with ≥2 usable images show a ≤4-step pager (dots positioned bottom-center over a scrim-safe zone, arrows at edges, 44px targets, `aria-roledescription="carousel"` + per-image labels); video entries are skipped honestly or playable; keyboard focus reaches the pager without hijacking the stretched link; touch surfaces keep single-image behavior; zero layout shift (all frames share the reserved aspect box).

---

### F2 — Offer-ability is invisible in discovery; no "Accepts offers" facet — P1

**WHAT:** eBay cards append an `or Best Offer` attribute row when a listing accepts offers (S10), and the SRP ships a dedicated **Buying format** facet — `LH_BO=1` filters to Best-Offer-enabled items (S10/S11). The PDP repeats `or Best Offer` under the price (S4).
**WHY:** Offer-ability is a *price-elasticity signal*, not a feature — it reframes the sticker price as a ceiling and pulls price-sensitive buyers into a conversation instead of a bounce. Facet-ing it serves the bargain-hunter segment that drives resale GMV; cards that promise negotiability pre-commit buyers to the offer flow (Baymard: list items must expose the attributes users select on, S16).
**WHERE:** No offer flag exists anywhere in the discovery contract or UI: `DiscoveryListingSummary` (`web/src/lib/contracts/domain.ts:147–181`) has no `acceptsOffers`/`openToOffers`; `ListingFilters` (`web/src/components/filters/filterTypes.ts:88–118`) has no offers facet; `TileMetadata.tsx` renders no negotiation line; `RefinementRail` groups are Category/Brand/Size/Colour/Condition/Show/Price only. The PDP does have `OfferSheet` + Make-an-offer CTA (`PdpActions`, `BuyPanel.tsx:114–133`) and even `OfferToLikers` — the capability exists end-to-end but is undiscoverable upstream.
**SEVERITY:** P1 — ThryftVerse *has* the offer machine; eBay's lesson is that its discovery surface advertises it.
**ACCEPTANCE:** Contract gains an honest `offersAccepted`/`openToOffers` field on the discovery summary; tiles render a quiet `or Best Offer`-equivalent meta under the price only when true; RefinementRail + FilterSheet gain a "Show → Open to offers" checkbox with a real count; PDP CTA order unchanged.

---

### F3 — Delivered-price sort ("Price + postage: lowest first") — P1

**WHAT:** eBay's sort grammar includes **Price + Shipping: lowest first** — the sort key is the *landed* cost, not the sticker (S10; long-standing eBay sort vocabulary).
**WHY:** In resale, a £20 item + £6 postage beats a £23 item + free postage — sticker-price sort actively *misranks* the cheapest total. It also inoculates against the classic fee-shifting scam (low price + inflated postage), which erodes marketplace trust. eBay additionally decomposes total price in card attribute rows (`+$27.11 delivery`) so the sort is legible.
**WHERE:** `sortListings` `price-asc`/`price-desc` compare `a.price` only (`filterTypes.ts:281–286`); `SORT_LABELS` say "Price: Low to High" (`SortDropdown.tsx:26–34`). The data needed is already on the summary: `shippingPayer` + `shippingPrice` (`domain.ts:175–176`) — the tile even computes `isFreePostage` from it (`TileMetadata.tsx:45–49`).
**SEVERITY:** P1 — a ranking-honesty defect eBay solved long ago; cheap fix on existing fields.
**ACCEPTANCE:** `price-asc`/`price-desc` (and their labels, e.g. "Price incl. delivery: Low to High") sort by `price + (buyer-paid postage ?? 0)`; listings with unknown postage sort truthfully (documented tiebreak, never silently treated as £0); tile delivery line unchanged.

---

### F4 — "Shop visually similar" affordance on the tile media — P1

**WHAT:** eBay overlays a magnifier icon (bottom-left) on eligible card images that opens visually-similar results (S2); on **Explore every tile carries it** (S12); in-app it's press-and-hold → "shop similar" (S13).
**WHY:** Visual similarity is the resale-native search — buyers shop *the silhouette* before the SKU. Putting it on the media (not in a menu) converts dead-ends (wrong size, already-sold, too pricey) into pivots instead of exits — the strongest anti-abandon move available on a 1-of-1 catalog, where the exact item *always* eventually sells out.
**WHERE:** The backend exists — `/search/visual?image=` route (`FeedItemMenu.tsx:141–145`, `visualsearch/VisualSearchClient.tsx:88`) — but the only entry point is the feed overflow menu (`FeedItemMenu.tsx`), invisible on `/browse`, `/search` and PDP-adjacent tiles. `TileQuickActions` bottom cluster = share/bookmark only (`TileQuickActions.tsx:116–152`).
**SEVERITY:** P1 — capability built, entry point buried one menu deep where eBay puts it on the canvas.
**ACCEPTANCE:** A bottom-left magnifier affordance (same scrim/44px grammar as the heart, hover-reveal on desktop + always-on-touch optional per existing quick-action rules) routes to visual search on every non-sold ProductTile in search/browse/discovery; sold tiles get it too (visual search is *the* dead-end recovery for sold items); suppression on sponsored rows optional, matching eBay.

---

### F5 — Auction market-state does not reach the discovery/search grid — P1

**WHAT:** eBay mixes auction and fixed-price inventory in one result set; auction cards carry `N bids` and `Time left` attribute rows inline (S10/S11) — urgency and live-demand travel with the card.
**WHY:** Auctions are eBay's highest-engagement mechanic; sequestering them hides the countdown that's meant to *create* the visit. `N bids` is also a social-proof/demand row — a 14-bid card reads hotter than a 0-bid twin at the same current price (scarcity + competition heuristics; S22 documents the watchlist-outbid loop as the retention driver).
**WHERE:** `Listing.auctionEndsAt` exists upstream (`domain.ts:94`) but `mapListingToDiscoverySummary` **drops it** (`domain.ts:183–223`) — `DiscoveryListingSummary` has no `auctionEndsAt`/`bidCount`/`currentBid`. Search surfaces auctions only via a separate `SearchAuctionRail` carousel; the auctions hub is a siloed destination. `AuctionCard` has perfect grammar (`auctionChipLabel`, bid counts, reserve honesty — `auctions/AuctionCard.tsx:58–75, 195–231`) but never renders inside the general result grid.
**SEVERITY:** P1 — auction inventory can't be discovered in the flow where eBay converts most of its auction traffic.
**ACCEPTANCE:** Discovery summary carries optional auction fields (`auctionEndsAt`, `bidCount`, `currentBid`); ProductTile (or an `AuctionTile` variant sharing the metadata stack) renders eBay's attribute-row grammar — `£X · N bids · Ends in h:mm` with the existing urgency-tone rules — inside /search, /browse and feed grids, deep-linking to `/auctions/:id`; fixtures + live mapping both honest (no field → no auction row).

---

### F6 — Card-level demand rows ("N watchers", scarcity flags) — P2

**WHAT:** eBay cards surface demand as attribute rows — `12 watchers`, `Almost gone`, `Only 1 left`, `Selling fast`, `X sold` (S10/S11) — and watchers survive as a public demand number on many cards despite eBay restricting the API signal.
**WHY:** Social-proof + loss-aversion at the *evaluation* stage: demand rows differentiate identical-looking tiles and give the "buy it before it's gone" push without fake countdowns. For 1-of-1 inventory the relevant scarcity is *competition for the same item* — watchers quantify exactly that.
**WHERE:** Tile footer shows likes (`TileMetadata.tsx:146–151`) — a weaker, social-grammar signal. PDP has the watcher-analog via `collectionSaveCount`/views/offers in `signalLine` (`useBuyPanelWorkflow.ts:135–168`) and auction detail renders `watcherCount` (`BidPanel.tsx:466–468`) — but nothing competitive reaches the **card** for fixed-price listings (no `watcherCount`/`bagCount`/`offerCount` on `DiscoveryListingSummary`).
**SEVERITY:** P2 — likes already provide soft proof; the gap is the stronger intent signals eBay surfaces.
**ACCEPTANCE:** Where the wire honestly exposes them, tiles append at most ONE demand row (priority: `N offers on the table` > `N watching`/`saved` > likes), threshold-gated (render ≥2, never "0"), same meta grammar as the existing footer; no fabricated counts.

---

### F7 — "Free delivery" facet — P2

**WHAT:** eBay ships a `Free shipping` boolean facet (`LH_FS=1`, S10/S11) — one checkbox that rewrites the result set.
**WHY:** Postage is the #1 resale objection; "free" is both a real filter and a mental-accounting simplifier (single price = one number to compare). Baymard's available-filter guidance: cost-dimension facets are among the highest-use refinements (S16/S17).
**WHERE:** `ListingFilters` has no postage dimension (`filterTypes.ts:88–118`); `RefinementRail` groups stop at Condition/Show/Price. Data exists: `shippingPayer`/`shippingPrice` on every summary + `SELLER_COVERED_POSTAGE_LABEL` already rendered on tiles (`TileMetadata.tsx:116–118`).
**SEVERITY:** P2.
**ACCEPTANCE:** "Show" (or a new "Delivery") group gains `Free delivery` checkbox filtering `shippingPayer === 'seller'` (and declared-£0 fixtures), with a real `facetCounts`-style count and applied-chip serialization through the existing URL codec (`?freeship=1` round-trips in saved searches).

---

### F8 — Seller credibility grammar on cards in trust-sensitive contexts — P2

**WHAT:** eBay's card seller row — `username 99.6% positive (34.3K)` — appears in Sold/completed and list layouts (S10/S11), and Top-Rated-Seller badges ride eligible cards. The PDP seller block leads with the same `% positive + score` grammar + a private-seller rights disclosure (S4).
**WHY:** In resale the seller *is* the product risk; `% positive` + volume is the calibrated-trust shorthand buyers have been trained on for 25 years. eBay surfaces it precisely where trust changes the decision (comps, high-value, spec lists).
**WHERE:** `showSeller` exists but only on discovery walls — `@handle` + avatar + verified tick, no rating/volume (`ProductTile.tsx:113–120`, `TileMetadata.tsx:127–144`); `/browse` + `/search` don't pass it. PDP seller card uses stars + review count + "N sold" + response time (`PdpSellerCard.tsx:58–93`) — comparable but different grammar; no `% positive` and no tier badge.
**SEVERITY:** P2 — deliberate bare-media choice, but two targeted upgrades are cheap.
**ACCEPTANCE:** (a) `showSeller` attribution line becomes available to /search + /browse (at minimum on `includeSold` result sets and high-price-band rows); (b) PDP/attribution seller line adopts a `% positive · N sold` style clause where `sellerTrust` exposes it — keeping the verified tick.

---

### F9 — Sold-mode provenance rows — P2

**WHAT:** In Sold/Completed mode eBay cards stamp `Sold` + **sold date** + `Best offer accepted` when applicable, plus the seller row (S11). These cards are the comp-pricing surface.
**WHY:** Comps only work if each row is a *receipt*: price alone can't distinguish BIN-sold from offer-accepted from auction-realized. Date recency is what makes a comp actionable (Baymard: comparable rows must carry consistent attributes, S16).
**WHERE:** `includeSold` exists end-to-end (`filterTypes.ts:100–101`, `RefinementRail` Show group) but sold tiles render only `SoldOverlay` + the list price (`ProductTile.tsx:170–172`); no sold-date or sale-mechanism provenance. `PdpMarket`/comps exist on PDP — the card layer just doesn't carry the evidence.
**SEVERITY:** P2.
**ACCEPTANCE:** When `includeSold` is on and the row honestly carries `soldAt`/`saleType`, sold tiles show a single provenance meta line (e.g. `Sold 12 Sep` or `Sold via offer`); absent data renders nothing; overlay scrim unchanged.

---

### F10 — Desktop inline magnifier on the PDP gallery — P2

**WHAT:** eBay's VI gallery supports hover-to-zoom: a magnifier cursor pans a zoomed view in place on desktop (observed behavior; the lightbox also zooms).
**WHY:** Condition verification on used goods is a *zoom task* — buyers inspect stitching, serials, flaws. Inline zoom keeps the buy column in peripheral view during inspection (no mode switch, no re-orientation cost on lightbox exit).
**WHERE:** `PdpGallery.tsx:235` shows `cursor-zoom-in` that opens `PdpLightbox` — which *does* have real 2.5× pointer-anchored zoom + pan (`PdpLightbox.tsx:10–15,160–165`). Missing: in-place magnification on the hero before committing to the lightbox mode.
**SEVERITY:** P2 — the zoom machinery exists; it's a placement gap, one mode too late.
**ACCEPTANCE:** On hover-capable pointers ≥lg, holding/hovering the hero image presents a ≥2× anchored zoom (pointer-anchored, same transform math as the lightbox) without leaving the page; keyboard path still opens lightbox; reduced-motion respected; mobile untouched.

---

### F11 — "Sell one like this" CTA on the PDP — P2

**WHAT:** eBay VI pages carry a persistent `Have one to sell? Sell now` / `Sell yours` action tied to the item's catalog entry (S4-era VI; seller onboarding off the buyer page).
**WHY:** The highest-intent moment to recruit a seller is while they're looking at what their item fetches — supply creation at the demand surface. It also reinforces the resale loop story ("your closet is inventory").
**WHERE:** Nothing on the buyer PDP links to sell-with-prefill: `BuyPanel`/`PdpActions` show buy/offer/bag/message/browse-similar (`PdpActions.tsx:57–113`, `useSimilarBrowseHref`) but no sell-side exit; `SellSuccess` educates post-listing only (`sell/SellSuccess.tsx:37`).
**SEVERITY:** P2.
**ACCEPTANCE:** A quiet text-level `Selling one like this? List yours` link under the quiet action row (not competing with primary CTAs), routed to `/sell?from=<listingId>` with brand/category/condition prefill where the create flow accepts it; owner view replaces it with the existing manage affordance.

---

### F12 — Named-guarantee lockup directly under the CTA stack — P2

**WHAT:** eBay's `Shop with confidence` module is a *named* guarantee — "eBay Money Back Guarantee — Get the item you ordered or your money back" — rendered as plain visible copy immediately below the buy CTAs + payments row (S4), i.e., the last thing read before committing.
**WHY:** Named guarantees outperform generic safety copy: the promise is *operational* ("the item or your money back") and placed at the decision point. Baymard + eBay's own VI research rank trust evidence beside the CTA above safety copy elsewhere (already cited in `PdpSignalRow.tsx:4–9`).
**WHERE:** ThryftVerse covers the substance — `PdpSignalRow` benefit ticks under CTAs and a `Buyer Protection covers every order` accordion with escrow copy (`PdpShippingInfo.tsx:181–216`). Two deltas: (a) the one-line operational promise sits *inside* a collapsed accordion, so the default view is a category claim, not the money-back sentence; (b) the guarantee isn't visually *named/branded* as a distinct lockup like eBay's.
**SEVERITY:** P2 — substance is parity; this is a visibility/placement tightening.
**ACCEPTANCE:** One always-visible line renders the operational promise (`Covered by Buyer Protection — the item you ordered or your money back` style, server-declared only) under the CTA stack / atop PdpShippingInfo, with the accordion retaining detail; sold/owner views unchanged.

---

### F13 — Delivery expectation row on cards — P2

**WHAT:** eBay cards carry delivery rows — `+$X delivery` / `Free shipping` — and, on eligible surfaces, arrival estimates ("Delivery in 3 days" / get-it-by dates) (S10/S11). On PDP the full pattern is `Postage · Located in · Delivery: Estimated between <range>` (S4).
**WHY:** Delivery uncertainty is a top resale objection; cards that answer "when do I get it" pre-resolve the objection before PDP. The `Located in` line does double duty as a shipping-time proxy and a locality signal.
**WHERE:** Tiles show only the free-postage label (`TileMetadata.tsx:116–118`) — no paid-postage figure, no ETA, no origin. PDP covers ETA + dispatch SLA + location properly (`PdpShippingInfo.tsx:94–138`).
**SEVERITY:** P2.
**ACCEPTANCE:** Where `estimatedDelivery*` honestly lands on the summary, tiles append a quiet `Arrives <day>`/`+ £X delivery` meta (one row max, never fabricated); paid-postage rows may show the declared postage figure when the wire carries it.

---

### F14 — Condition as a disclosure block with definition, not just a value — P2

**WHAT:** eBay treats Condition as a labeled *row with affordance* — `Condition: Pre-Owned` plus an expandable definition/seller-notes disclosure right under the price in the buy lockup (S4: `Condition: Used` row sits between price and CTAs).
**WHY:** On resale, "Good" vs "Very good" is an *undecided term* for buyers; a definition on-tap prevents both over-trust (INAD claims) and under-trust (abandonment). Putting it in the lockup — not in a below-fold specifics table — means it's read before the CTA.
**WHERE:** Condition exists as a grid cell `Condition | value` in the facts row (`PdpPriceBlock.tsx:35–39,116–125`) and inside `PdpAbout`'s specifics ledger — but neither carries a definition/explainer affordance or seller condition-notes callout at lockup level.
**SEVERITY:** P2.
**ACCEPTANCE:** The condition fact cell (or a lockup row) gains an info affordance opening the canonical condition definition for that tier (existing vocabulary already standardized, `filterTypes.ts:80–86`); if the listing carries seller condition notes, a one-line `Seller notes` excerpt shows with the expand; no new vocabulary invented.

---

### F15 — Explore-style media-only discovery mode — P2 (optional bet)

**WHAT:** eBay Explore renders *title-less* tiles — price + occasional brand only — with the visual-similar icon on every tile and a personalization interest picker (S12); app home adds press-hold→shop-similar (S13).
**WHY:** It validates ThryftVerse's bare-media grammar at its extreme: for style-driven resale, *the image is the query*; metadata chrome adds nothing to vibe-shopping and slows the scan. eBay ships it as a *separate mode*, not a replacement — intent-segmented IA.
**WHERE:** ThryftVerse tiles are already sparse (brand/title/size·condition/price) but always carry full metadata; no stripped "vibes" surface exists; personalization exists via feed ranking but not as an opt-in interest picker for an explore wall.
**SEVERITY:** P2 — a product-surface option, not a correctness gap.
**ACCEPTANCE:** If adopted: an Explore-like surface/mode renders media + price + visual-search affordance only (seller/title suppressed), powered by the existing discovery units + an interest opt-in; measurable as a distinct surface, not a grid toggle that breaks the metadata contract elsewhere.

---

## 4. Anti-patterns — what NOT to transfer (evidence-backed)

These are eBay behaviors the data shows *harming* trust/conversion — useful as design guardrails:

1. **Ad-stuffing the PDP.** The current VI page interleaves 2+ rows of promoted ads *above* item specifics and description, then an unbounded ad wall below — against eBay's own 2023 promise to put specifics first; sustained seller + buyer backlash (S3/S26). ThryftVerse's `promoted`/`disclosure` contract (`domain.ts:80–82,164–166`) exists — keep sponsored units *labeled and sparse*, never between the buy lockup and the specifics ledger.
2. **Demoting critical IA for ads.** Moving category breadcrumbs to the page bottom, past 300+ ad rows (S26). Breadcrumbs stay top-left (`PdpBreadcrumb` already correct).
3. **Forced, opaque AI flows.** Magical-listing's no-opt-out AI draft and planned AI-*summarized descriptions presented in the seller's place* generated real backlash and INAD (item-not-as-described) risk reports (S15/S20). ThryftVerse's rule to steal: AI assists (convsearch, visual search, listing drafts) but stays *labeled, optional, and never replaces seller-authored truth* — the existing honest-gating conventions (`never fabricated`) already align.
4. **Withholding alerts behind one platform.** eBay's outbid/ending-soon pushes are app-only; desktop users rely on late email — a whole third-party industry exists to patch it (S22). ThryftVerse already emits `auction_outbid`/`auction_ending_soon` notification types — keep them real-time on web (WebSocket/push parity), not email-batch.
5. **Facet dishonesty.** r/Ebay's Apr-2026 complaint: facet limiters appearing to stop filtering (S14). ThryftVerse's facetCounts ("real count or nothing") is the right invariant — regression-guard it.

---

## 5. Already at parity — do NOT rebuild (verified in repo)

- Applied-filter chips + eBay's own "Clear all only ≥2 filters" rule — `search/ActiveFilterChips.tsx:119–135`, `useResultsChips`.
- Left-rail collapsible facets w/ real counts + "Show more" + department-tree slot — `search/RefinementRail.tsx`.
- Interactive **price histogram** filter (eBay S1's flagship filter feature) — `filters/PriceRangeField.tsx` + `usePriceHistogram`.
- Save-search incl. `saved_search_match` notifications + per-search new-count — `search/useSaveSearch.ts`, `app/saved/page.tsx`, `lib/store/savedSearches.ts`.
- Auction countdown escalation (d/h → h:mm:ss → m:ss, absolute end, aria-live minute ticks) — `auctions/AuctionCountdown.tsx`; bid line `£X · N bids · viewer position`, reserve met/not-met honesty, buy-now line — `auctions/AuctionCard.tsx`.
- Outbid/leading/won states (card + attention strip + notifications), watch toggle (eye grammar), bid history, proxy/max bidding, 2-step confirm — `auctions/*`, `lib/contracts/auction.ts`.
- PDP: sticky buy panel, seller card w/ trust stats, demand signalLine ("One only · N likes · N offers"), free-postage/returns ticks, delivery ETA, dispatch SLA, returns, authenticity line, buyer-protection accordion, item-specifics ledger + progressive disclosure (`PdpAbout`), market comps, recently-viewed, mobile buy dock.
- Lightbox with 2.5× anchored zoom + pan — `pdp/PdpLightbox.tsx`.
- Sponsored disclosure on tiles (`item.disclosure`, `TileMetadata.tsx:63–65`) + skeletons everywhere + search-recovery empty states + result-count heading.
- Hover crossfade to 2nd image + 3% media-zoom — `ProductTile.tsx` (partial version of F1).
- "Find visually similar" exists in feed menu + `/search/visual` backend (entry-point gap only — F4).

---

## 6. Prioritized transfer list (max 15 — build order)

| # | Item | Sev | Surface / files |
|---|------|-----|------------------|
| 1 | In-place multi-photo pager on tiles (dots + arrows, ≤4, carousel a11y) — F1 | P1 | `cards/ProductTile.tsx`, `TileQuickActions.tsx` |
| 2 | `openToOffers` on discovery summary + tile "or Best Offer" line + "Open to offers" facet — F2 | P1 | `lib/contracts/domain.ts`, `TileMetadata.tsx`, `filterTypes.ts`, `RefinementRail.tsx`, `FilterSheet.tsx` |
| 3 | Delivered-price sort (price + buyer postage) with honest tiebreak — F3 | P1 | `filterTypes.ts` (`sortListings`), `SortDropdown.tsx` labels |
| 4 | On-tile "visually similar" affordance → `/search/visual` (incl. sold tiles as dead-end recovery) — F4 | P1 | `cards/TileQuickActions.tsx`, reuse `FeedItemMenu` route |
| 5 | Auction attribute row on result tiles (`£X · N bids · Ends in h:mm`, urgency tones) — F5 | P1 | `domain.ts` mapper (+`auctionEndsAt`,`bidCount`,`currentBid`), `ProductTile`/`AuctionCard` shared grammar |
| 6 | Always-visible named-guarantee line under CTA stack ("item or your money back") — F12 | P2 | `pdp/PdpSignalRow.tsx` / `PdpShippingInfo.tsx` |
| 7 | One demand row on cards (`offers > watching > likes`, ≥2 threshold) — F6 | P2 | `domain.ts`, `TileMetadata.tsx` |
| 8 | "Free delivery" facet w/ real count + URL codec + saved-search replay — F7 | P2 | `filterTypes.ts`, `facetCounts.ts`, `RefinementRail.tsx` |
| 9 | Seller row on cards in trust contexts (sold mode, high price band) + `% positive · N sold` grammar — F8 | P2 | `ProductTile.tsx` showSeller, `PdpSellerCard.tsx` |
| 10 | Sold-mode provenance line (`Sold 12 Sep` / `Sold via offer`) — F9 | P2 | `domain.ts`, `TileMetadata.tsx`, `SoldOverlay` |
| 11 | Desktop inline magnifier on PDP hero (reuse lightbox transform math) — F10 | P2 | `pdp/PdpGallery.tsx` |
| 12 | Condition disclosure w/ canonical definition + seller-notes excerpt in lockup — F14 | P2 | `pdp/PdpPriceBlock.tsx`, `PdpAbout.tsx` |
| 13 | "Sell one like this" quiet CTA → `/sell?from=<id>` prefill — F11 | P2 | `pdp/BuyPanel.tsx`, sell flow |
| 14 | Delivery row on cards (`Arrives <day>` / `+£X delivery`, honest data only) — F13 | P2 | `domain.ts`, `TileMetadata.tsx` |
| 15 | Explore-mode surface bet (media+price tiles + visual-search icon + interest picker) — F15 | P2 | new surface reusing `discovery` units + `visualsearch` |

**Non-goals (explicitly skipped):** ad/ads modules on PDP, breadcrumb demotion, AI-summarized descriptions, AI-imagery "See on Model" (ThryftVerse's real `SeenInLooksRail`/outfits imagery is the honest version — parity already), watchers API exposure beyond what wire honestly sends, list-view density toggle (media-first masonry is the correct call for fashion resale per S25's own category-split evidence; revisit only if spec-heavy categories land).
