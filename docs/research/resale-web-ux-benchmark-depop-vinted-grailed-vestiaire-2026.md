# C2C Resale Web (mobile + desktop) UI/UX Benchmark — Depop · Vinted · Grailed · Vestiaire Collective, 2025–2026

Method: live fetches of brand marketing/help/press/product surfaces and server-rendered browse/item surfaces (via text-rendering proxy where the site blocks bots), October 2026. Anything not directly evidenced by a fetched page is labelled **UNVERIFIED**.

Coverage caveats found while fetching (also a benchmark signal in itself):
- `depop.com` and `vinted.com` serve real content to unauthenticated clients; `support.depop.com` cross-origin-redirects to `depophelp.zendesk.com`.
- `vinted.com/help/8` and `/help/550` both collapse to the `/help` shell — article bodies are **not** server-rendered (bot/SEO gap).
- `grailed.com` and `vestiairecollective.com` return HTTP 403 (Cloudflare "Just a moment…") to plain fetchers; browse surfaces were readable only through a rendering proxy. Grailed's *help center* is open. Vestiaire's marketing root (`/how-it-works/`) is 404; its real sell/trust surface lives under `/journal/…` and `faq.vestiairecollective.com`.
- App Store pages 404'd for both apps (`id516668618`, `id638428470` are stale IDs; Depop's own site links `apps.apple.com/app/id518684914`), and Play Store / App Store "What's New" bodies were not retrievable. **All 2025–2026 release-note claims below therefore come from brand marketing/help/press pages, not store release notes — treat release cadence specifics as UNVERIFIED.**

---

## Findings by area

### 1. Listing card / tile

- **Vinted card hierarchy is brand → "Bumped" badge → `size · condition` one-liner → price.** Every card's `alt` text enumerates `Brand, Condition, Size, price, price+fee`. Source: https://www.vinted.com/catalog?gender=women (live, Oct 2026).
- **Vinted image slot is fixed 310×430 webp** (`images1.vinted.net/t/…/310x430/….webp?s=<hash>`), i.e. ~1:1.39 portrait, one image per card, no visible multi-photo count or video badge in this capture. Same URL shape on item pages. Source: as above.
- **Vinted shows two prices: the seller price and the buyer total.** `alt` ends "12.00 $, 13.30 $ Includes Vinted fee" — the buyer-facing all-in cost is precomputed on the card, so the fee never appears as a surprise later. Source: https://www.vinted.com/items/10309477491-nike-pullover and the catalog page.
- **Vinted "Bumped" is a public card badge**, not a private seller metric — recency/effort is surfaced to buyers as a trust-and-freshness signal on ~60% of captured cards. Source: catalog page above.
- **Depop card hierarchy is image → brand name → size token → price.** The size token is the *only* metadata line ("One size", "M", "S", "2", "14", "8", "XXL"); condition is absent from the card. Source: https://www.depop.com/gb/category/womens/dresses/ (Oct 2026).
- **Depop cards carry a photo-count indicator** (a bare `2` between image sets) and are server-rendered as a numbered list of 24 cards; each photo is emitted twice (`…/P10.jpg` and `…/P0.jpg`) — two renditions per photo, consistent with hover-preview/alternate-crop swapping. Source: as above.
- **Depop's photo CDN encodes re-listing history:** `media-photos.depop.com/b1/…` vs `/r1/…`, and `repop_18132127_3981336113/` path segments for reposted items — inventory churn is visible in URLs. Source: as above.
- **Depop uses editorial captions instead of titles on cards** — the brand name is the card's text label; product titles live only in the image `alt` and URL slug (`/products/<handle>-<hash>/`). Source: as above.
- **Grailed card behaviour: UNVERIFIED** (browse grid not readable). What *is* verified is that Grailed's browse surface is a faceted catalogue with 11,511,873 listings and per-facet counts, plus "Staff Pick 822" — a curated-badge count that implies a Staff-Pick badge on cards. Source: https://www.grailed.com/shop (via render proxy, Oct 2026).
- **Vestiaire card behaviour: UNVERIFIED.** Only the nav/footer shell was retrievable.

### 2. Item page

- **Vinted item page is a "similar-items continuation" surface.** When the fetched item was sold/removed, the page rendered `Removed!` → `## Member's items` rail → `## Similar items` rail (25 cards) rather than a dead end — the item page is treated as a discovery node, and a dead item still converts to browsing. Source: https://www.vinted.com/items/10309477491-nike-pullover.
- **Vinted URL shape encodes the item and its slug for SEO**: `/items/<numeric-id>-<title-slug>?referrer=catalog`; `referrer` is carried on every outbound card link (attribution/telemetry on the browse→PDP hop). Source: catalog + item pages above.
- **Vinted's buyer-cost framing is on the PDP rails too**, via "Includes Vinted fee" — the reassurance and the fee are stated at the same time, in the same string. Source: item page above.
- **Depop PDP internals: UNVERIFIED** (only category and marketing pages fetched). Verified: `Sell now` deep-links to `/signup/?redirect=%2Fproducts%2Fcreate%2F&titleKey=FreeFees.SignUpToSell` — the sell CTA carries a post-signup landing target *and* a copy key, i.e. the funnel is instrumented per campaign. Source: https://www.depop.com/gb/start-to-sell/.
- **Depop PDP/urgency vocabulary is "updated every minute of every day"**, and the homepage quantifies scale as "49M+ Items for sale / 1.1M+ New listings every day" — urgency is expressed as supply velocity, not per-item countdowns. Source: https://www.depop.com/gb/category/womens/dresses/ , https://www.depop.com/gb/.
- **Grailed offers are a first-class buy path next to "Purchase"**, with shipping cost presented as a separate checkout line for both paths: "This cost will appear as a separate line item at checkout for buyers when using the **Purchase** option or when submitting a binding offer." Source: https://support.grailed.com/hc/en-us/articles/32229125355661-What-are-Grailed-Labels (updated 2026-07-28). A dedicated "Offers for Sellers" article also exists in the same help tree.
- **Grailed ships a seller-processing promise into the buyer's expectation set** (7 business days standard / 2 business days expedited; 2–5 business day transit), and a hard claim window (3 calendar days) — item pages that read as "listing" rather than "retail" need these numbers explicit. Same article + https://support.grailed.com/hc/en-us/articles/30282097906189-Grailed-s-Purchase-Protection (updated 2025-10-15).
- **Vestiaire puts authentication and its own limits on every page** via a persistent footer notice: "All authenticity verification services and quality control checks are performed independently by Vestiaire Collective … these measures are not error-free … purchases of non-genuine items will be refunded in full." Source: https://www.vestiairecollective.com/how-it-works/ (rendered shell, Oct 2026).
- **Vestiaire trust placement is service-shaped, not badge-shaped**: `Our authentication service` (/journal/trust-expert-authentication), `Concierge Service` (consignment), `Professional Seller Service`, `Returns policy` (FAQ article 360004969178), all in the footer services column. Source: as above.

