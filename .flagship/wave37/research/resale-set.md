# Wave 37 · R5 — Second-tier resale set: Vinted / Grailed / StockX / Vestiaire Collective / Etsy

**Date:** 2026-10-07 · **Method:** live web research (official help centers, newsrooms, engineering blogs, earnings calls, Baymard/NN-group, live DOM/schema docs, community reports secondary) + `web/src` grep verification this session. Scope: transferable UI/UX where these five **beat** eBay/Depop/Pinterest — tier-1 tracks (R1–R3) own the baseline overlap.

**Evidence grading**
- **[LIVE]** — verified against a live source this session (help center, newsroom, live listing markup, engineering post).
- **[PRESS]** — dated journalism / analyst coverage (Reuters, Retail Dive, Fashion Dive, Sifted, TechCrunch).
- **[COMM]** — community-observed behaviour (forums, reseller blogs). Directionally reliable; re-verify pixels before shipping.
- **[MEMO]** — model knowledge consistent with verified items; flagged for re-verification.

**ThryftVerse baseline (grep-verified this session):** `components/pdp` already ships OfferSheet (−40% floor, −10%/−20% presets, non-binding disclosure, `expiresAt` offer validity), OfferToLikers, PdpMarket (sold-comps ledger + "as-of honesty" stamped freshness), PdpSellerCard (verified icon + rating + review count), PdpSkeleton. `components/bundle` has Builder/Tray/Upsell. `components/search` has FacetOptionRow **with counts** + SearchRecovery zero-result surface + saved searches. `components/wallet` has CoOwnPortfolio + SellerEarningsStrip. `components/charts` has DepthChart/CandleChart. Verification flow + closet + moodboards exist. **No gift surface, no measurement schema, no behavioral seller badges, no offer-driven demand signal found.**

---

## 1. Sources table

