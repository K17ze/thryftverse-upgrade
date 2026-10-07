# Depop — Live UI/UX Research (2025–2026)

**Research date / access date:** 2026-10-07
**Researcher:** frontier-researcher (wave37)
**Scope:** Depop social-commerce grammar, shop profiles, listing tiles, discovery/editorial, offers/bundles, sell flow, trust, personalization, voice, and 2025–2026 product/corporate updates — verified against live online sources.
**Target context:** ThryftVerse web (`web/`), components under `web/src/components/{cards,profile,inbox,explore,pulse,galleria,pdp,sell,offers,discovery,outfits,moodboard}`.

> **Caveat on live verification:** `depop.com` and `depophelp.zendesk.com` return HTTP 403 to non-browser fetchers. Live-page claims below are verified through (a) indexed search snippets of the live pages themselves (depop.com shop pages, PDPs, help-center articles), (b) scraper/agent-skill documentation of the live DOM (Oxylabs, explainx.ai/browserbase — last verified 2026-05/07), and (c) press/newsroom and third-party teardowns. Confidence is flagged per finding.

---

## 1. Sources

| # | URL | Publisher | Date | Accessed | Type |
|---|-----|-----------|------|----------|------|
| S1 | https://news.depop.com/depop-launches-outfits/ | Depop Newsroom | 2025-09-24 | 2026-10-07 | Official announcement |
| S2 | https://techcrunch.com/2025/09/24/depop-launches-a-fashion-collaging-tool-to-style-pinterest-worthy-outfits/ | TechCrunch (L. Forristal) | 2025-09-24 | 2026-10-07 | Press |
| S3 | https://www.valueaddedresource.net/depop-product-release-june-2025/ | Value Added Resource (L. Morton) | 2025-07-13 | 2026-10-07 | Trade press (seller) |
| S4 | https://depophelp.zendesk.com/hc/en-gb/articles/4412315779345-Make-Offer-How-it-Works | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S5 | https://depophelp.zendesk.com/hc/en-gb/articles/15495796917777-Send-Offer | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S6 | https://depophelp.zendesk.com/hc/en-gb/articles/360017585774-Bundles | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S7 | https://depophelp.zendesk.com/hc/en-gb/articles/360032716413-How-to-list-an-item | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S8 | https://depophelp.zendesk.com/hc/en-gb/articles/8608273715217-Listing-on-web | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S9 | https://depophelp.zendesk.com/hc/en-gb/articles/9422984899985-How-Depop-ranks-search-results-and-recommends-listings | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S10 | https://depophelp.zendesk.com/hc/en-gb/articles/360021475354-Depop-Collections | Depop Help Centre | updated ~5 mo ago | 2026-10-07 (snippet) | Official docs |
| S11 | https://depophelp.zendesk.com/hc/en-gb/articles/360001792067-What-is-a-Top-Seller | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S12 | https://depophelp.zendesk.com/hc/en-gb/articles/360001827248-Depop-Protection-for-buyers | Depop Help Centre | live | 2026-10-07 (snippet) | Official docs |
| S13 | https://news.depop.com/depop-launches-ai-powered-listing-from-one-photo/ | Depop Newsroom | 2024 (rolled forward) | 2026-10-07 | Official announcement |
| S14 | https://www.depop.com/chingonavintage/ + /matchapockyy/ | Depop (live shop pages) | live | 2026-10-07 (snippet) | First-party UI evidence |
| S15 | https://www.depop.com/products/ru_kickz_ltd-nike-vomero-5-race-blue-9611/ | Depop (live PDP) | live | 2026-10-07 (snippet) | First-party UI evidence |
| S16 | https://medium.com/depop-design/introducing-search-results-ccd728efb41c | Depop Design (Medium) | 2020-10-06 | 2026-10-07 | Design-team teardown (historical baseline — "three grid never changes") |
| S17 | https://ixd.prattsi.org/2025/09/design-critique-depop-web-platform/ | IXD@Pratt (N. Perez) | 2025-09-11 | 2026-10-07 | UX critique w/ 2025 screenshots |
| S18 | https://gummble.com/showcase/depop-ios (+ /apps/depop-ios) | Gummble | current version index | 2026-10-07 | UX teardown / screen index (680 screens) |
| S19 | https://oxylabs.io/resources/prompts-code-samples/depop | Oxylabs | live parser doc | 2026-10-07 | DOM-level evidence of web tiles |
| S20 | https://explainx.ai/skills/depop.com/search-listings-p8xawn/… | explainx.ai / browserbase | updated 2026-05-18 | 2026-10-07 | Live-DOM agent doc: search tile + PDP fields |
| S21 | https://sellers.depop.com/Seller_Handbook_Final_US.pdf | Depop Seller Handbook | current US ed. | 2026-10-07 (snippet) | Official seller guidance |
| S22 | https://whatsnew.fyi/product/depop-buy-sell-clothes | whatsnew.fyi (App Store changelog mirror) | through 2026-09-28 | 2026-10-07 | App changelog |
| S23 | https://apkmirror.com/apk/depop/… | APKMirror | through 2026-09-29 | 2026-10-07 | Android release cadence |
| S24 | https://partnerapi.depop.com/api-docs/changelog/ + /managing-offers/ | Depop Partner/Selling API | Sept–Aug 2026 entries | 2026-10-07 | Official API docs (offer automation fields) |
| S25 | https://www.valueaddedresource.net/vinted-depop-us-shipping-competition/ | Value Added Resource | 2026-09-24 (upd. 10-06) | 2026-10-07 | Trade press — shipping war |
| S26 | https://www.valueaddedresource.net/depop-faces-another-marketplace-fee-suit/ | Value Added Resource | 2026-09-21 | 2026-10-07 | Trade press — drip-pricing suit + live fee repro |
| S27 | https://investors.ebayinc.com/…/eBay-Completes-Acquisition-of-Depop/… | eBay Inc. IR | 2026-07-30 | 2026-10-07 | Press release |
| S28 | https://investors.etsy.com/news-events/press-releases/detail/224/… | Etsy IR + SEC 8-K | 2026-07-30 | 2026-10-07 | Press release / filing |
| S29 | https://newsroom.spotify.com/2026-08-18/spotify-depop-collab/ | Spotify Newsroom | 2026-08-18 | 2026-10-07 | Partner announcement (artist closets) |
| S30 | https://news.depop.com/company-news/depop-takes-over-los-angeles-to-launch-depop-this-look/ | Depop Newsroom | 2025 (spring) | 2026-10-07 | Official — location-curated edits |
| S31 | https://news.depop.com/company-news/dkny-and-depop-launch-second-vintage-capsule-dkny-depop/ | Depop Newsroom | 2025-10-19 | 2026-10-07 | Official — capsule edit |
| S32 | https://reddit.sentinel-team.org/posts/1pfb4gh/…, /1r1vxcg/…, /1rf12kp/…, /1tk87tj/… | r/Depop snapshots | 2025-12 → 2026-05 | 2026-10-07 | Community reports (secondary) |
| S33 | https://engineering.depop.com/depop-for-you-… | Depop Engineering (Medium) | historical | 2026-10-07 | Eng blog — recommender design |
| S34 | https://www.depop.com/blog/how-does-depop-work/ | Depop Blog | live | 2026-10-07 (snippet) | Official voice sample |
| S35 | https://beamoore.ca/work/depop-redesign/ + https://github.com/getia-md/getia-md.github.io/blob/main/catalog/depop/IA.md | Bea Moore / getia-md | n/a | 2026-10-07 | Secondary IA reconstruction |
| S36 | https://closo.co/blogs/platform-specific-guides/can-i-trust-depop | CLOSO | 2026 | 2026-10-07 | Secondary — trust analysis |