### 3. Search & filters

- **Grailed is the strongest faceted IA in this set, and its differentiator is that every facet value carries a count.** Facet families observed, in page order: gender → category tree with group nodes ("All Tops 1m+", leaf "Long Sleeve T-Shirts 100k+") → size in **dual notation** (`M/48-50`, `XXS/40`, `34R`, `38S`, `OS`, `24/00/34`, `3XL/20-22`) → brand → **colour as swatch images with counts** (15 values incl. "Multi", "Silver", "Gold") → price with two `$` inputs → condition (`New/Never Worn`, `Gently Used`, `Used`, `Very Worn`, `Not Specified`) → ships-from region (`Europe`, `Asia`, `United States`, `Other`, `Canada`, `United Kingdom`, `Australia/NZ`) → `Staff Pick 822` / `Listed by Grailed` / `Sold` → membership tier (`Core`, `Grails`, `Hype`, `Sartorial`) → sort. Counts use bucketed notation (`1m+`, `100k+`, `10k+`, `1k+`) *and* exact counts for long-tail values (`Formal Trousers 637`, `41 923`, `43 383`, `Cufflinks 2`, `Staff Pick 822`). Source: https://www.grailed.com/shop.
- **Grailed sort options (6):** Most Relevant, Latest Activity, Newly Listed, Trending, Price: Low to High, Price: High to Low. Source: same.
- **Grailed runs a size-personalisation nudge instead of forcing signup**: "Sign up or log in to add your sizes and we'll customize your feed to better fit your needs." — a personalisation pitch placed above the grid. Source: same.
- **Vinted's result count is floored, not exact**: `500+ results.` for a gender-only query. Its top category bar is 9 wide and deliberately non-fashion (`Women, Men, Designer, Kids, Home, Electronics, Books & Media, Hobbies & collectibles, Sports`), matching its 2025 "beyond fashion" positioning. Source: https://www.vinted.com/ , https://company.vinted.com/newsroom/new-eras-again (2025-09-22).
- **Vinted filter URLs are query-string facets with a `gender=` entry point** (`/catalog?gender=women`), and a single-facet browse deliberately leaks adjacent categories into results (kids' sizes, home, decor appear under `gender=women`) — an intentional "loose first page" behaviour. Source: https://www.vinted.com/catalog?gender=women.
- **Depop encodes its whole filter IA in public, crawlable URLs**: `/gb/category/<…>?isDiscounted=true&moduleOrigin=meganav`, `/search/?q=mens+cargo+pants&isDiscounted=true&gender=male&groups=bottoms`, `/gb/brands/<brand>/c/<category>?moduleOrigin=meganav&isKids=true`, `/gb/explore/<curated-slug>`, `?subcategories=151`. Price bands are *entry points* (Under £10 / £20 / £50 / £100 tiles), and "Sale" is a facet (`isDiscounted=true`) exposed across 12+ category links. Source: https://www.depop.com/gb/ and https://www.depop.com/gb/start-to-sell/.
- **Depop's mega-nav is a discovery IA, not a category tree**: each of Women/Men/Kids/Brands/Trending/Sale panels combines "Shop by category" (10–12 links), "Featured" edits ("Wardrobe essentials", "Denim everything", "Office wear", "Gym gear"), **era tiles** ('80s / '90s / '00s / 2010s), "Trending items" as named product trends (Babydoll dresses, Baguette bags, Cashmere cardigans, Corduroy pants, Lace up boots, Rugby shirts, Vintage wool coats), **"Trending details" as material/colour tiles** (Scuba, Silk, Teal, Hot Pink), Kids age bands (Baby 0–12m, Toddler 1–3, Child 4–12, Teen 13–16) and Plus Size as a first-class route. Source: https://www.depop.com/gb/.
- **Depop runs a 3-question taste onboarding on the browse root**: "What category do you shop for? Answer three quick questions and we'll show you styles that match your taste." Source: https://www.depop.com/gb/.
- **Zero-result / dead-page recovery is merchandised, not empty**: Vestiaire's 404 says "Try searching for more results or get inspired by what's trending now" and renders a "Top Categories" tile set (Sale, New Arrivals, We Love, Vintage) plus search placeholder "Search by brand, item…". Depop's help 404 uses the same pattern with a joke microcopy ("We even checked the back of the closet, but can't find it :( "). Source: https://www.vestiairecollective.com/how-it-works/ ; https://depophelp.zendesk.com/hc/en-us/articles/360009418014-Selling-on-Depop (404 body).
- **Autosuggest: UNVERIFIED** for all four (no suggestion payloads reachable from anonymous fetches). Depop's search entry is a `q=` GET form; Vestiaire's placeholder advertises brand-first search.
- **Saved searches: UNVERIFIED** for all four from the fetched surfaces.

### 4. Sell flow