| # | Source | Publisher | Doc date | Accessed | Type | Used for |
|---|--------|-----------|----------|----------|------|----------|
| S1 | vinted.com/help/1147 — Item Verification | Vinted Help | n/a (live) | 2026-10-07 | Official help | Vinted diamond badge, hub flow, hangtag+report, disclaimer |
| S2 | vinted.co.uk/help/1153 — Selling with Item Verification | Vinted Help | live | 2026-10-07 | Official help | Seller-side verification flow, 5-day ship window, banner on listing |
| S3 | vinted.com/help/260, /257 — Bundles | Vinted Help | live | 2026-10-07 | Official help | Bundle creation UX, favorites-first, review→buy/ask/offer, 100-item cap, auto parcel |
| S4 | vinted.co.uk/help/422 — Bundle discounts | Vinted Help | live | 2026-10-07 | Official help | Seller-set tiered discounts by item count |
| S5 | vinted.com/help/258 — Make an offer | Vinted Help | live | 2026-10-07 | Official help | −40% cap, non-binding, private in-chat offers, 25/day |
| S6 | vinted.com/help/35 — Finding items | Vinted Help | live | 2026-10-07 | Official help | Feed personalization, saved-and-suggested filters, follow-notify |
| S7 | vinted.engineering/2023/03/21 — Faceted search (Elasticsearch→Vespa) | Vinted Engineering | 2023-03-21 | 2026-10-07 | Engineering blog | Facet counts prevent zero-result clicks, multi-select count math, "500+" cap, P99<150ms |
| S8 | vinted.com/help/452 — Showcase (ex Wardrobe Spotlight) | Vinted Help | live | 2026-10-07 | Official help | Account-level boost, ≤15 viewer-personalized listings, 7-day, stats, follow CTA |
| S9 | vinted.com/safety + /help/406 — verify account | Vinted Help | live | 2026-10-07 | Official help | Member verification disclosure on profile (Google/FB/email/phone) |
| S10 | vinted.com/pricelist + /help/342 — Vinted fee / Buyer Protection | Vinted Help | live | 2026-10-07 | Official help | Fee shown in browse price breakdown, order summary, bundle-aware calc |
| S11 | company.vinted.com newsroom — FY2024 results, "New Eras Again" | Vinted company | Apr + Sep 2025 | 2026-10-07 | Official newsroom | Electronics category, Vinted Go/Pay/Ventures, House of Vinted, 74% multi-category stat |
| S12 | reuters.com 2025-04-29 — Vinted results | Reuters | 2025-04-29 | 2026-10-07 | Press | 22 markets, electronics 2024, category expansion |
| S13 | vint-aide.com thread — "in demand" label | Community forum | 2025 (observed) | 2026-10-07 | Community | "In demand" badge = listing has an active offer; hidden from owner |
| S14 | oh-my-design.kr/design-systems/vinted — Bloom tokens | Design-system audit | ~2025 | 2026-10-07 | Community teardown | 416 CSS vars, state-overlay grammar (hover .04/pressed .08), semantic intent naming |
| S15 | LinkedIn — Bloom turns 10 (Jaloveckas) | Vinted DS lead | 2026-09-29 | 2026-10-07 | Practitioner post | Bloom design system 10yr, 12+ maintainers |
| S16 | ixd.prattsi.org — Vinted design critique | Pratt IXD | 2026-09 | 2026-10-07 | UX critique | PDP dots/swipe constraint, "…more" can't collapse (anti-pattern) |
| S17 | support.grailed.com — What are Grails/Hype/Sartorial/Core | Grailed Help | updated 2025-02-02 | 2026-10-07 | Official help | Four-tier market segmentation taxonomy |
| S18 | help.grailed.com — offers + binding-offer cancel policy | Grailed Help | live | 2026-10-07 | Official help | Binding offers, can't cancel after accept, auto-charge |
| S19 | grailed.com/drycleanonly/how-to-sell-streetwear | Grailed editorial | live | 2026-10-07 | Official editorial | Offers ≥60% incl. shipping, 24h expiry, bump 7-day cadence, price-drop 10% + notify |
| S20 | grailed.com/listings/* (live PDPs) + dataflirt schema | Live site + scraper doc | live | 2026-10-07 | Live DOM/schema | Grailed Verified card copy, measurement-request CTA, seller stat row, Sell One Like This, badge fields |
| S21 | support.grailed.com — How Grailed Verification works | Grailed Help | live | 2026-10-07 | Official help | Pre-feed digital verification; human for high-risk, machine else; honest absent-badge copy |
| S22 | fluf.io — Sell on Grailed in 2026 | Reseller guide | 2026 | 2026-10-07 | Community | 2026 tiered fees (9%/6%), no-fee-on-shipping w/ label, edit-voids-offers, offer-to-likers −10% |
| S23 | grailed.com/drycleanonly + /designers/index + /browse/* | Live site | live | 2026-10-07 | Live site | Designer index, SEO browse pages w/ editorial banners, segment taxonomy |
| S24 | stockx.com/news — Flex pricing (May 2025), Flex expansion (Jan 2025), StockX Balance (Mar 2026), Seller Profile View | StockX Newsroom | 2025-01/05, 2026-03 | 2026-10-07 | Official newsroom | Flex stored-inventory fast lane, wallet+5% back, Pro seller-level panel |
| S25 | stockx.com/help — Sell Now vs Ask | StockX Help | live | 2026-10-07 | Official help | Ask durations 1/3/7/14/30/60d, expiry email+extend, Current-tab color grammar |
| S26 | browse.sh — StockX PDP DOM anatomy | Live-site reverse doc | live | 2026-10-07 | Live DOM schema | Market widget fields: lowestAsk/highestBid/lastSale, sales72h/12mo, volatility, premium vs retail, all-sales table |
| S27 | stockx.com/news — verification process ("Bringing More to You") | StockX Newsroom | live | 2026-10-07 | Official | Sequential auth process, per-brand guides, rejection stats (24% defects/16% used/14% fake) |
| S28 | retaildive.com + thefashionlaw.com — "StockX Verified" rename | Retail Dive / TFL | Nov 2022 | 2026-10-07 | Press | "Verified" language + "not endorsed by brands" disclaimer (legal-driven honesty) |
| S29 | stockx.com/lp/dropx + daniel-arsham | StockX | live | 2026-10-07 | Official LP | DropX exclusives, In Residence program — release-drop surfaces |
| S30 | screensdesign.com + nextsprints.com — StockX teardowns | UX teardowns | ~2024-25 | 2026-10-07 | Teardown | Size selector shows per-size lowest ask, contextual Sell/Ask CTA, portfolio, stock ticker; overload critique |
| S31 | faq.vestiairecollective.com — quality control, services, authenticate | Vestiaire Help | live | 2026-10-07 | Official help | 2-tier verification (digital AI + physical), checkpoint report 🟢/🔴/N/A, QC 3-status + 72h buyer window |
| S32 | faq.vestiairecollective.com — Expert Seller Badges | Vestiaire Help | live | 2026-10-07 | Official help | Trusted/Expert/Fashion Activist tiers, volume+speed+conformity criteria, 6-mo rolling |
| S33 | faq.vestiairecollective.com — Make an Offer (buyer+seller+T&C) | Vestiaire Help | live | 2026-10-07 | Official help | ≥70% floor (max −30%), 48h/24h/1h timing, fee-inclusive offer price, negotiation area |
| S34 | faq.vestiairecollective.com — shipping options | Vestiaire Help | live | 2026-10-07 | Official help | Authenticated vs Direct vs Express (pre-verified warehouse stock, 48h ship) |
| S35 | assets.vestiairecollective.com — Impact Report 2025 | Vestiaire | 2025 | 2026-10-07 | Official report | 60+ fast-fashion brands banned, carbon-avoidance credits |
| S36 | fashiondive.com — Resale Buying Guide / VVR | Fashion Dive | 2025-04-16 | 2026-10-07 | Press | Vestiaire Value Ranking: brand resale-value score from sales+likes+searches+offers |
| S37 | etsy.com/news — Gift Mode launch; techcrunch.com | Etsy + TechCrunch | 2024-01-24 | 2026-10-07 | Official + Press | Quiz→200+ personas→curated guides; gift teaser (note+tracking+sneak peek, sender-timed) |
| S38 | help.etsy.com — Star Seller badge | Etsy Help | live | 2026-10-07 | Official help | Monthly eval: 95% msg<24h, 95% on-time+tracking, 4.8★; shop+listing badge |
| S39 | Etsy Q1/Q3-2025 earnings + investor deck (Nov 2025) | Etsy IR | 2025 | 2026-10-07 | Earnings | Shop tab redesign, "algotorial" curation, hourly-refreshed discovery feed, Insider loyalty beta, ChatGPT instant checkout; app-home GMS +20% |
| S40 | etsy.com/featured — Editors' Picks hub | Live site | live | 2026-10-07 | Live site | Named-curator collections ("…people who work here"), guest curators, gift-guide grammar |
| S41 | getvela.ai + shopuploader — Etsy personalization fields | Seller tooling docs | ~2025 | 2026-10-07 | Community | Structured personalization: text (≤1024ch), option lists (≤30), file upload (≤10×100MB) |
| S42 | Live Etsy PDP observations (exa.ai teardown) | Community | ~2025 | 2026-10-07 | Community | "In N carts", "N bought in 24h", Bestseller / Etsy's Pick / Popular now badges |
| S43 | baymard.com — perceived security of payment form | Baymard Institute | 2025 study | 2026-10-07 | UX research | 19% abandon over CC distrust; visual encapsulation+seals raise perceived security; Norton seal tops |
| S44 | baymard.com — UX statistics / PDP benchmark | Baymard | 2025-26 | 2026-10-07 | UX research | 70.2% cart abandon; 12-element ideal checkout vs 23.48 actual; signpost truncated thumbnails; semantic spec grouping (50% fail) |
| S45 | nngroup.com — Skeleton Screens 101; Empty States guidelines | NN/g | 2021/2024 | 2026-10-07 | UX research | Skeleton = content wireframe not bare frame; <10s rule; empty state = status+learn+pathway |

---

## 2. Findings

### 2.1 Vinted — search grammar, bundles, member trust, closet surfaces

**F1 · Facet counts as zero-result prevention (search).**
WHAT: Vinted's faceted search returns a count per option and *only offers options that exist in the current result set* — "no click will lead to zero results"; multi-select facets still show counts for non-selected options; counts cap at "500+"; P99 <150ms. [LIVE · S7]
WHY: The count *is* the filter affordance — it tells the buyer the price of a click before paying it. This is the single most-copied Vinted search behavior and it beats eBay's static checkboxes.
WHERE-divergent: `components/search/FacetOptionRow.tsx` already renders `option.count` and `facetCounts.ts` exists — but verify options are **filtered/hidden when count=0** and that multi-select keeps sibling counts (Vinted's query-ignores-own-facet trick). If zero-count rows render enabled, that's the bug.
SEVERITY: P2 (foundation likely present; verify semantics).
ACCEPTANCE: clicking any offered facet never yields an empty result set; unselected options in an applied multi-select facet still show live counts; counts ≥500 render "500+".

**F2 · Filters persist and self-suggest (search memory).**
WHAT: "Your search filters will be saved and suggested to you on the next search. Simply press on the suggestion." Filter combos become re-usable objects, not just saved searches. [LIVE · S6]
WHY: Resale queries are habitual (size+brand+condition); replaying the *facet stack* beats replaying the query.
WHERE-divergent: `useSaveSearch.ts` saves searches on demand; Vinted's is automatic ("saved and suggested"). `components/search/SearchLanding.tsx` + `searchHistory.ts` are the attach points.
SEVERITY: P2.
ACCEPTANCE: returning to search within session history offers the last applied facet stack as a one-tap chip; no manual save required.

**F3 · Buyer-built bundles: favorites-first, running-total, tri-action review.**
WHAT: "Create bundle" on any PDP/profile → bundle builder shows *the buyer's favorites from that seller first*, a bottom bar live-updates the bundle total on add/remove, then Review → three peer actions: **Buy now / Ask seller / Make an offer**. ≤100 items; parcel size auto-derived; seller-defined tiered discounts ("Select discount" per item-count). [LIVE · S3,S4]
WHY: Vinted turned multi-item checkout into a negotiation object — the *bundle itself* is offer-able. eBay carts can't be haggled; Depop has no bundle primitive at all.
WHERE-divergent: `components/bundle/{BundleBuilder,BundleTray,BundleUpsellRow,bundleRules}.tsx` exist — verify: (a) buyer-side build-from-PDP entry, (b) favorites-first ordering, (c) bundle-level offer path in `OfferSheet`/`useOffersWorkflow`, (d) tiered seller discount config surface.
SEVERITY: P1 if offer-on-bundle or favorites-first is missing.
ACCEPTANCE: from any PDP a buyer adds to bundle; tray totals live; review exposes buy/ask/offer; discount tier displays per seller config.

**F4 · Non-binding offers with honest race semantics + private seller offers.**
WHAT: Offers cap at −40% with −10%/−20% quick presets (community-confirmed preset UI); 25 buyer offers/day; **offers are explicitly non-binding — the listing stays buyable at full price while you haggle, and UI says so**; sellers can push a private price inside a conversation visible only to that buyer. [LIVE · S5, COMM preset UI]
WHY: The honesty *is* the pattern: "someone can still buy this while you negotiate" creates real urgency without fabricated scarcity.
WHERE-divergent: `OfferSheet.tsx` already has floor (−40%), presets, and a non-binding disclosure — largely converged. Gap: private seller-initiated price inside `components/inbox` conversation surface, and the "still purchasable" line shown at *accept*, not just send.
SEVERITY: P3 (mostly covered).
ACCEPTANCE: accepted-offer state restates that the item remains purchasable until paid; seller can send per-conversation price offer.

**F5 · "In demand" — offer-activity demand signal on tiles/PDP.**
WHAT: Listings that have received an offer carry an **"In demand"** label on search and wardrobe surfaces; the label is hidden from the listing's owner. [COMM · S13 — rollout observed 2025]
WHY: A true, countable scarcity signal — someone already priced this item. Stronger than Etsy's cart counts because it signals *negotiation intent*, and it's honest (either an offer exists or it doesn't).
WHERE-divergent: no demand signal found on `components/cards` or `pdp` tiles (grep: "in demand"/"watching"/"in N carts" → only BagTrustBadges/demand-in-verification). Attach to tile attribution footer + `PdpPriceBlock`/`PdpSignalRow`.
SEVERITY: P1 — cheap, differentiated, on-brand for a marketplace with offers.
ACCEPTANCE: label appears iff an active offer exists (real event, no fabrication); never on own-closet view; suppressed when offer resolved.

**F6 · Item Verification = opt-in service with eligibility badge + physical report.**
WHAT: Eligible designer listings show a **diamond badge** automatically (criteria-based, seller can't remove it); buyer adds verification at checkout; item routes seller→hub→buyer; fail = full refund + return to seller; pass = hangtag + *digital verification report*; explicit "not affiliated with any brands" disclaimer; check is authenticity-only, not condition. [LIVE · S1,S2]
WHY: Verification as a *visible opt-in layer* on normal listings — the badge does trust work on every surface it touches, before purchase.
WHERE-divergent: ThryftVerse has `components/verification` (member identity flow) + verification records, but the *listing-level eligibility badge + checkout opt-in + delivered report* chain is the transfer. Files: `components/pdp/PdpSignalRow.tsx`, `components/checkout/VerificationSection.tsx`, `components/cards` tile footer.
SEVERITY: P1 — ThryftVerse already owns verification records; this is mostly presentation+checkout wiring.
ACCEPTANCE: eligible listings render one eligibility badge; checkout offers verification as priced line item; delivered order exposes the report object; disclaimer copy present.

**F7 · Member verification disclosure (profile trust surface).**
WHAT: Members verify via Google/Facebook/email/phone; *which* credentials are verified is disclosed on the profile to visitors — "boosts sales"; feedback only post-order. [LIVE · S9]
WHY: Granular, inspectable trust vs a binary badge — the visitor sees *what* was verified.
WHERE-divergent: `PdpSellerCard` shows a verified icon (binary). Profile/closet surfaces (`components/profile`, `components/closet`) can add a verified-credentials row.
SEVERITY: P3.
ACCEPTANCE: profile exposes verified-channel chips sourced from real verification records.

**F8 · Showcase: account-level boost with per-viewer personalization.**
WHAT: Paid boost promotes the *seller account*, not a listing — each viewer sees up to 15 items chosen "most likely to buy" for them, a follow CTA, and 7-day analytics. "Followers are 3× more likely to buy." [LIVE · S8]
WHY: Closet-as-unit promotion — monetizes seller identity, not just inventory; per-viewer item selection means the same spotlight renders differently per buyer.
WHERE-divergent: no seller-level promo surface found (`components/poster`? `seller/`). Distinct from listing bump.
SEVERITY: P2.
ACCEPTANCE: promoted-closet module renders viewer-personalized picks with attribution; stats visible to promoter.

**F9 · Vinted PDP anti-patterns to avoid (not copy).**
WHAT: Multiple independent critiques flag: seller identity outranking price, description locked behind a one-way "…more" (can't collapse), dense attribute wall, redundant spec rows. [COMM · S16 + Medium teardowns]
WHY: Vinted's PDP is functional, not flagship — copy its mechanics, not its layout. Baymard: group specs semantically, make descriptions collapsible both ways.
SEVERITY: n/a (guardrail for F6/PDP work).

**F10 · 2025-26 moves (context):** electronics category live (2024→2025), books/home/collectibles push via "New Eras Again" campaign (Sep 2025), Vinted Go lockers (FR/Benelux/ES/PT), Vinted Pay, Vinted Ventures, House of Vinted luxury edit (Mar 2025), seller earnings dashboard. [LIVE · S11, PRESS · S12] — multi-category taxonomy and locker/PUDO delivery options are roadmap signals for ThryftVerse categories + `DeliveryPicker`.

---

### 2.2 Grailed — market data, taxonomy, haggling, editorial

**F11 · Four-tier market segmentation (Grails / Hype / Sartorial / Core).**
WHAT: Catalog is pre-segmented into four taste/price tiers with defined scope (Grails = coveted designer; Hype = new streetwear drops; Sartorial = classic tailoring; Core = mass-market + vintage). Updated Feb 2025. [LIVE · S17]
WHY: Browsing inherits intent — a "Grails" browse page is a merchandising statement, not a filter result. It's taxonomy-as-editorial; eBay/Depop categories are purely taxonomic.
WHERE-divergent: `components/search/taxonomy.ts`, `components/discovery`, `components/explore` — ThryftVerse can define a house tier set (e.g., Verified/Archive/Everyday) as first-class browse rails with distinct landing grammar.
SEVERITY: P1 — differentiates browse from "filtered feed".
ACCEPTANCE: named segments exist in taxonomy; each has a landing surface with distinct presentation; listings carry a segment classification.

**F12 · Designer pages as entities.**
WHAT: `/designers/index` + per-designer pages expose follower_count, listing_count, related_designers, top_items, average_price; designers are effectively required on listings; SEO browse pages carry editorial banners + intro copy. [LIVE · S20,S23]
WHY: Designer-follow = category follow with a face; avg price + related designers turn taxonomy into navigation.
WHERE-divergent: `components/search/taxonomy.ts` + `app/category/[slug]` — add designer/brand entity pages with follow, avg-price stat, related-designers rail.
SEVERITY: P2.
ACCEPTANCE: brand/designer pages render stats + follow + related entities; listing creation requires designer attribution where taxonomy supports it.

**F13 · Binding offers + disciplined negotiation rules.**
WHAT: US buyers' offers are **binding** — seller accept = instant transaction, no cancel; seller has 24h to accept/counter; offers must be ≥60% of ask and *include shipping*; editing a live listing voids all active offers; offer-to-likers requires ≥10% below current price. (EU/UK exempt by jurisdiction.) [LIVE · S18,S19,S22]
WHY: Binding semantics convert offers from talk into transactions — the accept action IS the sale. This is the sharpest negotiation mechanic in the set; eBay Best Offer is closer to Vinted's non-binding model.
WHERE-divergent: `OfferSheet.tsx`/`useOffersWorkflow.ts` — offers are non-binding with expiry already. Add: binding offer type (payment method captured at send), 24h seller countdown surfacing, void-on-edit rule server-side, offer-to-likers floor (−10%) in `OfferToLikersSheet`.
SEVERITY: P0 — highest-leverage mechanic transfer; directly raises offer→sale conversion.
ACCEPTANCE: a binding offer charges on accept; seller sees real-time expiry; editing price/description clears offers with disclosure; liker-offers enforce the −10% floor.

**F14 · Bump cadence + price-drop notification loop.**
WHAT: Listing can bump once per 7 days in first 30 days (enforced with countdown to next bump); after 30 days only a ≥10% price drop re-surfaces it — and the drop **notifies everyone who favorited** the item. "Recent Drops" feed = personalized new+bumped stream. [LIVE · S19, COMM]
WHY: Two mechanical levers with hard rules make seller marketing legible; favoriter-notification turns price drops into a re-engagement channel (Grailed's push, not just Depop's discount).
WHERE-divergent: ThryftVerse has `OfferToLikers` (seller-push discounts) but the *organic* loop — scheduled bump + auto-notify-favoriters-on-drop — is distinct. Files: `components/poster`/`seller` listing tools, `components/notifications`, feed ranking.
SEVERITY: P1.
ACCEPTANCE: price drop above threshold notifies favoriters (real event stream); bump surface shows next-eligible time; feed treats bumps as recency.

**F15 · Measurement schema + "request measurements" CTA.**
WHAT: Listings have dedicated measurement fields; buyers on listings without them see: "Let the seller know you're interested in measurement details. We'll notify you as soon as they're added." [LIVE · S20]
WHY: Converts a missing-data gap into a demand signal back to the seller — the buyer's tap becomes the seller's to-do. Nobody else has this.
WHERE-divergent: no measurement schema found (`grep measurement|inseam` → only SizeGuideSheet/copy). Add `measurements` to listing model; CTA on PDP when absent; seller notification task.
SEVERITY: P1 for fashion resale credibility (condition+fit is the #1 resale anxiety after authenticity).
ACCEPTANCE: structured measurement fields on sell form; absent-data CTA creates a seller task + notifies requester on fill.

**F16 · Grailed Verified: pre-feed digital verification with honest absent-badge copy.**
WHAT: High-risk listings get human review of listing content before feed; the rest get machine moderation; verified listings show a **"Grailed Verified" card: "This item has been verified by our in-house team or a trusted partner. Learn more →"**; absent badge explained: "may not require verification or not yet reviewed." [LIVE · S21,S20]
WHY: The card + the honest "no badge ≠ failed" copy is a model for verification presentation without overclaiming — digital review, not physical authentication, and they say so.
WHERE-divergent: `components/verification` + `PdpSignalRow`/tile footer — ThryftVerse's verification records can adopt the card+Learn-more+honest-absence grammar.
SEVERITY: P2 (merges with F6).
ACCEPTANCE: verified card states verifier + scope; unverified state explains rather than implies.

**F17 · Seller stat row + Sell One Like This.**
WHAT: PDP seller row: "117 Reviews · 305 Transactions · 784 items for sale" with Trusted Seller / Fast Shipper / Quick Responder badges; a **"Sell One Like This"** CTA seeds the sell flow from the PDP's structured data. [LIVE · S20]
WHY: Behavioral badges > reputation score alone; the sell-this CTA closes the buy→sell loop on the exact surface where intent peaks.
WHERE-divergent: `PdpSellerCard` has verified+rating; add transaction/items-for-sale counts, behavioral badges (F21), and a sell-similar deep link prefilling `components/create`.
SEVERITY: P2.
ACCEPTANCE: seller row shows real counts; "Sell one like this" prefills category/brand/measurements shell.

---

### 2.3 StockX — bid/ask mechanics, market data, verification presentation

**F18 · Per-variant order-book market widget (the core transfer).**
WHAT: PDP market widget per selected size: **Lowest Ask / Highest Bid / Last Sale (+date)**, plus sales in last 72h & 12mo, 52-week high/low, average price, **volatility**, **price premium vs retail**, price-history chart, and an "All Sales" ledger table (size/price/date/time/qty). All real, hydrated per-variant. [LIVE · S26, S30]
WHY: This is the benchmark for market-data presentation — a buyer prices an item the way a trader prices a stock. eBay sold-comps are a report; StockX's book is *live positioning*.
WHERE-divergent: `PdpMarket.tsx` already ships a sold-comps ledger with stamped freshness ("Updated 2h ago") — correct philosophy, wrong depth for high-liquidity items. `components/charts/DepthChart.tsx` exists (likely co-own) — reuse for bid/ask depth on co-own and auction-priced surfaces. `app/co-own/[id]` portfolio views are the first fit.
SEVERITY: P0 for co-own (fractional ownership IS a market — bid/ask presentation is native to it); P1 for PDP.
ACCEPTANCE: market panel shows live two-sided book (or honest empty); last sale + spread + premium-vs-retail labelled with as-of times; depth visualization reuses DepthChart.

**F19 · Variant-price selector (size grid = price grid).**
WHAT: The size selector shows the lowest ask *per size* inline — choosing a variant IS choosing a price, comparison without leaving the control. [LIVE · S30]
WHY: Collapses two decisions into one control; kills the select-then-see-price surprise.
WHERE-divergent: `BuyPanel.tsx`/`PdpPriceBlock` variant selection — if variants exist, price-per-variant inline; if one-of-one, n/a (ThryftVerse is mostly single-item resale → apply to co-own share tiers / size variants where present).
SEVERITY: P2 (conditional on variant inventory).
ACCEPTANCE: variant picker renders each option's price; selection updates ask/bid context.

**F20 · Sell-side symmetry + ownership-aware CTA.**
WHAT: PDP CTA flips "Buy or Bid" → "Sell or Ask" when the user owns the item; asks have durations (1/3/7/14/30/60d) with expiry emails + extend; Current-tab color grammar: green=lowest ask, red=undercut, black=inactive. [LIVE · S25,S30]
WHY: The marketplace is one object with two sides — owner's surface inverts, not navigates away. ThryftVerse's own-closet PDP should behave the same.
WHERE-divergent: `PdpBuyDock`/`PdpActions` — owner-view CTA inversion; `components/seller` listing states could adopt the green/red/black book grammar for undercut status.
SEVERITY: P2.
ACCEPTANCE: owner-view PDP primary CTA is sell-side; active offers/asks show position status (leading vs undercut) with color semantics.

**F21 · Flex + Balance: stored-verified inventory and wallet rewards.**
WHAT: **Flex** — sellers pre-store stock at StockX verification centers; Flex asks carry a rocket icon, dispatch express, get fee breaks, and can auto-price to "beat/match standard lowest ask"; expanded to collectibles/cards/electronics (Jan 2025), live on mobile. **StockX Balance** (Mar 9, 2026): all US payouts land in Wallet; spending the balance earns **5% back** in rewards credit; same-day availability. [LIVE · S24]
WHY: Two flywheels: verified-in-hand inventory → faster delivery promise (the badge is a *speed* signal, not just trust); wallet-resident earnings → repeat purchase (the 5% makes the balance a currency).
WHERE-divergent: ThryftVerse verification records → "verified & in-hand / ready to ship" lane on tiles+PDP+checkout (maps to Vestiaire Express, F25). `components/wallet` already has balance+earnings — the divergent piece is the **spend-incentive** (rewards credit on wallet spend) in `WalletBalanceHero`/`checkoutViewModel`.
SEVERITY: P1 (express lane — pairs verification moat with delivery promise); P2 (wallet rewards).
ACCEPTANCE: pre-verified items render a distinct fast-ship badge with real fulfillment backing; wallet-spend reward is disclosed with exact % and exclusions.

**F22 · "StockX Verified" — honest verification branding.**
WHAT: Renamed from "Verified Authentic"/"100% Authentic" to **"StockX Verified"** with the disclaimer *"our own designation and not endorsed by any brands sold on StockX"* — after Nike's lawsuit challenged accuracy claims. Rejection stats published (24% manufacturing defects, 16% used, 14% counterfeit). [PRESS · S28, LIVE · S27]
WHY: Verification language must be *legally defensible and honest about scope* — "verified by us" not "guaranteed authentic". ThryftVerse's verification records should use this grammar everywhere trust copy appears.
WHERE-divergent: `components/verification`, `PdpSignalRow`, `app/buyer-protection`, checkout trust copy — audit all "authentic" claims → "verified"; add endorsement disclaimer; publish rejection-category stats.
SEVERITY: P0 (truthfulness/legal posture, charter §11).
ACCEPTANCE: no surface claims brand endorsement or absolute authenticity; verifier+scope+disclaimer on every trust surface.

**F23 · Release-drop surfaces (DropX / In Residence).**
WHAT: DropX = exclusive creator/brand drops with dedicated landing grammar (countdown, curator credit, per-item "Lowest Ask" display); In Residence = artist program w/ exclusive releases + resale rights. [LIVE · S29]
WHY: A drop is a *scheduled marketplace event* — maps directly to ThryftVerse `live` + `collections`.
SEVERITY: P2.
ACCEPTANCE: drop surfaces carry launch time, curator identity, and market-priced items (not fixed-price shop chrome).

**F24 · StockX anti-pattern — density overload.** Multiple teardowns flag first-timer overwhelm: ticker + book + chart + rails compete above the fold. [COMM · S30] — ThryftVerse rule: market data is *progressive disclosure* (summary row → expand to book/chart), never all-zones-at-once.

---

### 2.4 Vestiaire Collective — authenticity-first language, condition, expert tiers

**F25 · Three-lane fulfillment as on-listing presentation.**
WHAT: Every listing presents up to three delivery methods with meaning attached: **Authenticated Shipping** (item routes through auth hub; fee ~£15 or bundled when direct unavailable), **Direct Shipping** (seller→buyer, ≤€1000, excluded brands, pro-seller gates), **Express Delivery** (item *already at* VC warehouse, checked, ships in 48h — the Flex analog). [LIVE · S34]
WHY: Verification is presented as a *delivery tier with trade-offs* (speed vs inspection), not a checkbox — buyer chooses their risk/speed preference explicitly.
WHERE-divergent: `components/checkout/DeliveryPicker.tsx` + `PdpShippingInfo` — encode verification tier in the delivery option (label+ETA+what-it-means), not a separate module.
SEVERITY: P1.
ACCEPTANCE: delivery options disclose auth tier + ETA + eligibility reason; express/verified-in-hand lane shows distinct badge.

**F26 · Checkpoint-report presentation + 72h buyer decision window.**
WHAT: The Authentication & QC Report lists per-checkpoint statuses: 🟢 Meets / 🔴 Fails / "Omitted (earlier failed)" / "N/A not included"; QC outcomes are 3-status: matches · differs-but-acceptable · differs-drastically; on "differs", buyer gets the report and **72h to accept-as-is or refund** (silence = auto-cancel). [LIVE · S31]
WHY: Trust is earned by *showing the work* — itemized checkpoints with honest partial states beat a binary badge. The 72h decision window makes condition-dispute a designed flow, not a support ticket.
WHERE-divergent: ThryftVerse verification records → report surface (order detail + PDP evidence); add the buyer-decision state machine to `components/orders`/`components/appeal`.
SEVERITY: P0 — verification is a stated moat; the report IS its user-visible artifact.
ACCEPTANCE: delivered/verified orders expose checkpointed report; condition-mismatch creates buyer-confirm state with timer and accept/refund actions.

**F27 · Tiered seller badges with public criteria (Trusted/Expert/Fashion Activist).**
WHAT: Behavioral tiers on a rolling 6-month window: Trusted (2+ sales, 80% shipped ≤5d, 80% description-conforming), Expert (5+ sales, 90%/90%), plus a buyer-side Fashion Activist badge; 100% authenticity is the hard floor — one fake and badges are withdrawn; badges carry visibility boosts. [LIVE · S32]
WHY: Multi-axis badges (volume × speed × conformity) are *earned status*, more informative than star average alone; the public criteria make them legible ("what does Expert mean? 90% on-time").
WHERE-divergent: `PdpSellerCard`/`components/seller`/`components/profile` — add computed tier badge(s); display criteria on tap/hover; badge appears on tiles' quiet attribution footer at most (per tile grammar).
SEVERITY: P1 — trust differentiation cheap to compute from existing order data.
ACCEPTANCE: tier derives from real rolling stats; criteria disclosed in badge affordance; badge loss on violation is real.

**F28 · Negotiation timing grammar + fee-inclusive offer price.**
WHAT: Offers ≥70% of ask (max −30%), seller-opt-in per listing; seller gets **48h** to accept/decline/counter; accepted → buyer has **24h** to order; counter-offer accepted → **1h** to order; offer price shows *buyer service fee included* with breakdown icon; seller sees exact earnings; per-item "Negotiation Area" (App: Me→Price Offers; Web: Orders & Sales→Ongoing negotiations); declined offer blocks re-offer; item stays purchasable during negotiation. [LIVE · S33]
WHY: Asymmetric, escalating urgency (48h→24h→1h) is a designed conversation; fee-included pricing kills the surprise that causes offer-accept churn.
WHERE-divergent: `useOffersWorkflow.ts` (has expiresAt) + `OfferSheet` — adopt the tiered window grammar, fee-inclusive totals at offer time, a dedicated negotiations index, decline-blocks-reoffer rule.
SEVERITY: P1 (with F13 — together they form the offer-system spec).
ACCEPTANCE: offer/counter states carry correct asymmetric windows in UI; offer total includes fees before send; negotiations index lists all live threads.

**F29 · Condition scale + catalogue rules as listing truth.**
WHAT: Five-rung scale (Never worn w/ tags / Never worn / Very good / Good / Fair) with per-category floors (lingerie ≥Very good), a published rejectable-defect list (mould, moth holes, leaking batteries…), and alteration-disclosure rules (minor tailoring OK ≤Very good; substantial re-dye must be disclosed). [LIVE · S31 catalog rules]
WHY: Condition is a *contract*, not an adjective — the rejectable list makes "Fair" mean something enforceable.
WHERE-divergent: `components/create` condition field + `PdpAbout` — adopt named rungs + per-category floors + disclosure prompts.
SEVERITY: P2.
ACCEPTANCE: condition options map to the scale; prohibited-defect listings are caught at intake; alteration disclosure field exists.

**F30 · Market-data merchandising (Vestiaire Value Ranking).**
WHAT: SS25 Resale Buying Guide introduced **VVR** — a brand-level resale-value score computed from sales, 5-yr value growth, items sold, likes, searches, and price offers; plus "sold in 1m37s" fastest-mover stats in editorial. [PRESS · S36]
WHY: Resale value as a *first-class signal* — "this brand holds value" is a buying reason unique to resale; ThryftVerse's verification+co-own data can power the same.
SEVERITY: P2.
ACCEPTANCE: brand/trend surfaces can show real resale-value stats sourced from actual platform events.

**F31 · 2025-26 context:** 60+ fast-fashion brands banned (policy as positioning); carbon-avoidance credits; RaaS partnerships (Ganni instant-resale: trade-in → instant store credit +10% bonus, home pickup); new CEO Oct 2025 accelerating RaaS. [LIVE · S35, PRESS] — a trade-in→credit mechanic is a plausible wallet feature for ThryftVerse.

---

### 2.5 Etsy — personalization, editorial grammar, shop trust, gift modes

**F32 · Gift Mode: quiz → persona → curated guides.**
WHAT: 3-question quiz (who/occasion/interests) → ML+human-curated guide sets across **200+ recipient personas** ("The Music Lover", "The Pet Parent"); launched Jan 2024, iterated through 2025 with gifting integrated into navigation and the Shop tab. [LIVE · S37, S39]
WHY: Solves the "no target item" shopping mission resale platforms ignore — gifting is intent-browsing, not searching; persona = a merchandising object.
WHERE-divergent: no gift surface exists (grep → none). Fit: `components/discovery`/`explore` quiz → persona rails; moodboards could power shareable gift boards.
SEVERITY: P1 — an entire acquisition surface eBay/Depop don't meaningfully have.
ACCEPTANCE: gift-entry quiz produces persona-keyed collections; persona pages are real curated inventory; entry point on home/shop surfaces.

**F33 · Gift execution: mark-as-gift + gift teaser.**
WHAT: Checkout "this order is a gift" → personalized note, recipient address, gift wrap option; **gift teaser** — sender schedules when recipient gets a page with the note, tracking info, and optional sneak-peek of the item (or keep surprise); audio gift messages. [LIVE · S37, COMM]
WHY: The teaser solves gifting's second problem — *timing anxiety* — with a designed artifact (a page that says "something is coming"), and it's free marketing that lands in a second inbox.
WHERE-divergent: `components/checkout` + `components/orders` — gift flag, note, teaser page + send-time choice.
SEVERITY: P2 (depends on F32).
ACCEPTANCE: gift orders can carry note+teaser; recipient page shows real tracking state; surprise mode hides item image.

**F34 · Star Seller: monthly-evaluated service badge.**
WHAT: Evaluated on the 1st of each month over rolling 3 months: ≥95% first-message reply <24h, ≥95% on-time ship w/ tracking, ≥4.8★ avg, 5 orders + $300 minimum; badge on shop + listings; customer-service stats also feed *search ranking* and Purchase Protection eligibility. [LIVE · S38]
WHY: Same lesson as F27 from the craft-marketplace side — behavioral trust with public thresholds. Etsy's twist: the badge's *inputs* are the trust signals buyers see (response rate, ship speed) — badge and metrics are one system.
SEVERITY: merged into F27's spec (adopt monthly evaluation + criteria surface).
ACCEPTANCE: as F27 + monthly evaluation cadence + criteria visible in seller dashboard.

**F35 · Structured personalization fields.**
WHAT: Listings support typed personalization inputs — text (≤1024 chars, required/optional), option lists (≤30), file upload (≤10 files, ≤100MB, jpg/png/svg/heic/pdf) — feeding structured order data, not a message thread. [COMM · S41]
WHY: For custom/made-to-order inventory; ThryftVerse is 1-of-1 resale so applicability is narrow (e.g., seller-offered alterations, custom bundling requests).
SEVERITY: P3 (edge fit — revisit if custom/commissions launch).

**F36 · Honest scarcity grammar on PDP.**
WHAT: Live PDP modules observed: "In N carts", "N people bought this in the last 24 hours", Bestseller badge, "Etsy's Pick" badge, "Popular now" ribbon. [COMM · S42]
WHY: Real behavioral counts beat generic urgency — *if* counts are real. Etsy's grammar: the claim names a specific mechanism (carts, purchases) with a window (24h).
WHERE-divergent: `components/pdp/PdpSignalRow.tsx`, tile footers — pair with F5; rule: every scarcity claim carries mechanism+window from real events, else silent.
SEVERITY: P1 (with F5 — same surface, different triggers).
ACCEPTANCE: demand copy is always "<mechanism> in <window>" from real counts; no claim renders below threshold or without data.

**F37 · "Algotorial" curation + Editors' Picks grammar.**
WHAT: Q3-2025: redesigned app home, "Shop" tab with inspiration content, discovery feed on a new rec model refreshed **hourly** — app-home GMS +20% YoY. "Algotorial" = merchandiser taste × AI scale; curated collections carry named human curators ("Stephanie Suganami's Curated Collections"; "from the most discerning… people who work here"). Also: Insider loyalty betas, ChatGPT Instant Checkout with guest checkout. [LIVE · S39, S40]
WHY: Curation is signed — a named human owns the rail, AI fills it. That signature is what makes "Editors' Picks" read as editorial rather than a recommendation band (the anti-AI-design point in one move).
WHERE-divergent: `components/pdp/CuratedCollectionsRail`, `components/explore`, `components/home` — add curator attribution to curated surfaces; feed freshness cadence.
SEVERITY: P2.
ACCEPTANCE: curated rails/collections name their curator (person or program); discovery feed rotates on a stated cadence.

**F38 · Trust is a chain, not a badge (PDP→checkout).**
WHAT: Listing trust stack: Star Seller + shop rating + sales count + "Etsy Purchase Protection" messaging near the buy action; Purchase Protection eligibility itself depends on service standards (80% on-time floor) — protection is *earned and communicated*. [LIVE · S38]
WHY: The guarantee has criteria — it's a stronger claim because it's conditionally true.
WHERE-divergent: `components/checkout`, `BagTrustBadges`, `app/buyer-protection` — state protection scope+conditions in copy.
SEVERITY: P2.
ACCEPTANCE: protection messaging names real coverage conditions.

---

### 2.6 Cross-cutting (all five + research consensus)

**F39 · Checkout trust = visual robustness, not just copy.** Baymard 2025: 19% abandoned checkout over CC distrust; encapsulated payment fields + trust seals measurably raise perceived security; Norton seal dominates seal tests; ideal checkout = 12 form elements vs 23.48 industry avg; 40% abandon over surprise extra costs → fee visibility pre-checkout (Vinted: fee inside browse-price breakdown — S10). [LIVE · S43,S44]
WHERE-divergent: `components/checkout/{OrderSummary,AddPaymentSheets,checkoutViewModel}` — payment region gets a single contained surface + seal + lock microcopy; fee rows disclosed before pay.
SEVERITY: P1.
ACCEPTANCE: full price incl. fees visible pre-checkout; payment block visually encapsulated; no element count beyond necessity.

**F40 · Gallery + spec-sheet discipline.** Baymard: signpost truncated thumbnails (hidden thumbs get missed → abandoned items); dots on mobile (75%) with end-of-swipe constraint (Vinted does this — S16); spec sheets need semantic grouping (23% fail) and single-column (multi-column hurts scan). [LIVE · S44,S16]
WHERE-divergent: `PdpGallery`/`PdpLightbox` — signpost overflow thumbs; `PdpAbout` — group spec rows semantically, single column, collapsible both ways (Vinted's "…more" anti-pattern avoided).
SEVERITY: P2.
ACCEPTANCE: >visible-thumb count is signposted; spec groups have headings; description truncates and re-collapses.

**F41 · Loading/empty/error grammar.** NN/g: skeleton must be a *content wireframe* not a bare frame (frame-only ≈ spinner); <10s → skeleton, >10s → explicit progress; empty states = communicate status + teach + pathway, and filtered-empty ≠ truly-empty. [LIVE · S45]
WHERE-divergent: 170 skeleton usages exist + `SearchRecovery` zero-result surface — verify skeletons mirror final silhouette per surface, and each empty variant (filtered vs unfiltered vs error) is distinct (`RefinedResults` already separates these — hold the pattern).
SEVERITY: P3 (mostly converged — audit, don't rebuild).
ACCEPTANCE: no bare-frame skeletons on primary surfaces; filtered-empty differs from unfiltered-empty; errors preserve context+retry.

**F42 · Feed-first home.** Vinted home = personalized listing feed (explicit size/brand prefs + implicit behavior, Vespa hybrid vector+sparse, 3-stage ranker); Etsy 2025 made the same bet (hourly-refreshed rec feed → +20% app-home GMS). Grailed's equivalent is "Recent Drops" (new+bumped, personalized). [LIVE · S6,S7,S39, COMM]
WHERE-divergent: ThryftVerse home is already feed-led — the transfers are *explicit-preference onboarding* (Vinted's size/brand prefs) and the bumped-listings recency signal (F14).
SEVERITY: P2.
ACCEPTANCE: feed accepts explicit preference input; bumps/drops affect recency honestly.

---

## 3. Prioritized transfer list (max 15)

Ranked by leverage × uniqueness vs the eBay/Depop/Pinterest baseline (R1–R3). Only what the second-tier set demonstrably does better.

| # | Transfer | From | Severity | Where |
|---|----------|------|----------|-------|
| 1 | **Binding offer type**: pay-on-accept semantics, 24h seller countdown, void-on-edit, offer-to-likers ≥10% floor | Grailed (F13) | P0 | `pdp/OfferSheet`, `offers/useOffersWorkflow`, `pdp/OfferToLikersSheet` |
| 2 | **Checkpointed verification report** + 72h buyer-confirm on condition mismatch + "verified by us, not endorsed" disclaimer | Vestiaire + StockX (F26,F22,F16) | P0 | `verification`, `orders`, `appeal`, `PdpSignalRow`, buyer-protection copy |
| 3 | **Live order-book market panel**: bid/ask/last-sale, spread, premium-vs-retail, depth chart, as-of stamps | StockX (F18) | P0 for co-own; P1 PDP | `pdp/PdpMarket`, `co-own/[id]`, `charts/DepthChart` |
| 4 | **Offer-activity demand signal** ("In demand" when an offer exists) + mechanism+window scarcity grammar ("in N carts") | Vinted + Etsy (F5,F36) | P1 | `cards` tile footers, `pdp/PdpSignalRow` |
| 5 | **Tiered behavioral seller badges** w/ public criteria + monthly eval (Trusted/Expert; Fast Shipper/Quick Responder; Star Seller criteria) | Vestiaire + Grailed + Etsy (F27,F34,F17) | P1 | `pdp/PdpSellerCard`, `seller`, `profile` |
| 6 | **Verification-tiered delivery options** (Auth-tier / Direct / Express pre-verified lane) + verified-in-hand fast badge | Vestiaire + StockX Flex (F25,F21) | P1 | `checkout/DeliveryPicker`, `PdpShippingInfo`, tile badge |
| 7 | **Negotiation timing grammar**: 48h seller → 24h accept → 1h counter-accept; fee-inclusive offer total; negotiations index | Vestiaire (F28) | P1 | `offers/useOffersWorkflow`, `OfferSheet`, `offers/OffersListContent` |
| 8 | **Measurement schema + request-measurements CTA** (buyer tap → seller task → notify on fill) | Grailed (F15) | P1 | `create` sell form, `PdpAbout`, seller tasks/notifications |
| 9 | **Price-drop→favoriter notification + scheduled bump cadence** (7d window w/ countdown) | Grailed (F14) | P1 | `notifications`, `poster`/`seller` listing tools, feed rank |
| 10 | **Market-segment taxonomy** (named taste tiers w/ distinct landing grammar) + designer entity pages (follow, avg price, related) | Grailed (F11,F12) | P1 | `search/taxonomy`, `explore`, `app/category/[slug]` |
| 11 | **Gift Mode surface**: quiz→persona collections + mark-as-gift + scheduled gift teaser (note+tracking+sneak peek) | Etsy (F32,F33) | P1 | `discovery`/`explore`, `checkout`, `orders` |
| 12 | **Buyer-built bundle polish**: favorites-first ordering, running-total tray, bundle-level offer as peer of buy/ask | Vinted (F3) | P1 | `bundle/*`, `OfferSheet`, `pdp` entry |
| 13 | **Listing-level opt-in verification**: eligibility badge on tiles/PDP, checkout add-on, delivered report | Vinted (F6) | P1 | `cards`, `PdpSignalRow`, `checkout/VerificationSection` |
| 14 | **Checkout visual-robustness pass**: encapsulated payment block + seal + all-fees-visible pre-checkout | Baymard + Vinted (F39,F10-fees) | P1 | `checkout/*`, `OrderSummary` |
| 15 | **Wallet-spend reward** (payouts→balance, % back on platform spend) + account-level Showcase boost w/ per-viewer picks | StockX Balance + Vinted (F21,F8) | P2 | `wallet/*`, `checkoutViewModel`, seller promo surface |

**Runners-up (not in 15):** variant-price selector (F19 — conditional on variant inventory); Sell One Like This prefill (F17 — cheap add to #1/PDP pass); member-verification disclosure row (F7); saved-filter auto-suggest (F2); owner-view sell CTA inversion (F20); VVR resale-value stats (F30); signed "algotorial" curator rails (F37 — apply to existing collection surfaces during their next pass).

**Explicitly do NOT copy (anti-patterns found this wave):** Vinted's one-way "…more" description and seller-over-price hierarchy (F9); StockX's all-at-once market density for casual surfaces (F24); Grailed's digital-only verification *without* scope copy (verified ≠ authenticated — F16/F22 language rules); any scarcity claim without a real mechanism+count (Etsy's grammar is the ceiling, not the floor — F36); Vestiaire's 1h counter-accept window verbatim (adopt escalating grammar, tune duration to avoid dark-pattern pressure — F28).

---

## 4. Research gaps / confidence notes

- Vinted filter-bar *chip presentation* (which facets pin as top-level dropdown chips vs live inside the sheet) is described by critique/teardown sources, not official docs — treat chip-grammar specifics as [COMM]-grade; re-verify with live captures before pixel-matching.
- Grailed "heat" metric: no standalone heat score found; heat is expressed through likes_count, Recent Drops rank, and offer activity (F5/F14 cover the substance).
- StockX volatility/premium fields verified via live DOM schema docs (S26); chart interaction detail is [MEMO]-grade.
- Etsy scarcity counts observed via community teardown (S42) — ship only with real event counts regardless.