---

## 2. Macro context (2025 → Oct 2026)

- **Ownership:** Etsy completed the sale of Depop to **eBay on 2026-07-30 for ~$1.4B cash** (S27/S28). Depop operates as a distinct brand/platform; eBay already gives Depop placement on ebay.com homepage and fashion search (S25). Expect eBay-inflected road-map: shipping promos, personalization, trust services.
- **Growth:** Q2 2025 GMS +34.7% YoY, tracking to ~$1B GMS run rate (S2).
- **Product cadence:** weekly app releases with deliberately minimal notes ("Wear it, sell it, repeat — a few more updates to keep buying and selling feeling effortless. More to come!" — every iOS release 2.409→2.414, Aug–Sep 2026) (S22/S23). Feature disclosure happens via newsroom/in-product, not changelogs.
- **Competitive pressure:** Vinted holds ~50–60% of UK C2C apparel GMV (CMA via S25); Depop and Vinted ran a US shipping-price war through 2026 (Depop: $0.99 shipping on qualifying <$10 purchases from 2026-09-16; tiers $1.99/$3.99/$5.99; free first order) (S25).
- **Legal exposure:** two proposed class actions (Dinh Feb 2026, dismissed Jul 2026; Rivera Sep 15 2026, N.D. Ill.) allege **Marketplace Fee "drip pricing"** — fee (~5% + up to $1) disclosed only at late checkout. VAR's 2026-09-20 live repro confirmed no fee-inclusive price on the item page (S26). **Design lesson: show all-inclusive pricing early.**