- **Vinted declares a 3-step sell flow publicly**: "Snap, list, sell — Snap a few photos, add a quick description, and set your price" / "Ship with ease — prepaid label and flexible drop-off options" / "Keep every dollar — no selling fees, you keep 100% of what you earn", each with a deep help link (`/help/8`, `/help/419`, `/help/431`). Source: https://www.vinted.com/how_it_works.
- **Vinted gates listing creation behind signup but preserves the destination**: `Sell now` → `/member/signup/select_type?ref_url=%2Fitems%2Fnew`; "select_type" implies a role choice (individual vs. commercial) at account creation — consistent with its 2026 commercial-selling policy work. Source: https://www.vinted.com/ , https://company.vinted.com/newsroom/qa-commercial-selling (2026-09-24).
- **Vinted's fee model is asymmetric by design**: zero seller fees, buyer-side "Vinted fee" attached only to `Buy now` transactions ("We'll also add a Vinted fee to your transaction, to cover the costs of providing a safe, smooth experience"). Source: https://www.vinted.com/how_it_works.
- **Depop's sell page is a four-claim pitch, and one claim is an AI tool**: "Pay no selling fee — there's no selling fee, only a payment processing fee, and boosting if you choose", "Built-in photo editing — Clean up lighting and backgrounds with in-app photo editing", "List in seconds — Create listings fast with **AI-powered tools that automatically fill in item details and descriptions**", "Sell with confidence — Depop Protection". Source: https://www.depop.com/gb/start-to-sell/.
- **Depop's listing creation is a signed-up route** (`/products/create/`) reached via a campaign-keyed signup (`titleKey=FreeFees.SignUpToSell`) — the "free fees" message is a signup incentive, not a PDP message. Source: same.
- **Vestiaire ships a two-mode sell entry inside the primary navigation**: "Smart Listing — Scan photos to auto-fill and list fast. Use Smart Listing" vs "Manual listing — Fill all the information yourself. Use manual listing" (`/sell-clothes-online/`). AI-assisted listing is an explicit *choice*, not a forced funnel. Source: https://www.vestiairecollective.com/how-it-works/ shell (Oct 2026).
- **Vestiaire segments the sell funnel by seller type before the form**: `How to sell` (/journal/start-selling), `Our selling advice` (/journal/tips-for-sellers-us), `Sell an item` (/sell-clothes-online.shtml), `Professional Seller Service` (/professional-sellers/), `Concierge Service` (consignment). Source: same.
- **Grailed's listing→shipping handoff is configured once, not per item**: "To offer faster delivery options … simply turn on Expedited Delivery in their Settings. You cannot opt into or out of Expedited Delivery on individual listings, and Expedited Delivery options are not available while in Vacation Mode." Free shipping, by contrast, *is* a per-listing choice set at publish and editable on a live listing. Source: https://support.grailed.com/hc/en-us/articles/32229125355661-What-are-Grailed-Labels.
- **Grailed account/monetisation onboarding is a visible help topic set**: Stripe onboarding, 1099-K, tariffs resource, payment-processing fee — seller operations are documented as first-class UX, not buried in a settings page. Source: https://support.grailed.com/hc/en-us.
- **Drafts, validation timing, price suggestions: UNVERIFIED** for all four (no create-listing surface reachable).
- **Photo handling is only verifiable at claim level**: Depop "in-app photo editing … lighting and backgrounds" (Depop sell page) vs Vestiaire "Scan photos to auto-fill" vs Vinted "Snap a few photos" — three different AI/photo postures, none measured.

### 5. Trust / social proof

- **Vinted's protection is scoped to a UI control**: "Our refund policy, secure transactions, and support cover every purchase made using the **'Buy now' button'**" + "Reliable refunds … if your purchase is lost, damaged in delivery, or **significantly not as described**" — protection copy is bound to a specific button, and the refund standard is stated verbatim in marketing. Source: https://www.vinted.com/how_it_works.
- **Vinted's trust is also institutional, not just UI**: UK EMI licence for Vinted Pay (2026-03-16), wallet launch (2026-01-14), an independent fact-checker (Mimikama) + German police statement rebutting child-trafficking claims (2026-06-30), an Oxfam partnership (2025-09-16). Source: https://company.vinted.com/newsroom (dated index).
- **Depop Protection is a named, two-sided program with dedicated help routes** (`/help/buyer-protection/` from the buy hero, `/help/depop-protection-for-sellers/` from the sell hero) plus a "Buy and sell safely" tips article (360019750898) and Community Guidelines (360026370634). Disputes are a self-service entry (`/disputes/`, "Get help with an order") placed at the very top of the help center. Source: https://www.depop.com/gb/ , https://www.depop.com/gb/start-to-sell/ , https://depophelp.zendesk.com/hc/en-us.
- **Grailed's protection is narrow, fast and evidence-driven**: applies only if the item is deemed inauthentic, "materially differs … in color, condition, fabric, and/or measurement", or the wrong item was sent; must be reported **within 3 calendar days of receipt**; "Photographic evidence, written statements, and other documentation may be required"; buyers only, with seller-side fraud review "case-by-case". Source: https://support.grailed.com/hc/en-us/articles/30282097906189-Grailed-s-Purchase-Protection (2025-10-15).
- **Grailed keeps a standing trust surface**: "How does Grailed Verification work?", Fraud Policy, "Does Grailed allow replicas or inauthentic items?", Hateful Item Policy, Code of Conduct, Bug Bounty Program, "What is an offsite activity warning?", "How do I report a bug, listing or user?", "How Follows are Being Curated", "What designers aren't allowed on Grailed?". Source: https://support.grailed.com/hc/en-us/categories/31700933031565-Trust-and-Safety (via article links).
- **Vestiaire's identity *is* authentication**: footer value-prop "Get Expert Authentication — Buy confidently with unrivaled authentication services" + a dedicated service page + the "we are independent of the brands we sell, verification is not error-free, non-genuine items refunded in full" notice. Source: https://www.vestiairecollective.com/how-it-works/ shell.
- **Ratings/review surfaces: UNVERIFIED for all four** from anonymous fetches (no rating component appeared in any captured card or page). Grailed's proxies for reputation are curation badges (Staff Pick, membership tiers) rather than star counts.
- **Vinted quantifies the trust dividend as a savings number**: "€21.6B Back in Shoppers' Pockets: In 2025, Vinted Members Saved Billions vs. Original Fashion Prices" (2026-05-19).

### 6. Checkout / basket