---

## 3. Findings

Format per finding: **WHAT** (Depop's pattern) → **WHY** (the psychology/rationale) → **WHERE-DIVERGENT** (ThryftVerse files + gap) → **SEVERITY** → **ACCEPTANCE** (checkable bar).

---

### F1 — Listing tile: bare media + price (+size), heart as the only chrome
**WHAT:** Depop's grid tile is essentially a photo with a price. On the app the 3-col grid ("the three grid never changes," S16) shows image + price + size line; depop.com search cards serialize as `{price, brand_name, image_link}` (S19) — i.e., media, price, brand; no seller identity, no like count, no title. The only on-media control is the **like heart** (tappable directly from search results since the 2020 redesign, S16). Boosted tiles carry a small disclosure icon (S9).
**WHY:** Photos *are* the merchandise in Gen-Z resale; the seller's photography is the differentiator (S16: "the app needs to shine a spotlight on great imagery"). Price-only metadata keeps scanning velocity high; seller trust is deliberately deferred to the PDP/shop, preserving a Pinterest-like wall.
**WHERE-DIVERGENT:** `web/src/components/cards/ProductTile.tsx` + `TileMetadata.tsx` — ThryftVerse renders disclosure → brand → title → size·condition → price + was + free-delivery → seller/likes footer. That's a 5-line stack vs Depop's ~2 (price [+ size/brand]). Tile is closer to Vinted grammar (defensible), but Depop diverges further toward bareness.
**SEVERITY:** LOW (aligned directionally; Depop is barer, not richer). Optional trim: consider dropping `title` when brand is present (Depop web literally shows brand, not title).
**ACCEPTANCE:** Tile metadata ≤ 3 short lines on discovery walls; heart overlay present; boosted/ad tiles carry a disclosure glyph; no seller identity on the media (already true — seller is an under-media opt-in line).

### F2 — Shop profile header: identity-as-social-account, not storefront banner
**WHAT (live shop anatomy, S14):** `[avatar w/ tick] @username` → star rating + **review count in parens** `(3571)` → **"N sold"** (`11062 sold`) → `Followers 50.4K · Following 2.64K` + **Follow** button → bio (used by sellers as a policy line: bundle discount, dispatch promise, "all sales final"). **No cover photo.** Below: the shop grid — **sold items remain visible with a SOLD marker** as a track-record wall; reviews live at `/{user}/reviews/`. The verified tick = Top Seller program (S11: £/$1k+ sales/mo, 50 new listings/mo, ≥4.5★, <3% disputes, 3 consecutive months).
**WHY:** The profile is an Instagram-style identity page. "N sold" + review count is the entire trust payload — compressed into one glanceable line next to the handle. Sellers compensate for missing policy chrome by writing policies into the bio and pinning listing posts (S35 pain point).
**WHERE-DIVERGENT:** `web/src/components/profile/ProfileHero.tsx` (+ `hero/ProfileHeroIdentity`, `ProfileStatsStrip`), `ClosetGrid.tsx`, `ReviewList.tsx`, `RatingStars.tsx`. TV has cover band + stats strip + soldCount prop — richer chrome than Depop. Check: is review *count* rendered adjacent to the star rating at identity weight? Is "sold" presented as a lead trust stat? Do sold listings persist in the public closet grid with a sold marker (Depop keeps them visible — it's the seller's proof-of-work)?
**SEVERITY:** MED.
**ACCEPTANCE:** Header shows `★rating (count)`, "N sold", followers/following, and a Follow CTA in one compact identity block; sold items visible in the shop grid with sold grammar (SoldOverlay exists — verify it renders on profile grids, not just discovery); bio truncates with see-more (already in hero spec).

### F3 — PDP: seller block as trust anchor + dual rails
**WHAT (live PDP, S15/S20):** gallery → title (Depop auto-formats to `Brand Category Colour Item`) → price → **Buy + Make offer side-by-side** → attributes (size/brand/condition/colour) → description with ≤5 hashtags → **seller block**: avatar, @handle, "N sold", rating, Follow, Message → trust copy → `More from this seller` rail → `You might also like` rail. Marketplace Fee is **not** shown on PDP (S26).
**WHY:** Negotiation is a first-class peer of purchase — Make offer sits next to Buy because a large share of Depop sales involve negotiation (S4 launch rationale). "More from this seller" converts single-item intent into shop browsing (basket building).
**WHERE-DIVERGENT:** `web/src/components/pdp/` — `PdpSellerCard`, `PdpActions`/`PdpBuyDock`, `OfferSheet`, `PdpRails`, `PdpReviews`, `PdpShippingInfo` exist. Verify: (a) Offer affordance at same weight tier as Buy in the dock; (b) seller card carries sold-count + rating + Follow + Message; (c) a "More from this seller" rail exists in `PdpRails`; (d) any platform/marketplace fee appears **before** the final checkout screen (see F8).
**SEVERITY:** MED (anatomy likely close; verify action parity + fee timing).
**ACCEPTANCE:** PDP first viewport shows price, Buy, and Make offer at peer weight; seller card shows rating, sold count, Follow, Message; "More from this seller" precedes generic recs; all mandatory fees disclosed on PDP or bag, never first-seen at payment step.

### F4 — Offers: time-boxed, single-standing, inbox-native, automatable
**WHAT (S4/S5/S24):** Make Offer → seller has **24h** to accept/decline/counter → buyer has **24h** to purchase after acceptance; **one active offer per item**; can't edit a sent offer. Sellers can **accept multiple offers — first-come-first-served** on purchase. Dedicated **Offers tab inside Inbox** with Buying/Selling split; counters happen in-thread. **Send offer** (seller-initiated): offer to users who liked the item, with **suggested discount/price presets**, buyer gets **14 days**. **Auto-respond/auto-negotiate** thresholds via API (`auto_send_offer_price`, `auto_negotiate_offer_price`, ≥5% below list). In Dec 2025, in-message **package tracking** shipped (S32).
**WHY:** 24h expiry manufactures urgency on both sides; single-standing-offer keeps negotiation legible (no offer stacks); FCFS multi-accept resolves the marketplace's one-of-one scarcity cleanly; offers-to-likers converts passive engagement into sales — the like is treated as a lead.
**WHERE-DIVERGENT:** `web/src/components/inbox/OfferCard.tsx` (status chip, accept/counter/decline, withdraw), `web/src/components/offers/*` (OffersListContent, OffersScopeBanner), `web/src/components/pdp/OfferToLikers*`. TV already has offer-to-likers. Gaps to verify: visible **expiry countdown** on offer cards; auto-respond/auto-accept threshold UI; FCFS multi-accept; an order-tracking card in thread (`ChatPanel.tsx` message types).
**SEVERITY:** HIGH for countdown + auto-respond if absent.
**ACCEPTANCE:** Offer cards display live expiry ("18h left"); seller can broadcast an offer to likers with suggested prices; counters allowed in-thread; multi-accept resolves FCFS; shipped orders surface a tracking card in the conversation.

### F5 — Bundles: seller-declared incentive, auto-applied, advertised on the shop
**WHAT (S6):** Seller sets **% off OR free shipping** on 2+ items in settings; auto-applied in bag/checkout; Depop auto-shows a **banner on the shop** advertising it; sellers reinforce it in bios ("10% off bundles, firm prices" — live bio, S14). Manual custom bundles via message + price adjust remain possible.
**WHY:** Auto-apply removes the DM-friction that used to gate bundling; the shop banner turns a setting into a merchandising surface.
**WHERE-DIVERGENT:** `web/src/components/bundle/`, `web/src/app/bag`, `web/src/app/checkout`. Verify: discount auto-applies in the bag (no code/manual step) and the shop surfaces the incentive as a banner/identity-level note.
**SEVERITY:** MED.
**ACCEPTANCE:** Adding a 2nd item from the same shop auto-applies the seller's bundle incentive in the bag with a visible saving line; shop profile shows the active bundle offer without user-authored effort.

### F6 — Outfits (Sept 24, 2025): collage-as-commerce — the flagship social move
**WHAT (S1/S2):** A **scissors icon on any listing** opens a moodboard canvas: item backgrounds **auto-removed**, free resize/order, background colors/effects, layout templates. Outfits save into **Likes & Saves**; every element is **shoppable**; **sold-out items auto-suggest similar substitutes**; outfits export as **static images to Instagram/Pinterest**; sellers use them to merchandise their own stock. Framed by interim-CPO Sonia Biddle as "a foundational step in Depop's long-term strategy to create a more socially driven experience… culture-driven commerce."
**WHY:** Turns aspiration (styling) into a shoppable artifact and a free user-generated ad unit (IG/Pinterest export). Sold-out substitution solves resale's dead-link problem — a one-of-one item in a shared collage will sell out; the collage must heal itself.
**WHERE-DIVERGENT:** `web/src/components/outfits/*` (OutfitBuilder/Canvas/Tray), `web/src/components/moodboard/*`, `web/src/app/outfits`, `web/src/app/moodboards`, `web/src/components/explore/LooksMoodboards.tsx`. TV has the surface; the transfers are the **entry-point grammar** (scissors affordance on listing media/PDP actions), **auto background removal**, **sold-out → similar-item substitution inside the collage**, and **flat-image export for social sharing**.
**SEVERITY:** HIGH — this is Depop's current flagship social feature and the closest analog to TV's looks/moodboards; feature-complete parity is table stakes for the social layer.
**ACCEPTANCE:** From any PDP/listing tile a user can start/add to an outfit in ≤2 taps; collage items remain shoppable links; a sold-out collage slot shows a working similar-item substitute; outfit exports as a shareable static image.

### F7 — Sell flow: AI-assisted but consent-gated (learn from Depop's mistake)
**WHAT (S7/S8/S13/S3):** App: ≤4 photos + 1 video; web: ≤8 photos; one photo → **"Generate Description"** button (vision+LLM fills description, category, sub-category, colour, brand); **suggested price range** from comparable solds (advisory, not enforced); ≤5 hashtags; **Photoroom in-flow editing** (lighting/backgrounds, Jun 2025); **web listing at scale**: drafts sync app↔web, bulk CSV upload, templates, bulk edit modal. **Community failure mode (S32, Feb–May 2026):** AI regenerating and **wiping user-typed descriptions** on edit/copy; crashes mid-listing — sustained seller backlash ("WHY do they always update the UI nobody asked for").
**WHY:** Listing friction is the marketplace's supply bottleneck; AI pre-fill targets the hardest field (description). But Depop shipped generation as *overwrite* instead of *suggest* — a cautionary tale.
**WHERE-DIVERGENT:** `web/src/components/sell/` — `SmartSellCard`, `PhotosSection`, `PriceSection`, `DetailsSection`, `TagField`, `SellTemplates`, `DraftResumeBanner`. Verify: smart-fill never mutates a non-empty user field; generation is preview-and-accept; price assist is a suggested range with rationale, not an autofill; photo count cap ≥4 + video; draft resume cross-surface exists (it does — `DraftResumeBanner`).
**SEVERITY:** HIGH on the consent invariant; MED on price-range/photo-editing parity.
**ACCEPTANCE:** AI assist only fills empty fields or shows a diff preview the user accepts; price suggestion renders as a range + comps note next to the price input; seller can bulk-create drafts/templates on web.

### F8 — Trust: rating+count at identity, Depop Protection as named promise, fees early
**WHAT (S11/S12/S36/S26):** Star rating + review count live in the shop header; reviews are a first-class destination (`/{user}/reviews/`); **Top Seller** = blue tick + program criteria (published, quantitative — good transparency grammar). **Depop Protection**: full refund (price+shipping+fees) if item doesn't arrive/damaged/not-as-described, report within **30 days**, in-app purchase only — messaged at checkout/in receipts. **Negative space:** Marketplace Fee hidden until final checkout → two class actions (S26); Vinted repeatedly cited by users as feeling safer (S36).
**WHY:** P2P resale's entire conversion problem is counterparty trust; Depop compresses it into rating-count + sold-count + tick + a named protection program. Meanwhile fee-hiding is now *litigated* UX — the industry is moving toward inclusive-price display.
**WHERE-DIVERGENT:** `web/src/app/buyer-protection`, `PdpReviews`, `RatingStars`, `ProfileHero` trust badges, `checkout`. Verify: a named protection promise appears on PDP/bag (not just a standalone page); review count renders beside stars everywhere the seller appears; **any ThryftVerse platform fee is disclosed on PDP or bag line, never first at payment**.
**SEVERITY:** HIGH on fee transparency (legal + competitive); LOW-MED on protection naming.
**ACCEPTANCE:** Total payable price (item + platform fee) visible before checkout commitment; protection program named and linked wherever Buy appears; review counts consistent across header/tile-attribution/seller card.

### F9 — Personalization: like-driven loop + explicit Interests & sizes
**WHAT (S9/S17/S33):** Home = **"Suggested"** algorithmic feed mixing followed sellers with recommendations (S17/S18). Signals: views, **likes, adds-to-bag, buys** + sign-up country + **"Interests and sizes" account settings**; recency gets a slight edge; popularity (views/likes/bag-adds) ranks. Web landing rails (2025): **My likes / Suggested for you / Recently viewed / Shop by style** (S17). Boosted listings interleave with a disclosure icon. UX loop: like → feed immediately refines ("execution-evaluation loop," S17).
**WHY:** The like is the training signal *and* the save mechanic — every heart is explicit feedback the user can feel working. "Shop by style" tiles (Y2K, streetwear…) let users browse by *aesthetic identity*, not category taxonomy.
**WHERE-DIVERGENT:** `web/src/components/explore/*` (ExploreFeedCanvas with interleaved bands, FeedCategoryPills, TrendingQueries), `web/src/components/feed/`, `web/src/components/pulse/`. Verify: a **Recently viewed** rail exists (PDP has `PdpRecentlyViewed` — check explore/home reuse); likes demonstrably reshape the feed; style-aesthetic shelves exist (`topics.ts`?); boosted/promoted units carry disclosure (`moduleOrigin` exists for attribution — visual tag?).
**SEVERITY:** MED.
**ACCEPTANCE:** Explore/home includes suggested + recently-viewed + style-identity shelves; liking an item measurably shifts subsequent serve; sponsored units are visually tagged.

### F10 — Editorial: daily human curation + collaborator capsule shops
**WHAT (S29/S30/S31 + staff JD via search):** Depop merchandisers **hand-curate the Explore page daily** ("Manage daily product curation for editorial and promotional features"). Editorial formats: **Edits** (themed collections), **collaborator capsule shops** — DKNY @ Depop (100+ vault pieces, Oct 17 2025), Zara Larsson Edit (20–30 personal-wardrobe pieces), **Spotify × Depop** (6 artists, closet shops + playlist, Aug 2026), **Depop This Look** (location→aesthetic edits w/ IRL QR entry).
**WHY:** Taste is the moat vs. algorithm-only competitors; celebrity/collab capsules convert cultural moments into inventory with provenance; the "shop-as-curated-closet" format keeps everything inside the existing listing/shop primitives — zero new entities.
**WHERE-DIVERGENT:** `web/src/components/discovery/CuratedEditsRail.tsx`, `web/src/components/galleria/*` (hero, editorial list, collection rail, featured assets). TV's Galleria is the editorial home — transfers: (a) **capsule-shop format** (named external closet = curated listings with provenance note), (b) daily-freshness signaling on edit rails ("New edit"), (c) editor/tastemaker byline on collections.
**SEVERITY:** MED.
**ACCEPTANCE:** Editorial rails carry curator attribution and freshness; a capsule/collab shop is composable from existing listing primitives + a header block — no new domain entity needed.

### F11 — Voice: telegraphic, imperative, playful-in-one-line
**WHAT (S22/S34/S4):** Release cadence line: *"Wear it, sell it, repeat."* Blog: *"get listing, start selling, and find your next favorite fit."* Buttons: `Buy`, `Make offer`, `Follow`, `Message`, `Sell now`, `Post listing`. Help copy = numbered micro-steps, one action per line ("Tap Post listing"). Feature names are plain nouns (Outfits, Collections, Edits, Make Offer, Boost). Sellers mirror it in bios: emoji-sprinkled, comma-clauses, "| pipes" as separators.
**WHY:** Gen-Z DM culture; verbs beat labels; the product never explains itself at length — the pattern is the teacher.
**WHERE-DIVERGENT:** global — audit `web/src/components/**` copy and empty states. AGENTS.md already forbids verbose copy; use Depop as the brevity benchmark (sentence case, no welcome/explainer prose, one-line states).
**SEVERITY:** LOW-MED (pervasive, cheap to fix).
**ACCEPTANCE:** No button >3 words; no screen explains itself in >1 line; feature names are plain nouns.

### F12 — Messaging: commerce-native thread objects
**WHAT (S4/S5/S32):** Offers, offer counters, listing shares, and (Dec 2025) **in-message package tracking** render as thread objects; negotiation happens inside the same DM as chat — no separate "negotiation" surface. Inbox holds the Offers tab (Buying/Selling).
**WHY:** The DM *is* the storefront for P2P; every commerce event (offer, counter, ship, deliver) becomes a message so the thread is the order's living record.
**WHERE-DIVERGENT:** `web/src/components/inbox/` — `OfferCard`, `ListingShareCard`, `ChatPanel`, `useChatOffers`. Verify a shipped/delivered tracking card variant exists in-thread.
**SEVERITY:** MED.
**ACCEPTANCE:** Thread renders offer, counter, listing-share, and order-tracking cards as first-class message types with correct role-gated actions.

### F13 — Collections on like: the save → curate bridge
**WHAT (S10):** Liking an item surfaces a blue **"add to a collection"** banner → create/add to a collection; collections live under Likes on the profile; editable/deletable.
**WHY:** Converts the lowest-effort engagement (heart) into a higher-order curation act at the exact moment intent is proven — no separate "save to board" entry point needed.
**WHERE-DIVERGENT:** `web/src/components/collections`, `moodboard`, `saved`. Verify the post-like affordance (toast/inline banner) offers "add to collection/board" without leaving the feed.
**SEVERITY:** MED.
**ACCEPTANCE:** First like (and subsequent via long-press/menu) offers add-to-collection inline; collections visible from profile/saved.

### F14 — Retention mechanics: expiry urgency + refresh ritual
**WHAT:** Offer 24h countdown (F4) is Depop's core urgency engine; notifications fire on every offer state change (S4/S5); the suggested feed + daily-edited Explore give a reason to reopen; weekly silent releases keep the "what changed" ritual (S22).
**WHY:** Expiry converts negotiation from open-ended DM drift into a clock; daily editorial freshness gives non-transactional reopen value (the stated goal of Outfits: "a destination people return to daily").
**WHERE-DIVERGENT:** `OfferCard` countdown display; `explore` freshness labeling.
**SEVERITY:** MED.
**ACCEPTANCE:** Standing offers show remaining time wherever rendered (card, offers list, PDP offer state); at least one surface changes visibly day-to-day without seller action.

---

## 4. Prioritized transfer list (max 15)

Ordered by (parity gap × flagship impact). Each cites its finding.

1. **Fee-inclusive / fee-early pricing** — surface any platform fee on PDP or bag, never first at final checkout (F8, S26 — active litigation; also a trust differentiator vs Depop itself). `pdp/PdpPriceBlock`, `bag`, `checkout`.
2. **Offer expiry countdown everywhere** — live "Nh left" on `inbox/OfferCard`, `offers/OffersListContent`, PDP offer state (F4/F14).
3. **Outfits parity pass** — scissors entry point from listing/PDP (`PdpActions`, `ListingShareCard`), auto background removal, sold-out → similar-item substitution, static-image export (F6, S1/S2). `components/outfits/*`, `pdp`, `lib/utils/media`.
4. **AI-assist consent invariant in sell flow** — `sell/SmartSellCard` must never overwrite non-empty user fields; generate → preview/diff → accept; fixes Depop's actual shipped bug (F7, S32).
5. **Sold grid as trust wall on profiles** — sold listings remain publicly visible in `profile/ClosetGrid` with `SoldOverlay`; "N sold" promoted to lead identity stat beside `★(count)` (F2).
6. **PDP action parity** — Make offer at peer visual weight to Buy in `pdp/PdpBuyDock`/`PdpActions` + seller card with rating/sold/Follow/Message + "More from this seller" rail (F3).
7. **Offer automation (auto-respond thresholds + offer-to-likers presets)** — extend `pdp/OfferToLikers*` + seller settings with Depop's `auto_send`/`auto_negotiate` grammar and suggested-discount chips (F4, S24).
8. **Bundle incentive auto-apply + shop banner** — seller-set % or free-shipping auto-applied in `bag`; shop header/identity surfaces the active incentive (F5, S6).
9. **In-thread order-tracking card** — new message type in `inbox/ChatPanel` message-model (`inboxModel.ts`) rendering carrier/status like Depop's Dec-2025 addition (F12, S32).
10. **Named protection promise at purchase points** — "ThryftVerse Protection"-style line linked from PDP buy dock + bag summary, mirroring Depop Protection's presence grammar (F8).
11. **Like → collection bridge** — post-heart toast/banner offering add-to-collection/board (F13, S10). `collections`, `moodboard`, `saved`.
12. **Style-identity shelves + Recently viewed on Explore** — aesthetic shelves (Y2K/streetwear grammar via `explore/topics.ts`) and reuse `PdpRecentlyViewed` as an explore band; tag boosted units (F9, S17).
13. **Capsule/collab shop format in Galleria** — curator/tastemaker byline + provenance note on `galleria/*` collections; composable from existing listings (F10, S29/S31).
14. **Copy sweep to Depop brevity** — imperative ≤3-word buttons, no self-explaining screens, plain-noun feature names across `web/src/components/**` (F11).
15. **Video-in-tile / media-forward listing push** — Depop tiles reward video (play badge; autoplay); TV `TileVideo` exists — extend video-badge grammar to seller-facing guidance in `sell/PhotosSection` (F1/F7, S21).

---

## 5. Open questions / follow-ups for the parent agent

- **Verify in-app-only details** (can't be fetched): whether the app grid tile shows size beside price (scrapers confirm price+brand on web; size appears in serialized card data). Recommend a manual device pass or Mobbin/Gummble screen review (S18 indexes 680 current screens).
- **Pulse vs Depop:** Depop has *no* vertical-video feed — Pulse is a differentiator, not a parity gap. Keep it; borrow Depop's like→feed-feedback loop for Pulse signals.
- **eBay-era drift:** post-acquisition features (eBay homepage funnel, unified shipping tooling) may alter PDP/checkout through Q4 2026 — re-check quarterly.
- Depop's published Top Seller thresholds (S11) are the model if ThryftVerse formalizes a verified-seller tier: quantitative, public criteria beat opaque badges.