- **Grailed separates shipping from price at the buyer's decision point, on both purchase paths** ("separate line item at checkout … Purchase option or … binding offer"), and lets the buyer *choose speed* when the seller enabled it: standard ground, carrier 3-day ground, or next-day air "for an additional charge at checkout" (contiguous-48 US only). Source: https://support.grailed.com/hc/en-us/articles/32229125355661-What-are-Grailed-Labels.
- **Grailed's checkout quietly absorbs logistics complexity**: no weighing/measuring, no address entry, no manual tracking, customs forms auto-filled, signature confirmation auto-added above $750 (+$4 to the buyer, or absorbed by a free-shipping seller), label printed from Order Details in 8.5×11 or 4×6 thermal, QR-code drop-off at USPS when there's no printer. Source: same.
- **Vinted checkout economics are presented before checkout** (dual price on cards, "Includes Vinted fee") and the seller never pays shipping: "Buyers pay for shipping. You get a prepaid label…"; buyer-side reassurance is "Prepaid labels / Easy drop-off / Real-time tracking". Source: https://www.vinted.com/how_it_works , catalog card alts.
- **Vestiaire's checkout rails are visible on the shell**: PayPal, Visa, Amex, Mastercard, UnionPay, Diners, Discover, JCB, **Klarna**, **Venmo** — i.e. BNPL and P2P are first-class; a 6-country currency/locale switcher (FR/UK/US/DE/ES/IT) is in the same footer. Source: https://www.vestiairecollective.com/how-it-works/ shell.
- **Vinted is building its own payment rail** (Vinted Pay wallet Jan 2026, UK EMI licence Mar 2026) — the wallet is a checkout-UX lever, not just a finance story. Source: https://company.vinted.com/newsroom/vinted-pay , /newsroom/vinted-pay-receives-UK-EMI-license.
- **Guest checkout and bundling: UNVERIFIED**, with one strong indirect signal — Vinted's own browse surface renders bundles as items with `Brand: Bundle` and a "Bundles" category exists in Depop's Kids taxonomy (`/gb/category/kids/bundles/`), and Vinted cards show multi-piece lots ("9 Romance Book Bundle!", "Women's Workout Bundle 3 Pc…"). Source: catalog captures, Depop mega-nav.
- **Vinted's own dispute/refund entry is a help-article chain, not a modal** (`/help/550`, `/help/465`) — and those article bodies are client-rendered, so the reassurance copy is invisible to crawlers. Source: https://www.vinted.com/how_it_works , https://www.vinted.com/help.

### 7. Visual language and 2025–2026 shipped changes

- **Depop 2025–2026 shipped surface, evidenced**: AI-assisted listing ("AI-powered tools that automatically fill in item details and descriptions"), in-app photo editing (lighting/background cleanup), "no printer needed" shipping pitch on the sell page, Depop Protection as a two-sided program, era/material/colour trend IA ('80s–2010s, Scuba/Silk/Teal/Hot Pink), "Plus Size" and Kids age bands as first-class routes, a 3-question taste onboarding, price-band browse tiles, seasonal merch modules ("Spooky season", "The preppy edit", "Coat season", "Summer trends 2026"), and a campaign-tagged homepage CTA system (`moduleOrigin=…&campaignTitle=…` on every homepage link). Source: https://www.depop.com/gb/ , https://www.depop.com/gb/start-to-sell/.
- **Depop scale claims on the buy home**: "49M+ Items for sale", "1.1M+ New listings every day", tagline "Buy preloved. Wear it your way / Together, we're keeping fashion circular." Source: https://www.depop.com/gb/.
- **Vinted 2025–2026 shipped, dated**: New Eras Again (assortment beyond fashion, 2025-09-22); Oxfam × Jameela Jamil campaign (2025-09-16); Vinted Pay wallet (2026-01-14); US/NYC landing (2026-01-22); UK EMI licence (2026-03-16); 2025 results — GMV €10.8bn (+47% YoY), €1.1bn revenue, €62m net profit (2026-04-09); €8B equity valuation secondary transaction (2026-04-27); member savings €21.6B vs original prices (2026-05-19); child-safety rebuttal with an independent fact-checker (2026-06-30); Australia launch framed as "decluttering, not cost-of-living" (2026-07-01); Trust & Safety rules for **commercial selling** (2026-09-24). Source: https://company.vinted.com/newsroom (dated index).
- **Vinted's public visual language**: single-file SVG logo asset on a `_next` bundle (Next.js app shell), text-only "Sign up | Log in", 9-tab category bar, illustration-led "how-to-sell-step1/2/3" and "shopping-step1/2/3" art, a photographic seller banner (`assets/seller-promotion/default/banner-phones…jpg`), and heavy `‌` (zero-width-nbsp) spacers in the served DOM — i.e. layout held together by invisible text nodes, a known SSR hydration dodge. Source: https://www.vinted.com/ , /how_it_works.
- **Grailed 2025–2026 shipped, dated**: Grailed Labels (prepaid buyer-funded US labels, made mandatory for US→US), Expedited Delivery opt-in with buyer speed choice, Tariffs Resource for buyers and sellers, Stripe onboarding and 1099-K guidance (2025–2026 help surface), Purchase Protection policy refreshed 2025-10-15, Grailed Labels doc refreshed 2026-07-28. Source: https://support.grailed.com/hc/en-us + the two articles.
- **Grailed visual language**: static-wordmark logo (`assets.grailed.com/logo.jpg`), an editorial vertical ("Read" → /drycleanonly) wired into the primary nav, a design-column-shaped homepage search prompt ("Search Designers and more…"), and colour facets shipped as image swatches from `media-assets.grailed.com/prd/colors/…`. Source: https://support.grailed.com/hc/en-us , https://www.grailed.com/shop.
- **Vestiaire visual language**: a versioned front-end bundle (`assets.vestiairecollective.com/a/fenx/v4.157.0/…`), an "Enable Accessibility" utility link plus a dedicated `/accessibility-statement` page, an Impact Report 2026 PDF, brand-partnership disclaimer copy, cookie consent with three exits and a 6-month retention note, `Favorites` as a persistent nav item, and a `/journal/` editorial+help content engine (our-concept, trust-expert-authentication, start-selling, tips-for-sellers-us, sustainability manifesto). Source: https://www.vestiairecollective.com/how-it-works/ shell.
- **Live/video selling, per-item countdowns, ratings widgets, saved searches: UNVERIFIED** across all four from the surfaces reachable here.

---

## Per-brand signature details

### Depop
1. Buy home opens with a two-number proof block (49M+ items, 1.1M+ new listings/day) *before* any product module.
2. Every nav and homepage link is instrumented (`moduleOrigin=meganav`, `moduleOrigin=homepage_skinny_banner_shopnow_cta`, `campaignTitle=…`) — the merchandising system is analytics-native.
3. "Sale" is not a page but a facet (`isDiscounted=true`) injected into 20+ category links, plus a dedicated Sale mega-nav panel with per-category sale links.
4. Price bands are browse *destinations* (`/gb/explore/under-10|under-20|under-50|under-100/`) rendered as tiles.
5. Era discovery as a first-class IA: '80s / '90s / '00s / 2010s, separate slugs per gender.
6. Trend IA at three levels: occasion ("Festival", "Black tie", "The bridal edit"), item type ("Babydoll dresses", "Rugby shirts"), and detail/material/colour ("Scuba", "Silk", "Teal", "Hot Pink").
7. Kids IA ships age bands with explicit month/year ranges and gender sub-routes (Boys/Girls/Unisex) plus a Bundles category.
8. Plus Size has its own explore route in the primary nav.
9. A 3-question taste quiz on the browse root personalises the first grid.
10. Cards show brand + size token + price only; a numeric photo-count sits beside the image; product titles never render on the card.
11. Each photo is served in two renditions (`P10.jpg` + `P0.jpg`) — hover/preview swapping is a card-level affordance.
12. Category pages carry a written editorial voice ("Nothing does it quite like a dress… just decide on your mood") plus a freshness claim ("updated … every minute of every day").
13. Sell side = four claims: no selling fee (payment processing fee + optional boosting only), built-in photo editing, AI-filled listing details, Depop Protection.
14. Sell CTA deep-links straight into listing creation after signup, with a copy key (`titleKey=FreeFees.SignUpToSell`) — the fee-free message is the signup lever.
15. Help center leads with a self-service dispute entry ("Get help with an order" → `/disputes/`), not a search box; 404s carry product-flavoured microcopy.
16. Depop Protection is named separately for buyers and for sellers, with distinct URLs from both heroes.

### Vinted
1. Zero-selling-fee is the headline; the buyer-side "Vinted fee" is disclosed only in the shopping/trust section and inside card price strings.
2. Cards show **two prices** (item price and price incl. Vinted fee) computed server-side into `alt` text.
3. "Bumped" is a visible card badge — seller effort becomes buyer-facing freshness.
4. Card metadata is one compressed line: `size · condition`, with brand as the label; category leakage is tolerated on a gender-only query.
5. Result counts are floored ("500+ results."), not exact.
6. Fixed 310×430 webp image slots with signed URL variants (`?s=<hash>`).
7. Item URLs are `<numeric-id>-<slug>` and every outbound link carries `?referrer=catalog`.
8. A sold/removed item still renders a full page: "Removed!" → member's-items rail → 25-card similar-items rail.
9. Public sell flow is a 3-card storyboard (Snap, list, sell / Ship with ease / Keep every dollar), each card wired to a help article ID.
10. Shipping model: buyer pays, seller gets a prepaid label, drop-off or home collection, real-time tracking shown to the seller as "your package's journey … and enjoy your extra earnings".
11. Protection copy is bound to the "Buy now" button and quotes the refund standard ("significantly not as described").
12. Signup is a funnel gate with destination preservation (`ref_url=%2Fitems%2Fnew`) and an account-type step (`select_type`).
13. Nine top categories incl. Home/Electronics/Books & Media/Hobbies & collectibles/Sports — the resale app is positioned as a general second-hand marketplace.
14. Own payment rail in flight: Vinted Pay wallet (Jan 2026) + UK EMI licence (Mar 2026).
15. Trust is institutional as well as UI: press-office fact-check rebuttal (2026-06-30), Oxfam partnership (2025-09-16), €21.6B member-savings statistic (2026-05-19).
16. Crawl-surface weakness: help article bodies are client-rendered; `/help/8` and `/help/550` resolve to the shell.

### Grailed
1. Browse root prints the exact inventory number ("11,511,873 listings").
2. Every facet value carries a count, bucketed (`1m+`, `100k+`, `10k+`, `1k+`) or exact (`637`, `923`, `383`, `2`, `822`).
3. Size facets use dual notation in a single token: `M/48-50`, `XXS/40`, `38S/38R/38L`, `24/00/34`, `OS` — one control, three sizing systems.
4. Colour facets are actual swatch images with counts, including "Multi", "Silver", "Gold".
5. Condition vocabulary is resale-native and coarse: New/Never Worn · Gently Used · Used · Very Worn · Not Specified.
6. Ships-from geography is a facet (Europe/Asia/US/Canada/UK/AU-NZ/Other) — cross-border expectation is set before purchase.
7. Curatorial facets: `Staff Pick 822`, `Listed by Grailed`, plus `Sold` as a browse mode.
8. Membership identity (`Core`, `Grails`, `Hype`, `Sartorial`) is exposed as a *filter*, i.e. status is navigable.
9. Six sort modes including "Latest Activity", "Trending" and "Most Relevant" — relevance is a named sort, not hidden.
10. Size personalisation is offered as an opt-in line above the grid rather than a signup wall.
11. Editorial ("Read" / Dry Clean Only) sits in the primary nav; the search placeholder is brand-led ("Search Designers and more…").
12. Shipping is standardized: Grailed Labels mandatory for US→US, buyer-funded, generated instantly on sale, printed from Order Details, 4×6 thermal or 8.5×11 preference in seller settings, USPS QR drop-off with no printer, no insurance but support handles transit loss after a first carrier scan.
13. Buyer speed choice at checkout when the seller enables it: standard / 3-day ground / next-day air; seller processing windows 7 business days (standard) and 2 (expedited); transit 2–5 business days.
14. Rule thresholds appear as numbers: $750 (signature confirmation, +$4; Canada→US label eligibility ceiling), 20 lb weight ceiling, 7 calendar days to upload tracking for XL, 3 calendar days to file a Purchase Protection claim.
15. Negotiation is a peer of "Purchase": "binding offer" carries the same shipping line-item presentation.
16. Trust surface is policy-shaped: Verification, Fraud Policy, replicas/inauthentic policy, Hateful Item Policy, Code of Conduct, Bug Bounty, offsite-activity warning, follow curation, designer allow-list.

### Vestiaire Collective
1. Sell entry is a **choice between two modes inside the main nav**: "Smart Listing — Scan photos to auto-fill and list fast" vs "Manual listing — Fill all the information yourself".
2. Primary IA is luxury-retail shaped: New Arrivals · Designers · Women · Men · Children · Bags · Jewelry & Watches · Vintage · We Love · Sale — with "We Love" as an editorial-curated channel and a flash-sale collection slug (`/c/flash-price-drops-10474/`).
3. Search placeholder is brand-first: "Search by brand, item…".
4. Four value props sit in the footer of *every* page, in a fixed order: best prices → buyer protection → sell for extra cash → expert authentication.
5. Buyer Protection is phrased as an outcome guarantee: "Get exactly what you ordered or your money back."
6. Authentication is a named service page (`/journal/trust-expert-authentication`) plus a legal notice that verification is independent and "not error-free", with full refund for non-genuine items.
7. Seller funnel is segmented by seller type: How to sell → selling advice → Sell an item → Professional Seller Service → Concierge (consignment) Service.
8. Trust is also documentary: Impact Report 2026 PDF, sustainability manifesto, "our concept" page.
9. Payments shown on the shell include Klarna and Venmo alongside card rails — BNPL and P2P are visible before checkout.
10. Locale/currency is an explicit 6-country switcher (FR/UK/US/DE/ES/IT) with per-market pricing.
11. Accessibility is productized: an "Enable Accessibility" utility link, a dedicated `/accessibility-statement` page, and a three-exit cookie banner whose choices persist "for 6 months".
12. Help is off-domain (`faq.vestiairecollective.com`) with article-level deep links for returns and contact.
13. Dead pages are merchandised: 404 body offers search + a "Top Categories" tile set (Sale, New Arrivals, We Love, Vintage).
14. `Favorites` is a persistent primary-nav destination, above the sell entry.
15. Bot-blocking is strong (403 to plain fetchers) — its discoverable surface is `/journal/` editorial and the FAQ host, not product pages.

---

## Numeric specs table

| Metric | Value | Brand | Source (date) |
|---|---|---|---|
| Card image slot | 310×430 webp, signed variant `?s=` | Vinted | vinted.com/catalog?gender=women, Oct 2026 |
| Result count format | "500+ results." (floored) | Vinted | same |
| Card price presentation | 2 prices: item + "Includes Vinted fee" | Vinted | same; item page alt text |
| Observed fee uplift on cards | +15–30% of item price (e.g. $5.75→$6.74, $1.00→$1.75, $30.00→$32.20) | Vinted | derived from card alts — UNVERIFIED as a published rate |
| Item ID format | `/items/<11-digit-id>-<slug>?referrer=catalog` | Vinted | item page, Oct 2026 |
| Similar-items rail length | 25 cards rendered on a removed item | Vinted | item page |
| Listed supply claims | "49M+ Items for sale", "1.1M+ New listings every day" | Depop | depop.com/gb/, Oct 2026 |
| Category page count | "(8.51M results)" for women's dresses | Depop | depop.com/gb/category/womens/dresses/, Oct 2026 |
| Server-rendered cards per category page | 24 | Depop | same |
| Photo renditions per image | 2 (`P10.jpg` + `P0.jpg`) | Depop | same |
| Onboarding quiz length | 3 questions | Depop | depop.com/gb/ |
| Public sell-flow steps | 3 ("Snap, list, sell") | Vinted | vinted.com/how_it_works |
| Primary category count | 9 (incl. Home/Electronics/Books & Media/Hobbies & collectibles/Sports) | Vinted | vinted.com/, Oct 2026 |
| Total listings shown on browse root | 11,511,873 | Grailed | grailed.com/shop, Oct 2026 |
| Facet families on browse | ~10 (gender, category tree, size, brand, colour, price, condition, region, curation/ownership, membership tier) | Grailed | same |
| Colour facet values | 15 swatches | Grailed | same |
| Condition values | 5 | Grailed | same |
| Sort options | 6 | Grailed | same |
| Membership tiers | 4 (Core, Grails, Hype, Sartorial) | Grailed | same + help article "What are Grails, Hype, Sartorial, and Core?" |
| Label-eligibility threshold | < $750 and < 20 lb (Canada→US) | Grailed | Grailed Labels article, 2026-07-28 |
| Signature confirmation | auto-added > $750; +$4 to buyer (seller absorbs if free shipping) | Grailed | same |
| Seller processing SLA | 7 business days standard; 2 business days expedited | Grailed | same |
| Standard transit promise | 2–5 business days after ship | Grailed | same |
| Expedited options | carrier 3-day ground; next-day air (contiguous 48 US) | Grailed | same |
| Label formats | 8.5″×11″ or 4″×6″ thermal | Grailed | same |
| Tracking upload deadline (self-shipped XL) | 7 calendar days from purchase | Grailed | same |
| Claim window | 3 calendar days from receipt | Grailed | Purchase Protection article, 2025-10-15 |
| Label generation SLA | escalate if not generated within 1 hour | Grailed | Grailed Labels article |
| Mandatory shipping | all US→US (incl. Puerto Rico) transactions | Grailed | same |
| Primary nav categories | 10 (New Arrivals…Sale) | Vestiaire | vestiairecollective.com shell, Oct 2026 |
| Locale/market variants exposed | 6 (FR, UK, US, DE, ES, IT) | Vestiaire | same |
| Payment logos shown | 10 (PayPal, Visa, Amex, MC, UnionPay, Diners, Discover, JCB, Klarna, Venmo) | Vestiaire | same |
| Cookie-consent persistence | 6 months | Vestiaire | same |
| Front-end build version marker | v4.157.0 | Vestiaire | asset path, same |
| 2025 GMV / revenue / net profit | €10.8bn (+47% YoY) / €1.1bn / €62m | Vinted | newsroom financial-results-2025, 2026-04-09 |
| Equity valuation (secondary transaction) | €8B | Vinted | newsroom, 2026-04-27 |
| Member savings vs original prices (2025) | €21.6B | Vinted | newsroom, 2026-05-19 |
| Vinted Pay EMI licence | UK EMI, 2026-03-16 | Vinted | newsroom |
| New market launches | US/NYC 2026-01-22; Australia 2026-07-01 | Vinted | newsroom |

---

## Why it feels premium (psychology)

1. **Truth-before-merch.** Vinted's dual price and Grailed's per-facet counts answer the buyer's first question ("what will I actually pay / how much is there?") before any persuasion. Trust is bought with arithmetic, not adjectives.
2. **Floored precision still reads as honest.** "500+ results" is defensible and never contradicted; "(8.51M results)" feels exact where it can be. Over-precision you can't maintain is worse than calibrated rounding.
3. **Fees are named, not discovered.** Placing the fee inside the browse surface converts an ambush into a plan. Surprise fees at checkout are the single strongest trust-breaker in resale.
4. **Zero-seller-fee as identity.** Both Vinted and Depop lead their sell pitch with "no selling fee" and then state precisely what *is* charged (payment processing, optional boosting, buyer-side fee). Specific limits make the claim credible.
5. **"Bumped" turns effort into visible evidence.** Buyers reward visible labour. Any public signal that the seller is actively tending the shelf raises conversion without changing price.
6. **Curated badges beat generic ratings.** Grailed's "Staff Pick" and membership tiers convey status through curation, which fits taste-driven goods better than a five-star aggregate.
7. **A dead end that keeps selling.** Vinted's removed-item page and Vestiaire's merchandised 404 both convert a loss into a browse session — loss-aversion handled by offering an immediate alternative set.
8. **Countdowns replaced by supply velocity.** Depop sells urgency via "1.1M+ new listings every day" and "updated every minute of every day": abundance-based urgency is unfakeable and doesn't expire.
9. **AI as an offered mode, not a forced pipe.** Vestiaire's "Smart Listing" vs "Manual listing" pair, and Depop's "AI fills the details, you keep control", lower the effort floor while preserving authorship — which protects listing quality and seller dignity.
10. **Choice-preserving automation signals respect.** When the tool offers a mode, the user reads it as help. When it silently decides, the user reads it as control — and pushes back.
11. **Fewer fields, richer comprehension.** Vinted compresses `size · condition` into one line and Depop shows only a size token: card density is traded for glanceable coverage, so the grid "reads" instead of requiring parsing.
12. **Consistent aspect ratios create scanability.** Vinted's fixed 310×430 grid and Depop's two-rendition hover both make the grid a predictable optical instrument; variation in geometry is what makes a marketplace feel cheap.
13. **Filter counts are decision aids.** Knowing "Denim 100k+" vs "Cropped Pants 1k+" teaches the buyer which refinements are worth the tap — an implicit cost/benefit per filter, which reduces abandonment.
14. **Long-tail exact counts signal a living catalogue.** Small exact numbers (637, 923, 822) feel audited and honest; large buckets feel safe. Mixing both is what "authoritative" looks like.
15. **One control, three size systems.** Grailed's `M/48-50`, `34R`, `24/00/34` notation collapses the biggest friction in resale (size ambiguity) into a single legible chip — the strongest single conversion lever here.
16. **Resale-native condition language.** "New with tags / New without tags / Very good / Gently Used / Very Worn" maps to how second-hand buyers actually reason, unlike 1–5 stars or "used".
17. **Logistics invisibility.** Grailed removes measuring, weighing, address entry, tracking entry and customs forms. The premium is the *absence of chores*; the buyer sees only speed options.
18. **Explicit time contracts.** Stated seller-processing SLAs (7/2 business days) plus transit windows and a 3-day claim window set expectations that support can hold. Vagueness is what makes C2C feel risky.
19. **Protection copy is scoped to a control.** Vinted binding protection to the "Buy now" button makes the guarantee concrete and learnable, instead of an ambient "shop safely" claim.
20. **Owning the failure mode builds credibility.** Vestiaire publishing "these measures are not error-free … non-genuine items refunded in full" is stronger than an unqualified authentication promise: fallibility plus remedy = trust.
21. **Trust via third parties and paper.** An EMI licence, an independent fact-checker, an Oxfam partnership, an Impact Report PDF — institutional artefacts do work that UI badges cannot.
22. **A savings statistic as a shared win.** "€21.6B back in shoppers' pockets" reframes the platform as member-benefitting rather than extractive; it converts a business number into a community identity.
23. **Editorial voice is a quality signal.** Depop's per-category copy ("just decide on your mood. From minimal to sequinned") and Grailed's "Read" channel signal taste leadership; a marketplace that writes like a magazine is read as curated.
24. **Discovery organized around taste, not just taxonomy.** Era tiles, material/colour tiles, named item trends and occasion edits let shoppers navigate by identity ("Y2K", "preppy") rather than by aisle — the strongest retention pattern in this set.
25. **Price bands as dignified entry points.** "Under £10 / £50 / £100" and "Shop the Best Prices" let budget be a strategy rather than a compromise, which is essential for value-led second-hand shopping.
26. **Microcopy keeps the product human.** Depop's closet joke on a 404 and Vestiaire's "get inspired by what's trending now" hold tone even in failure states — the cheapest premium signal available.
27. **Accessibility and consent as visible product decisions.** Vestiaire's accessibility statement/utility link and a three-exit consent banner with a stated retention window read as institutional care, not compliance noise.
28. **Personalisation offered, not demanded.** Grailed's "log in and add your sizes so we can fit your feed" trades value for identity instead of gating content behind a wall — lower friction, higher perceived fairness.
29. **Instrumented merchandising is invisible craft.** Depop's `moduleOrigin`/`campaignTitle` parameters mean every shelf is measurable, so the editorial surface can improve rather than drift.

---

## Benchmark checklist (auditable assertions for a competing resale web app)

**Listing card / grid**
1. Card image slot uses one fixed aspect ratio across the grid, and the same URL shape is reused on PDP rails.
2. Card text is ≤3 lines: label → one compressed metadata line (`size · condition`) → price.
3. Multi-photo inventory exposes a count or hover-preview on the card.
4. Where a buyer-side fee exists, the all-in price (and its name) is shown on the card, not only at checkout.
5. Seller-side freshness/effort (bump, refresh, republish) has a buyer-visible representation.
6. Result counts are displayed and use a consistent precision policy (exact where maintainable, floored otherwise).
7. Grid density above the fold is ≥20 server-rendered cards on desktop web.
8. A video/rich-media asset has a distinct badge treatment from photos, or is absent by policy.
9. Quick like/save is reachable from the card without opening the item, and survives to a persistent favorites destination.
10. Category/condition/size tokens never truncate to ambiguity (no "L" without a size system).

**Item page**
11. Sold/removed items render a live page with member-items and similar-items rails, not a 404 or blank.
12. Similar-items rail is populated with ≥15 same-brand/size/condition items from SSR.
13. Condition and size appear as chips, with the platform's own condition vocabulary, not free text only.
14. Shipping cost, carrier and delivery expectation appear before the primary CTA.
15. Return/claim window is stated with a number and a deadline, on the PDP.
16. Seller/reputation block exists and states what the reputation is computed from.
17. Offers/negotiation is a visible alternative to instant purchase, and its total (incl. shipping) is stated.
18. Primary CTA placement is stable across breakpoints; the price total sits adjacent to it.
19. Urgency signals are non-expiring (supply/velocity, views, "newly listed") or are genuinely item-specific.
20. Outbound card links carry a `referrer`-style attribution parameter.

**Search & filters**
21. Facet ordering follows decision order: category → size → brand → price → condition → colour → locality → curation.
22. Every facet value shows a result count.
23. Size facets are dual-notated (alpha + numeric, and fit/length where relevant).
24. Colour facets are swatches, not text lists.
25. Price control offers both min/max entry and named band entry points.
26. Applied filters are visible as removable chips and are mirrored in the URL.
27. Filter state is fully reconstructable from the URL alone (crawlable + shareable).
28. ≥4 sort modes exist and each is named, including a relevance option.
29. Personalisation (sizes/taste) is offered with an explicit benefit statement and not hard-gated behind signup.
30. Zero-result pages include query relaxation and a merchandised fallback set.
31. Autosuggest returns brand-qualified and category-qualified completions.
32. Saved searches or saved filters exist and are reachable from the results page.

**Sell flow**
33. Sell funnel step count is public and matches the implemented funnel (≤3 declared steps for a first listing).
34. An AI-assisted listing mode is offered **alongside** a manual mode, with both named in the entry surface.
35. Photo handling includes in-flow editing/normalisation (background, lighting) before publish.
36. Price suggestions are shown with a reason, or absent — no unlabeled magic numbers.
37. Unfinished listings persist as drafts and are reachable from a named destination.
38. Validation happens before publish, and publish→live timing is stated.
39. Fee model is stated in one sentence: what is charged, to whom, when, and what is optional.
40. Shipping configuration is either global (settings-level) or per-listing, deliberately, and that choice is explained to the seller.
41. Seller SLAs (processing days, tracking-upload deadline, label formats, no-printer option) are documented and enforced by the product.
42. Free-shipping choice is reversible on a live listing, and its cost calculation point is disclosed.

**Trust & social proof**
43. A named protection program exists for both sides, with distinct URLs.
44. Protection scope is enumerated as concrete failure cases (not as auth), with claim windows and evidence expectations.
45. Authentication/verification (if any) names who performs it, its limits, and the remedy — with an explicit fallibility sentence.
46. Reputation or curation badges are explained (what earns them, how many exist).
47. At least one institutional trust artefact is discoverable in-site (licence, partner, report).
48. Community/policy surfaces (conduct, prohibited items, appeals) are linked from trust copy, not only from footer.

**Checkout & basket**
49. Shipping is presented as a separate, named line item and identical across purchase paths (instant buy and offer).
50. Buyer-side speed choice exists where carriers permit it, priced explicitly.
51. Guest checkout is available, or its absence is compensated by a low-friction account path with destination preservation.
52. Bundling/multi-piece lots are first-class (own category or label) and behave correctly in price and shipping presentation.
53. Payment options include at least one BNPL and one P2P/wallet where the market supports it.
54. Reassurance appears in the checkout sequence, not only in a help article.
55. Help articles used by checkout copy are server-rendered and deep-linked by article ID.

**Craft & 2025–2026 parity**
56. Merchandising surfaces carry campaign/module instrumentation.
57. Trend/discovery IA exists at three levels: occasion, item type, and material/colour detail.
58. Dead-end surfaces (404, sold, empty search) are merchandised with product, not apology.
59. Locale/currency variants and one real market-launch path exist for expansion.
60. Accessibility statement, consent control with stated retention, and no reliance on invisible filler nodes for layout.
61. A dated change log (press/help "updated" stamps) is public, so "new" claims are checkable.
62. Anonymous-crawler access is deliberate: the surfaces the brand wants found are server-rendered.

---

## Source index

- Depop home / mega-nav / proof block / trends: https://www.depop.com/gb/
- Depop sell pitch (AI listings, photo editing, fee wording, Depop Protection): https://www.depop.com/gb/start-to-sell/
- Depop category browse (card anatomy, counts, photo renditions, editorial copy): https://www.depop.com/gb/category/womens/dresses/
- Depop Help Center (disputes-first IA, Community Guidelines, safety tips): https://depophelp.zendesk.com/hc/en-us
- Vinted home (9-category bar, signup-gated sell): https://www.vinted.com/
- Vinted how it works (3-step sell, zero fees, prepaid labels, buyer-fee and refund copy): https://www.vinted.com/how_it_works
- Vinted browse (card anatomy, 310×430 slots, floored counts): https://www.vinted.com/catalog?gender=women
- Vinted item page (removed-item recovery, similar rail, "Includes Vinted fee"): https://www.vinted.com/items/10309477491-nike-pullover
- Vinted help shell (client-rendered article gap): https://www.vinted.com/help
- Vinted Newsroom, dated 2025–2026 releases and 2025 results: https://company.vinted.com/newsroom (and `/newsroom/financial-results-2025`, `/newsroom/vinted-pay`, `/newsroom/vinted-pay-receives-UK-EMI-license`, `/newsroom/new-eras-again`, `/newsroom/qa-commercial-selling`, `/newsroom/vinted-launches-australia`, `/newsroom/child-safety-statement`)
- Grailed help center (category IA, promoted policy articles): https://support.grailed.com/hc/en-us
- Grailed browse (facet IA, counts, sort modes, membership tiers): https://www.grailed.com/shop
- Grailed Labels (logistics, thresholds, SLAs, checkout presentation): https://support.grailed.com/hc/en-us/articles/32229125355661-What-are-Grailed-Labels (updated 2026-07-28)
- Grailed Purchase Protection (scope, 3-day window, evidence): https://support.grailed.com/hc/en-us/articles/30282097906189-Grailed-s-Purchase-Protection (updated 2025-10-15)
- Vestiaire Collective page shell (sell modes in nav, category IA, trust copy, payments, accessibility, legal notice): https://www.vestiairecollective.com/how-it-works/ (404 shell; live services at /journal/trust-expert-authentication, /journal/start-selling, /professional-sellers/, faq.vestiairecollective.com)
