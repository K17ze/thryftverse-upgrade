# Depop — deep UI/UX teardown (web + app)

Research date: 2026-10-06. All `[LIVE]` items were fetched this session. `[DOC]` = official documentation/primary source. `[DATA]` = measurement dataset. `[INFER]` = reasoned, unverified — the reason is stated. Nothing below is reconstructed from memory.

> **Ownership correction to the brief:** the "2023–2026 Etsy ownership" frame is out of date. Depop was Etsy-owned 2021–2026, but eBay agreed to acquire it on 18 Feb 2026 for ~$1.2B cash and **completed the acquisition on 30 Jul 2026**. Any Depop parity work started now is benchmarking a marketplace in its first quarter under eBay, not its last under Etsy.

---

## 1. Executive read (≤150 words, the sharpest thing you learned)

Depop's moat is not the feed — it is a **published numeric rulebook**. They deleted seller fees (UK/US; Australia from 22 Jul 2026) and rebuilt revenue as a buyer marketplace fee (up to 5% + up to £/$1) plus a 12% boost fee charged **only when the boosted listing sells within 28 days of a view** — then published the exact ranking factors, the exact Top Seller thresholds, the exact 14-day offer windows, and the exact dispute SLA ladder. A competitor can copy their screens in a week; copying a *legible, self-imposed rulebook* takes quarters. Their surfaces are ordinary and in places inconsistent (PDP says "Buyer Protection", everywhere else "Depop Protection"). Thryftverse already beats Depop on visual-search facet counts, per-field photo auto-fill, feed explanations and floor-price auto-accept. What it lacks is the rulebook, offer and dispute window constants, a server-authoritative bundle, and one promotion-model decision.

---

## 2. What they actually ship — observable, evidence-graded

### 2.1 Scale, ownership, and the numbers vendors fight over

| Claim | Value | Grade |
|---|---|---|
| 2025 gross merchandise sales | ~$1B; ~60% YoY growth in the US | [LIVE] eBay PR, 18 Feb 2026 |
| Active buyers (31 Dec 2025) | 7M, "nearly 90% … under the age of 34" | [LIVE] eBay PR |
| Active sellers (31 Dec 2025) | "more than 3 million" | [LIVE] eBay PR |
| Registered users | "approximately 56 million"; ~500 employees; HQ London + New York office | [LIVE] news.depop.com, 3 Jul 2026 |
| Cumulative transacted volume | "more than A$10.5 billion … globally" since 2011 | [LIVE] news.depop.com, 3 Jul 2026 |
| **Live homepage hero** | "49M+ Items for sale", "1.1M+ New listings every day" | [LIVE] depop.com/gb/ |
| **Newsroom facts page** | "Approx. 56.3M registered users", "Over 68M items for sale", "Up to 600,000 new listings every day", "Over $6 Billion of goods sold" | [LIVE] news.depop.com/who-we-are/facts-and-figures/ |
| DesignStudio case study | "35 million users in 2022", "up to 140,000 new listings daily" | [LIVE] further.group/work/depop |

**Two unreconciled conflicts, flagged rather than resolved.** The live homepage says 49M items / 1.1M new listings per day; the newsroom facts page says 68M / 600k per day. A$10.5B (Jul 2026) ≈ US$6.9B, roughly consistent with "over $6 Billion", so the facts page is likely stale *except* its item counts are *higher* than the homepage's. I cannot tell which is authoritative, and I will not average them. Treat any Depop inventory number as directional only.

App: iOS **4.8 / 536k ratings** on the UK App Store, "Only for iPhone" (no iPad build listed) [LIVE]. Latest shipped versions per Depop's own help centre: **iOS 2.414, Android 2.410** [LIVE].

### 2.2 Brand and visual identity

- **Campaign platform:** "Where Taste Recognizes Taste", launched 4 Sep 2025 with Uncommon Creative Studio. The organising device is the "**Depoppelganger**" — two strangers linked by one garment. Rollout: OOH, Spotify, SiriusXM, connected TV (Disney, Amazon, Roku, Netflix, YouTube TV), paid social on TikTok, Meta, Pinterest. [LIVE] news.depop.com
- **Claimed brand position:** "We're not just a place to sell things. We're a platform where your style finds its people." — Sonia Biddle, Interim Chief Product Officer & Marketing Leader [LIVE, verbatim quote].
- **Identity origin:** DesignStudio (now FURTHER), award-winning 2018 brand identity, built on "**We the unfollowers**". Their own description of the design decisions is unusually blunt and useful as an anti-generic reference: *"The logo is too wide, the typeface is too bold, the colour is default."* The look was derived from "urban DIY shop signage – to stand loud and proud", and the tone of voice was lifted from user bios: *"No wrong. No right. You look good already."* [LIVE] further.group/work/depop
- **Editorial voice today** is a different register from the identity's punk posture. Live H1s are plain and declarative: homepage "**Buy preloved. Wear it your way**" with subhead "Together, we're keeping fashion circular."; seller page "**Turn your closet into cash**"; shipping page title "Sell Clothes Online for Free - 0% Selling Fees". [LIVE]
- **Copy canon defect worth not copying:** the product page renders "All purchases through Depop are covered by **Buyer Protection**" and links to `/help/buyer-protection/`, while the homepage, help centre and safety page all use "**Depop Protection**". Two names for one promise on the same domain. [LIVE] This is exactly the class of defect AGENTS.md §4 flags as a contradiction, and Thryftverse's own Trust grammar already forbids it ("One protection window copy canon … contradictions are defects").
- **Gap:** no published brand guidelines. The media kit offers only a logos zip (2 files), app screenshots (14 files) and executive headshots (7 files). No typeface name, no colour values, no spacing or logo-clearspace rules are published. [LIVE] news.depop.com/media-centre/ → **[INFER]** therefore the typeface and palette cannot be specified from primary sources; the 2021 refresh appears to reuse the DesignStudio identity rather than replace it, but I could not verify the current typeface name.

### 2.3 Home / feed architecture — how social discovery interleaves with commerce

The live homepage is a **narrow, curated storefront**, not a personalised infinite feed on first paint:

1. Hero: H1 + one supporting line + a single CTA ("Shop now") + a **two-stat block** ("49M+ Items for sale", "1.1M+ New listings every day") + a one-line trust link ("Buy safely — Depop Protection"). [LIVE]
2. "Shop by category" as a **tab set** (Women / Men / Kids / Brands / Trending / Sale), each tab a small set of named rows plus 2–4 image-led edit cards. [LIVE]
3. Three "skinny banner" campaign cards, each one image + one line of copy + one CTA ("The preppy edit / Discover wardrobe staples inspired by Americana"). [LIVE]
4. A taste quiz: "**What category do you shop for? Answer three quick questions and we'll show you styles that match your taste**". [LIVE]
5. A persistent "Sell now" button in the header, deep-linked to `/signup/?redirect=%2Fproducts%2Fcreate%2F&titleKey=FreeFees.SignUpToSell`. [LIVE]

Architecture notes that matter more than the layout:

- **Every nav link carries `?moduleOrigin=…`** (`meganav`, `homepage_skinny_banner_shopnow_cta`, `explore_…_bubbles`). Their entire editorial surface is instrumented for module-level attribution at the link level, not only via client events. [LIVE]
- Discovery is **editorially curated at scale**, not only algorithmic: dedicated `/gb/explore/<slug>/` landing pages for decade edits ('80s/'90s/'00s/2010s), price bands (Under £100/£50/£20/£10), seasonal and occasion edits (Halloween, Party fits, The bridal edit, Wedding guests, Boots weather, Outerwear season), and **attribute edits by material and colour** (Scuba, Silk, Teal, Hot Pink). [LIVE]
- **Outfits** (launched 2 Oct 2025) is the social-commerce bridge: a collage canvas ("a digital wardrobe, styling tool, and shopping list all rolled into one"); tap the ✂️ scissors on any listing to cut the item out with **background removal**, layer items, switch backgrounds, save the look into **Likes**, share it, and shop every piece. If a piece sells out, Depop substitutes similar finds. There is a community discovery tab for other people's Outfits with filters for **gender, season and style**, and outfits can be liked. iOS only. [LIVE] depop.com/blog/introducing-outfits/ + help article 39142525420689
- **The seller-side flywheel is published as doctrine**, with a diagram: consistent posting → more entry points → more engagement (clicks, saves, purchases) → "this engagement signals to Depop that listings should be put in front of more buyers" → more sales. [LIVE] depop.com/blog/grow-your-shop/, 1 Apr 2026. This is a marketing claim about the ranker, but it is consistent with the published ranking factors below.

### 2.4 Search and filtering for a fashion catalogue

**Facet set observed live on a category page** (`/gb/category/womens/tops/`): **Category, Brand, Price, Size, Colour, Condition, On sale**, with "Clear all" / "View items" and a separate Sort control. [LIVE] Result count is surfaced in the H1 block: "Women's Tops **(1.34M results)**". [LIVE]

**Tile anatomy observed live:** cover photo, brand line (renders as "Other" when unbranded), size ("S"), and price — with the original struck through beside the discounted price in one row ("£26.95 → £17.50"). [LIVE]

**The ranking algorithm is published in full.** Depop names eight inputs, plus the sort override and the paid lane [LIVE] help article 9422984899985:

1. Term relevance — "we match what you typed against a listing's description, brand, category, color and more"
2. Listing popularity — "how many views, likes and adds to bag an item has"
3. Seller's location — "we mainly show you listings from the country set in your preferences"
4. Shopper's habits — "the brands, styles, sizes and prices you tend to go for"
5. Recency — "newer items get a slight edge, but this counts for much less than factors like relevance"
6. Seller information — "how many items they've sold and how many views their items get"
7. **Whether the item is boosted**
8. Policy compliance — listings or sellers that break rules "may be ranked lower in search results, or removed altogether"

Three more rules that are unusually explicit and directly copyable:

- **Sort override narrows the model:** "When you sort your results by price or listing age, the algorithm only considers two factors before sorting by the criteria you picked, how relevant the listing is to your search terms and the seller's location."
- **The paid lane is quarantined:** boosted listings "appear throughout search results in boosted tiles, tagged with an icon"; "our algorithm ranks boosted listings separately from organic ones"; "Sorting your search results doesn't change the order of boosted listings"; and "Other than Boosted Listings, we don't offer sellers a higher ranking in exchange for payment".
- **Status does not buy rank:** "A seller's Top Seller or verified status has no impact on where their listings rank in search results or in the recommendation-based sections of the homepage."

**Recommendation system inputs are also published:** previous shopping habits (view, like, add-to-bag, buy), sign-up information (e.g. country), and the **"Interests and sizes"** settings. Critically: "How much each factor counts varies from person to person. The more you buy on Depop, the more we recommend items similar to your past purchases rather than the preferences you set at sign-up. If you're new, we mostly rely on those sign-up preferences." [LIVE]

**Visual Search** (photo → similar items): tap the camera icon in the search bar, take or choose a photo, **crop so the item fills the frame**, search. It matches on "shape, colour, pattern and overall style" and **explicitly disclaims exact matching** ("Most items on Depop are secondhand … an exact match won't always exist. Think of your results as a starting point"). Results stay filterable "by size, category, price and condition". Sellers are told the **first photo on the listing is what gets matched**. **Available on iOS only.** [LIVE] help article 50943127471377

**Saved searches:** up to **10**, "including size, brand, and price"; saved with a star in the search bar; appear as autocomplete when typing; opt-in **weekly push notification** for new results; **a saved search cannot be edited** — you delete and rebuild it; delete via swipe-left. [LIVE] help article 360019648117

**Seller-facing search doctrine** is published too: price competitively, write a description with measurements and signs of wear, photograph every angle including flaws, and — notably — "Adding information unrelated to the item — like a brand you aren't actually selling — can hurt your listing's exposure", because "if a buyer has filters applied, such as color or condition, your item will only show up when its listing details match those filters". [LIVE] help article 360050410093

### 2.5 Product page (PDP)

Observed live on `/products/trfndcraft-message-me-for-sizing-please-6dae/` [LIVE]:

- Breadcrumb chain renders the taxonomy literally: `Home > Brands > Other > Women > Tops > Crop tops` — "Other" is a real brand node, not a hidden fallback.
- Gallery: "Slide 1 of 3", images served from `media-photos.depop.com/b1/{sellerId}/{listingId}_{hash}/P0.jpg` — `P0…P10` is a **path-indexed photo variant scheme**, not a query-string transform.
- Title pattern is generated: "**Women's** Brown and Purple **Crop-top**" (gender + colour + product type). Above it, "36% off". Below, the attribute rows: "Size S", "Brand new".
- **Trust block sits in the buy column**: shield icon + "All purchases through Depop are covered by Buyer Protection. Learn more".
- **Shipping expectation** is a first-class attribute: box icon + "This seller often ships in 2 days".
- Description supports **in-line linked hashtags** that resolve to search (`[#goth](/search/?q=%23goth)`).
- Seller block: avatar + `@username` + two CTAs — "**Visit shop**" and "**Ask a question**" — and the shop link carries attribution back to the PDP (`/trendcraft/?brandIds=1667&productId=820257421`).
- Two recommendation modules follow: "**More from this seller**" and "**You might also like**". Both render as client-side `Loading…` placeholders in the server HTML, i.e. **the recommendation rails are not in the initial document** — the PDP's above-the-fold is server-rendered, its discovery rails are not.

**Offers on the PDP:** a "Make offer" button exists on the listing (buyer side), subject to the rules in §2.7. [LIVE] help article 4412315779345

**Bundles:** buyers add multiple items **from the same shop** to the bag; a seller-configured incentive then applies **automatically at bag and checkout** — either a percentage off when buying two or more, or a combined/reduced shipping offer. If bundle discounts are enabled, Depop "automatically show[s] a banner on your shop for the buyer to see". Sellers can still hand-build a bundle by messaging and adjusting price/shipping. Bundle purchases keep **per-item** accounting: "a bundle of three items will result in three reviews and three sales/purchase counts". [LIVE] help article 360017585774

**Shipping product ("Depop Shipping"):** pre-paid label **paid for by the buyer**; seller receives both an emailed **QR code** and a printable label; "You don't even have to weigh your item. We recommend the right parcel size for you based on your listing information"; UK drop-off at **Evri**; both parties track; **Seller Protection up to £250** (limits and exclusions apply). [LIVE] depop.com/gb/shipping/

### 2.6 Sell flow — capture, background removal, pricing assist, drafts

**AI listing generation.** Depop ships a "**Generate Description**" action: upload one photo, and image recognition + generative AI produce the description *and* populate attributes — "category, colour, sub-category and brand". The description is deliberately tuned to "the unique, colloquial tone of the Depop community, incorporating relevant hashtags". Available in English-speaking countries (US, UK, Australia, Canada, Ireland). Sellers can "use, adjust or remove" the output. Depop's CPTO states: "This feature has resonated well with our community in testing, with **almost half of listers trying it out**." [LIVE] news.depop.com, 12 Sep 2024 — note this source is now ~2 years old.

**Photo editing.** The seller page states: "You can even edit your images in the app using **Photoroom**." The seller blog refers to "**Depop's in-app background removal tool**", and Outfits' scissors action performs cut-out background removal on the same infrastructure. [LIVE] depop.com/gb/sell/ + depop.com/blog/grow-your-shop/

**Published photography doctrine:** "Use a clean surface or Depop's in-app background removal tool to keep your listings consistent. Shoot in natural light or with a softbox or ring light. **Modelled shots tend to perform best.** Flat lays on simple backgrounds also do well. And don't skip ironing or steaming your item!" [LIVE]

**Pricing assist.** "Our machine learning models analyse the details you enter when listing your item, such as gender, description, product type, brand, and condition. They compare your item to similar items that have sold before to predict a price range." The seller sees **a suggested price range plus "a list of similar items that have sold previously"**, and for some listings **three named strategies**: "**Likely to sell**" (lowest, fastest), "**Balanced**" (mid), "**Less likely**" (highest, slowest). The help article explicitly disclaims accuracy: suggestions are "a guide only", sellers have "total discretion", and "Depop does not verify the accuracy of item attributes". [LIVE] help article 8579600880529

**Web listing surface ("Selling Hub").** [LIVE] help article 8608273715217

- Entry: Selling Hub → **Bulk Listing** or **Drafts**.
- **Create multiple drafts at once** ("Add draft +"); apply a **template** to pre-fill.
- Templates can only be *created* in the app (`My Depop` → `+` → "List from template" → create a new template) — a deliberate asymmetry: authoring on mobile, bulk operations on desktop.
- **Photos:** drag-and-drop from desktop; iCloud/Google Photos supported; choose cover image, crop, delete; photos added on mobile **sync into web drafts**.
- **Inline edits** in a table ("Some attributes depend on others, so it's best to move from left to right").
- **Bulk edit modal** via checkboxes / select-all — but "Some fields, such as color or price, can't be bulk edited".
- Load-more trap stated openly: "Multi-select only applies to listings that are currently loaded, scroll to the bottom and click **Load More** to include additional listings."
- **CSV batch import** via a downloadable Google Sheet template.
- Publish gate: a "**Ready to post**" toggle that shows only complete listings; incomplete ones are hidden from that view.

**Promotion tools** [LIVE]: a **Discount** tool that "places an icon on your listing in search results" and per Depop "increases click-through rate"; **Boosted Listings** (per item) and **Boost Shop** (whole shop, and "all new listings that you create are automatically boosted too"); and **auto-respond to offers** with a seller-set **floor price** that auto-accepts qualifying offers.

**Shop Stats** [LIVE]: Earnings (after transaction and boosting fees), Items sold (bundle items counted individually), Potential revenue (iOS only), Listings posted (iOS only); graph/table toggle on desktop; **data is T+1 historical, not real-time**; all timestamps in UTC with an explicit warning about US/AU discrepancies.

### 2.7 Messaging and offer negotiation

The offer system is the most precisely specified interaction in the whole product [LIVE] help articles 4412315779345 and 15495796917777:

| Rule | Value |
|---|---|
| Seller response window | **14 days** to accept, decline, or counter; then the offer expires |
| Buyer purchase window after acceptance | **14 days** at the agreed price, plus shipping |
| Concurrent offers per buyer per item | **One active offer** |
| Editing a sent offer | **Not possible** until it expires |
| Cross-border offers | **Not possible** on items outside your country (can still buy at list price) |
| Sell-side targeting | Only buyers **within your country**; **one active offer per buyer** |
| Multi-offer acceptance | A seller **can accept more than one** offer; "All buyers will be notified, and then it's first-come, first-served" |
| Excluded cases | No sell-side offers on listings with **multiple sizes** |
| Shipping in offers | **Not included** — buyer pays shipping separately |
| Ranking of acceptance | The listing stays purchasable at the original price until someone actually buys |
| Automation | **Auto-respond** with a floor price auto-accepts qualifying offers |
| Assistance | Depop "provide[s] some suggested discounts and prices" when sending an offer |

Offer state is a **first-class inbox object**: there is an "**Offers**" tab in the inbox for buyers and a "**Selling offers**" tab for sellers, with four terminal states — Accepted, Pending, Declined, Expired — plus push notification on outcome.

**Messaging safety posture** [LIVE] depop.com/safety/: "Safe messaging — Our AI-powered security proactively detects threats to keep conversations safe and private"; passwordless **magic-link login** ("Magic links eliminate passwords entirely, removing the risk of the password breaches that put accounts at risk"); 24/7 customer support; and "Peer resolution — Resolve item issues directly in-app, with support ready if needed". Sellers are told to keep all conversation on-platform and never to share email, phone, bank details, or list contact info in bio/listings.

**Dispute ladder with hard numbers** [LIVE] help article 4417835938577:

1. A buyer **cannot raise an issue until 5 days after purchase** (to give the seller time to ship).
2. Raising an issue with the seller starts a **48-hour** seller response clock.
3. **If the seller does not respond within 48 hours, "the dispute will not be escalated to Depop Support, and you will be refunded."** (The system auto-resolves in the buyer's favour.)
4. If the seller responds but no resolution is reached, the buyer can **escalate to Depop Support**, which may request more detail and reviews by email with stated response timeframes; missing them risks closing the claim.
5. **Depop Protection** covers non-arrival, damage, and "significantly not as described" for purchases paid via **Depop Payments (card, Apple Pay, Google Pay or Klarna)** checked out on Depop, **claimable within 30 days of purchase**; the full purchase price including shipping, fees and duties is covered. [LIVE]
6. **Exclusions:** off-platform payments (direct PayPal, Venmo, bank transfer) and in-person transactions. Depop "cannot guarantee a refund if the tracked shipping shows as delivered". Damaged/SNAD claimants must retain the item. [LIVE]
7. Depop states plainly that **Depop Protection is not insurance**, is discretionary, and creates no legal claim: "Depop has sole discretion to decide whether a transaction is granted protection". [LIVE]

### 2.8 Profile / shop surface and the follower graph

Evidence is thinner here than anywhere else in this teardown, and I am marking it as such.

- **Shop URL is `/{username}/`** and the PDP links to it with attribution params (`?brandIds=…&productId=…`). [LIVE]
- The shop is reachable from the PDP via "Visit shop"; direct messaging via "Ask a question". [LIVE]
- **Reviews and ratings are surfaced to buyers as a trust input** — the safety page lists "User Feedback: Check ratings and reviews to make informed choices before you connect", and the bundle rules confirm each item in a bundle generates its **own review and sale count**. [LIVE]
- **Top Seller Program — exact thresholds**, held "for 3 consecutive months": £/$1,000 in monthly sales (A$2,000); 4.5 lifetime average rating; buyer disputes **under 3% of lifetime sales**; **50+ new items posted per month**; ToS adherence. Benefits: **verified badge**, **faster payouts** ("Get paid as soon as you sell, with no need to wait for delivery"), more visibility/featured opportunities, **priority support** from a "Top Tier team", and access to a Top Seller Forum. Depop publishes named-seller testimonial cards on the same page. [LIVE] depop.com/gb/sellers/top-seller-program/
- **The follower graph itself could not be observed.** `https://www.depop.com/trendcraft/` returned a Cloudflare interstitial, and the help centre contains no article on following/followers. **[INFER]** Depop does run a follow relationship (the App Store copy says "follow top sellers", and the safety page references "User Feedback"), but I cannot evidence follower/following counts, a followers list, or a follow-graph-driven feed module from primary sources this session. Do not treat any follower-graph claim about Depop as verified.

### 2.9 How Etsy (2023–2026) and eBay (2026→) changed the product

**Revenue model was inverted.** Depop removed seller selling fees in the UK and US and moved to a **buyer marketplace fee**. Depop's own internal data on the listing effect: "Analysis of the change in the number of listings in the 28 days following the fee change compared with the preceding 28-day period. Based on US sellers (14 July–11 August 2024) and UK sellers (19 March–16 April 2024)" → **30–45% increase in listings**. Australia followed on **22 July 2026** with selling fees removed and a buyer marketplace fee of "up to 5% of the item purchase price (excluding taxes and shipping costs), plus up to $1 AUD". [LIVE] news.depop.com, 3 Jul 2026

**Fee table as currently published** [LIVE] help article 360001791127 + 21752555753361 + 9253129255569:

| Market | Seller selling fee | Buyer marketplace fee | Payment processing | Boosting |
|---|---|---|---|---|
| UK | **none** | up to 5% + up to £1 | **2.9% + £0.30** (Depop Payments via **Stripe**) | **12%** (new listings from 23 Mar 2026) |
| US | **none** | up to 5% + up to $1 | **3.3% + $0.45** (Stripe) | **12%** (new listings from 23 Mar 2026) |
| Australia | **none** (from 22 Jul 2026) | up to 5% + up to A$1 | **2.6% + A$0.30** (Stripe) | **8%** |
| Outside UK/US/AU | **10%** on sale price (+ shipping if not using a Depop label) | n/a | PayPal, variable | **8%** |

Marketplace fee mechanics on bundles: "the percentage element … will be calculated on the combined purchase price of all items in the bundle. The fixed amount will be charged once per transaction." Boosting is charged "on the item sale price (excluding taxes) and any shipping costs arising from you arranging your own shipping. Boosting fees are not charged on Depop Shipping labels", and refunds reverse all fees including boosting.

**The single most aggressive mechanic in the fee book** — the boost attribution window: "If a buyer views your boosted listing and purchases your item **within 28 days**, this will count as a boosting sale, and a boosting fee will apply… A 'view' means that the buyer saw the boosted version of your listing, marked with the 'Boosted' label… **The buyer doesn't need to click on the tile - simply seeing it counts as a view.**" And: "if a buyer views your listing while it is boosted and purchases it within 28 days of that view, you'll still be charged the boosting fee, even if you stopped boosting before the sale happened." [LIVE]

**Product surface expansion under Etsy ownership** (all [LIVE]): Outfits (2 Oct 2025, "in the works for over a year"), Selling Hub with bulk listing / drafts / CSV import, Shop Stats, AI listing generation (Sep 2024), ML pricing assist, Boosted Listings formalised as an advertising service with a policy effective **23 Mar 2026** (including a **Boost Shop** product), Visual Search (iOS), the buyer marketplace fee, and the AU fee change (Jul 2026).

**Culture signal:** the engineering blog's **last post is 25 Nov 2024** ("How We Saved 12% in Resources with Smarter Heap Management"). The publication has **378 followers**. [LIVE via Wayback, snapshot 2025-01-05] That is a reasonable proxy for engineering-comms investment going quiet during the divestiture period — **[INFER]**: I am inferring intent from a publication gap, not from a Depop statement.

**The eBay transition, as committed in writing** [LIVE] investors.ebayinc.com:

- Announced 18 Feb 2026: ~**$1.2B cash**, expected close Q2 2026.
- Completed **30 Jul 2026**: "Depop will operate as a complementary business, retaining its distinct brand, platform, customer experience, and culture."
- Explicit integration promises: "**cross-listing opportunities**" to expand Depop inventory visibility, plus eBay's "financial services, shipping solutions, and trusted experiences like **Authenticity Guarantee**", and "shipping, personalization, compliance, and trusted services".
- Jamie Iannone: "Our goal is to preserve Depop's strong brand, community, and product experience, while helping the team accelerate the roadmap that is already underway."

**[INFER]** The practical 2026–2027 risk to Depop's design distinctiveness is therefore *not* an eBay rebrand (explicitly disclaimed) but capability bleed: eBay shipping, eBay payments/financial services, and eBay's Authenticity Guarantee are the named vectors by which a distinct front end can acquire a borrowed, inconsistent component language. That is a prediction, not a finding.

---

## 3. Benchmark spec — the numbers and rules we must hit

| # | Dimension | Exact target | Evidence | Grade |
|---|---|---|---|---|
| 1 | Facet set for fashion | Category, Brand, Price, Size, Colour, Condition, On-sale as the complete filter taxonomy on a category page, with a separate Sort control | depop.com/gb/category/womens/tops/ | [LIVE] |
| 2 | Applied-filter visibility | Dismissible chip per active facet above the grid + "Clear all" (Thryftverse contract already mandates this) | Thryftverse DESIGN-SYSTEM.md §Search; Depop renders chips + Clear all | [LIVE] |
| 3 | Result-count honesty | Print the true total result count in the page header ("Women's Tops (1.34M results)") | depop.com/gb/category/womens/tops/ | [LIVE] |
| 4 | Published ranking disclosure | A public page enumerating **every** ranking input, the sort override, the paid lane, and an explicit "no other factor is for sale" statement | help 9422984899985 | [LIVE] |
| 5 | Sort semantic narrowing | When sorting by price/age, consider only relevance + seller location before sorting | help 9422984899985 | [LIVE] |
| 6 | Paid placement quarantine | Promoted tiles labelled, ranked in a **separate lane**, unaffected by the user's chosen sort | help 9422984899985 | [LIVE] |
| 7 | Status ≠ rank | Publish that seller tier / verification has zero organic ranking effect | help 9422984899985 | [LIVE] |
| 8 | Personalisation disclosure | Publish the 3 input classes (behaviour, signup info, stated interests/sizes) and the rule that behaviour overtakes stated prefs with purchase history | help 9422984899985 | [LIVE] |
| 9 | Visual search honesty | State that matching is on shape/colour/pattern/style, that exact match is not guaranteed, and that results remain filterable by size/category/price/condition | help 50943127471377 | [LIVE] |
| 10 | Saved searches | Cap at 10; include size/brand/price; autocomplete on typing; opt-in weekly digest; **immutable** (delete to change) | help 360019648117 | [LIVE] |
| 11 | Offer windows | **14 days** seller-response and **14 days** buyer-purchase, both as named policy constants | help 4412315779345 | [LIVE] |
| 12 | Offer concurrency | One active offer per buyer per item; one active offer per buyer on the sell side; multi-accept allowed with first-come-first-served | help 4412315779345, 15495796917777 | [LIVE] |
| 13 | Auto-negotiation | Seller sets a **floor price**; offers at/above it auto-accept, converting interest without manual chat | help 15495796917777 + blog/grow-your-shop | [LIVE] |
| 14 | Offer surface | Offers are an inbox **tab** with 4 terminal states (Accepted/Pending/Declined/Expired), not a chat thread | help 4412315779345 | [LIVE] |
| 15 | Dispute SLA ladder | Issue raiseable **5 days** after purchase → seller **48 h** to respond → **auto-refund if no response** → escalation to platform → SNAD claim window **30 days** | help 4417835938577, 360038461713 | [LIVE] |
| 16 | Bundle incentives | Seller-set **% off 2+ items** or **combined shipping**, auto-applied at bag/checkout, advertised by an automatic shop banner, with per-item reviews and sale counts | help 360017585774 | [LIVE] |
| 17 | Pricing assist | Suggested **range** + **list of comparable sold items** + **3 named strategies** (fast / balanced / max-profit) + explicit "guide only, attributes unverified" disclaimer | help 8579600880529 | [LIVE] |
| 18 | AI listing assist | One photo → description **plus** attributes (category, colour, sub-category, brand), tone-matched to the community voice, editable field-by-field; ≥50% of listers try it in test | news.depop.com 12 Sep 2024; depop.com/gb/sell/ | [LIVE] |
| 19 | Background removal | In-app, one tap, reachable from the listing composer and from any listing (scissors → cut-out → collage) | blog/grow-your-shop; blog/introducing-outfits | [LIVE] |
| 20 | Bulk listing | Multi-draft creation, templates, inline table edit, checkbox bulk edit with declared non-bulkable fields, CSV import, explicit "Ready to post" gate, and an honest "select only applies to loaded rows" warning | help 8608273715217 | [LIVE] |
| 21 | Shipping without a printer | Buyer-paid pre-paid label + emailed **QR code** + auto parcel-size recommendation from listing data + two-sided tracking + seller protection cap (£250) | depop.com/gb/shipping/ | [LIVE] |
| 22 | Seller tier thresholds | 3 consecutive qualifying months: £/$1,000 monthly sales, 4.5 lifetime rating, disputes <3% lifetime sales, 50+ new listings/month; reward = badge + instant payouts + priority support | depop.com/gb/sellers/top-seller-program/ | [LIVE] |
| 23 | Boost attribution | Fee charged only on sale, with a **28-day view-attribution window** and view defined as *impression, not click* | policy 9253129255569 | [LIVE] |
| 24 | Fee model | 0% seller fee in UK/US/AU; buyer marketplace fee ≤5% + ≤1 unit of local currency; boost 12% UK/US, 8% elsewhere; processing 2.9%+£0.30 (UK) / 3.3%+$0.45 (US) / 2.6%+A$0.30 (AU) | help 360001791127, 21752555753361 | [LIVE] |
| 25 | Listing-effect benchmark | Removing seller fees → **30–45% more listings** in the 28 days after vs the 28 before (Depop internal, US Jul–Aug 2024, UK Mar–Apr 2024) | news.depop.com 3 Jul 2026 | [LIVE] (vendor-internal) |
| 26 | Industry filter benchmark | "Always Explain Industry-Specific Filters (**62% Don't**)" — Baymard's own headline finding on filter explanation | baymard.com/research-articles/explain-industry-specific-filters | [DOC] (headline only; article body was not retrievable) |

**Deliberately not in this table:** Core Web Vitals / LCP / INP for depop.com. I could not obtain a CrUX or HTTP Archive measurement for the domain this session, and I will not estimate one. Treat their real performance as unmeasured here.

---

## 4. The architecture and systems behind it

### 4.1 Front end

The clearest primary source is Depop's own **Senior Web Engineer** posting for the "**Demand** product pillar" — "attracting and activating users through high-performing, flawless buying experiences on the website" [LIVE, Octopus Ventures board; posted 6+ months ago, so read as a 2025/early-2026 snapshot]:

- **Required:** JavaScript and **TypeScript**; "production-scale applications with **modern React.js**"; "designing **RESTful APIs with Node.js**"; web fundamentals — rendering, performance optimisation, **accessibility**, cross-browser; automated tests with modern JS frameworks.
- **Bonus:** "Experience with **Next.js App Router (including server components and SSR strategies)**"; "**experimentation-driven environments (A/B testing, feature flags)**"; marketplace/e-commerce; "**observability and monitoring tools**"; "CI/CD and **GitHub Actions**"; "Familiarity using a variety of AI tools and LLMs (e.g. Claude, Copilot, Codex)".
- **Named responsibility:** "Drive improvements to our **design system and frontend architecture**."

Note the stack claim is **REST/Node**, not GraphQL, in the current web JD — despite an older Apollo GraphQL blog result surfacing in search. I did not verify GraphQL usage on the web client and am not asserting it either way.

### 4.2 Design system — it is a real team, not a folder

A **Design System team** exists with its own headcount: a "Senior UI Designer (12-month FTC)" role "to join our **Design System** team" whose first responsibility is "Contribute to Depop's Design System: Create and maintain UI components, patterns, and documentation that support product teams **across web and iOS and Android**." Requirements: Figma **variants, components, libraries**; accessibility and inclusive-design understanding; "Nice to have": "**Familiarity with tokens and design-to-code workflows**" and "Good understanding of **motion principles**". The same JD also lists crafting "animations, transitions, and microinteractions". [LIVE, Octopus Ventures board; JD text still says "over 35 million users" and "wholly-owned subsidiary of Etsy", so it predates the eBay sale — date-flag it]

That is the architectural answer to "do they have a system": **one component/pattern layer spanning web + iOS + Android, authored in Figma with variants and libraries, with token/design-to-code workflow as an aspiration rather than a stated requirement.** The honest read is that tokens are a *nice-to-have*, which suggests the cross-platform layer is component-level rather than token-level. [INFER] on that last inference.

### 4.3 Mobile

Android Engineer JD [LIVE]: Java/**Kotlin**, **Kotlin Coroutines/Flows**, dependency injection, "Android support and design libraries", **MVVM or MVI** architecture, **Retrofit**, unit + instrumentation tests, **Espresso/JUnit**, **Bitrise** CI, **ProGuard and Gradle** discipline, **Crashlytics** for device-issue debugging, minimum memory/CPU/data footprint. One number worth stealing as a complexity warning: "**We have over 100 libraries and SDKs used in the app.**"

iOS: the blog carries "Scaling-up an iOS app with modularisation" (title/author only retrievable) [LIVE via Wayback index] — **[INFER]** modularisation is an iOS architectural priority, but I could not read the article body.

### 4.4 Backend, data and ML

Reconstructed from the engineering blog's publication index and the one article whose body is still retrievable [LIVE via Wayback]:

- **Languages/runtimes:** **Scala** (with **FS2** streaming, "Streaming DynamoDB tables using Scala and FS2"), **Kotlin** services on **Ktor** ("Migrating to Ktor 2.0"), **Python** (a **Python 3.11** upgrade reported as "**+20% performance**" — a one-line `requirements.txt` change).
- **Data/infra:** **AWS DynamoDB**, **Kafka** used "widely … From clickstream data to service-to-service communication", including **Kafka Queryable State Stores** for connected content; an **AWS migration** programme; heap-tuning work that saved "**12% in resources**"; a "**24x cost optimisation** in our data retrieval" via data-model review.
- **Observability:** **DataDog** ingesting telemetry via **Kamon**, monitoring at the **HTTP API layer per endpoint**, 5-minute sampling windows (widened to 10/30/60/120 minutes for low-throughput endpoints to guarantee ≥10 readings), **Slack** alerting plus **PagerDuty** 24/7 on-call, and third-party dependencies monitored against their **SLOs** (PayPal named). **Published thresholds** from Nov 2021: **calls >400ms are "slow"**; **an endpoint failing >1% of the time is "error prone"**; **throughput 3 standard deviations below the normal-for-this-hour is a "throughput issue"**. [LIVE body]
- **Experimentation:** "A/B Test Bucketing using Hashing" (2021) [LIVE title].
- **ML:** "**Feature-driven ML @ Depop**" — "we leverage machine learning in a wide range of impactful use cases including **search, recommendations, fraud detection** and …" (2023) [LIVE title + lead sentence]. The product-side outputs are the pricing models [LIVE help 8579600880529] and the description/attribute generation models [LIVE news 2024].
- **Web-engineering culture:** "**Writing a custom ESLint rule** — A guide on how to create a custom ESLint rule to help catch problems in your web code" (2023) [LIVE], plus API-design posts on **caching**, **hypermedia**, and **HTTP content negotiation**.
- **Published principles:** "**Depop Engineering Principles** — We're really proud to publish our engineering principles publicly, in an unedited form", authored by **Rafe Colburn** (CPTO), Oct 2023 [LIVE title + lead].

### 4.5 Delivery surfaces and infrastructure signals (observed, not documented)

- **Contentful is the editorial CMS**, served from a branded CDN: `contentful.depop.com/.../Homepage_buyers__1_.webp?w=1012&fm=webp` — imgix-style `w`/`fm` transform params in the URL. Brand/static assets come from `assets.depop.com/web/assets/...`. Listing photos come from `media-photos.depop.com/b1/{sellerId}/{listingId}_{hash}/P{n}.jpg`. [LIVE]
- **The careers site is Next.js** (`/_next/static/media/logo.651b4e09.svg`, hero assets via `images.ctfassets.net`) with a Contentful backend — a separate Next.js app from the marketplace. [LIVE] depopcareers.com. This is the strongest *incidental* evidence that Next.js is Depop's house web framework, and it corroborates the "Next.js App Router" bonus line in the web JD.
- **Cloudflare bot management** is in front of at least profile pages ("Just a moment…" interstitial), and there is a custom **403** page that returns the caller's IP and a request identifier as a support handle. That same 403 also blocks `/robots.txt`. [LIVE]
- **Server-rendered above the fold, client-fetched below it.** On both the category page and the PDP, the shell, taxonomy, title, price, attributes and trust copy are in the initial HTML, while every recommendation rail renders as `Loading…`. That is a streaming-SSR + client-fetch split, not a fully static page. [LIVE]
- **Status page has exactly two components: "Website" and "App"** (incident.io-powered). No per-service granularity is exposed publicly. [LIVE] depopstatus.com
- **The engineering blog is a Medium custom domain that is effectively dead as a gateway:** `engineering.depop.com` now cross-origin-redirects to `medium.com` root, so no article can be reached from the domain. Post bodies for the most valuable articles (Codebase Snapshot, Accessible Excellence, Engineering Principles, Feature-driven ML) are **not** in the Wayback Machine and could not be retrieved. [LIVE] — this is a real gap in this teardown.

---

## 5. What Thryftverse must build or change to match

**Method note and self-correction.** I grepped the Thryftverse web tree before writing this section, and my first pass under-reported what already exists — I had to retract four gaps. The corrected position is below, and it changes the conclusion: **Thryftverse is ahead of Depop on several of the surfaces the brief asked about, and the real deficits are policy constants and a published rulebook, not features.**

**Already present — do not rebuild, and do not treat as parity gaps.**
- Photo-driven listing auto-fill with per-field accept/dismiss review: `web/src/lib/hooks/sell/useListingAutoFill.ts`, `web/src/components/sell/photos/PhotoAutoFillReview.tsx`, `web/src/lib/api/services/listingIntelligence.ts`. Thryftverse's per-field accept/dismiss is *more* granular than Depop's single "Generate Description" output.
- **Photoroom** media enhancement: `web/src/lib/api/services/mediaEnhancement.ts` (`provider: 'photoroom'`) — the same named vendor Depop advertises.
- AI consent gating: `web/src/lib/store/aiPrefs.ts` (master ∧ per-feature).
- Visual search with per-facet candidate counts and manual refinement: `web/src/lib/api/services/visualSearch.ts`, `web/src/lib/hooks/visual-search-queries.ts`, `/search/visual`. **Depop's Visual Search is iOS-only and exposes no facet counts** [LIVE help 50943127471377] — Thryftverse is ahead here.
- Facet URL round-tripping: `web/src/components/filters/filterTypes.ts`, `web/src/components/search/useFacetParams.ts`, `web/src/components/search/useResultsChips.ts`, `web/src/components/search/facetCounts.ts`.
- **Floor-price offer auto-accept already exists**: `web/src/lib/api/services/smartSell.ts` (`floorPriceGbp`, `acceptGrossThreshold`), `web/src/components/sell/SmartSellCard.tsx`, `web/src/components/sell/smartsell/useSmartSellWorkflow.ts`, and a settings toggle "Offer auto-accept rules" in `web/src/components/settings/RecommendationsView.tsx`. Depop's equivalent is Auto-respond [LIVE help 15495796917777].
- **Promoted listings already exist as a product**: `promoted` / `disclosure` / `promotionId` on the domain contract (`web/src/lib/contracts/domain.ts`), a PDP disclosure in `web/src/components/pdp/PdpPriceBlock.tsx`, `/seller-hub/promotions` ("Promoted listings"), `web/src/components/seller/PromoteListingSheet.tsx`, and a terms clause on promoted-listing fees.
- **Bundles already exist end-to-end in the UI**: `/u/[username]/bundle` (`BundleBuilder`, `BundleTray`, `BundleItemCard`), the PDP `BundleUpsellRow`, bag and checkout bundle ledgers, and a seller toggle `postagePreferences.bundleDiscount` in `/settings/postage`.
- A per-item feed explanation sheet (`web/src/components/feed/FeedExplanationSheet.tsx`) and a client ranking layer (`web/src/components/home/rankFeed.ts`, `web/src/lib/feedPrefs.ts`) — Depop has no per-item "why this" affordance at all.
- Media derivatives + BlurHash + focal point (`web/src/lib/contracts/domain.ts`), magic-link auth (`/auth/magic-link/request`, `/auth/magic-link/consume`), saved searches, a pricing heuristic (`web/src/components/sell/model/sellPricing.ts`), a `topSeller` badge label (`web/src/components/profile/hero/ProfileHeroIdentity.tsx`).

**What is genuinely missing or wrong** is the following six items.

### 5.1 Publish the ranking and promotion rulebook as a generated product surface

**Gap, verified:** `/help` is a single `page.tsx`, and a grep for `ranking` across `web/src/app/help` returns **zero** matches — the term appears only in ranking-implementation code, never in member-facing policy copy. Thryftverse also ships `/terms` language about "Fees for promoted listings" without any member-facing statement of what promotion does to ordering.

Depop publishes eight named ranking inputs, the sort-override rule, the paid-lane rules, and "no other factor is for sale" [LIVE help 9422984899985]. Thryftverse should match that, with one addition Depop does not have: Thryftverse already has `FeedExplanationSheet` per item, so the rulebook and the per-item explanation can share one source.

Build:
- `/help/ranking` — every ranking input **by name**, the honest statement that weights are personalised, and the rule that revealed behaviour overtakes stated preferences as history accrues.
- `/help/promotion` — that promoted tiles are labelled (the contract already carries `disclosure`), that they are ordered in a **separate lane** so a member's chosen sort is never overridden, and that **no organic position is for sale**. These three sentences are the pre-commitment that keeps the promoted product defensible; they cost nothing to write and cannot be back-filled after a seller complains.
- `/help/verification` — that a verification tier or badge has **zero** organic ranking effect, which is only credible because §5.6's programme is threshold-based rather than purchased.
- **Generate all three from the ranker's own constants** (`web/src/lib/api/services/recommendations.ts`, `web/src/components/home/rankFeed.ts`, and the promotion fields already on the domain contract in `web/src/lib/contracts/domain.ts`) so the document cannot drift from the code. A hand-written doc rots in one sprint and becomes a false claim — which is a worse defect than having no doc.

### 5.2 Turn offer and dispute timing into named policy constants

**Gap, verified:** `web/src` contains **no** `OFFER_*_DAYS`, no offer-window constant, and no resolution-ladder constant of any kind (grep for `OFFER_.*DAYS|offerWindow|disputeWindow|RESOLUTION_|raiseIssue` returns nothing). The only offer timing in the tree is fixture data — `offerExpires(26)`, `(20)`, `(22)`, `(30)` in `web/src/lib/data/fixtures-commerce.ts`, i.e. **hour-scale** windows.

Depop standardises **14 days** for seller response and **14 days** for buyer purchase after acceptance, one active offer per buyer per item, one active offer per buyer on the sell side, multi-accept with first-come-first-served, no cross-border offers, and no sell-side offers on multi-size listings [LIVE help 4412315779345 + 15495796917777].

Build:
- One exported constant set (`OFFER_SELLER_RESPONSE_DAYS = 14`, `OFFER_BUYER_PURCHASE_DAYS = 14`, `ISSUE_RAISEABLE_AFTER_DAYS = 5`, `SELLER_RESPONSE_HOURS = 48`, `SNAD_CLAIM_WINDOW_DAYS = 30`) consumed by fixtures, the offers surface, countdown copy, notification scheduling and the dispute thread — the same "one canon" discipline DESIGN-SYSTEM.md already imposes on protection windows. Hour-scale fixtures will otherwise leak into a demo and misrepresent the product as a flash sale.
- **One active offer per member per listing** enforced server-side *and* mirrored as a disabled-state affordance, not a validation error on submit.
- **Multi-accept semantics** on the sell side, with the explicit statement that the listing remains purchasable at list price until someone actually buys.
- The two scope cuts — country-bounded offers and no offers on multi-size listings — because both otherwise produce dead-end negotiations that look like bugs.

### 5.3 Decide the promotion pricing model deliberately, and publish the definition of "view"

**This is a real product-model divergence, not a missing feature.** Thryftverse sells promotion as a **per-day budget** — `web/src/components/seller/PromoteListingSheet.tsx` confirms the model in its success toast, which interpolates `formatPrice(budgetGbp)` followed by `/day`. Depop charges **nothing until the item sells**: 12% (UK/US) on the sale price, with a **28-day impression-attribution window**, where a "view" is *seeing the labelled tile* — "The buyer doesn't need to click on the tile - simply seeing it counts as a view" — and the fee still applies if the seller stopped boosting before the sale [LIVE policy 9253129255569].

A day-budget model collects revenue from impressions that never convert; a fee-on-sale model collects only from outcomes. That is a seller-perceived-risk difference, and it is the single most quotable sentence in Depop's advertising policy. If Thryftverse keeps the day-budget model, it must still:
- define "view"/"impression" in writing where the seller buys the promotion, and
- state the attribution window in which a promoted impression can be credited to a sale.
If Thryftverse adds a fee-only-on-sale tier, it inherits Depop's two hardest fairness properties for free: the seller cannot lose money on a boost that did not sell, and refunds must reverse the boost fee along with everything else.

Either way, the promoted tile needs a visible label bound to the existing `disclosure` field, and — per §5.1 — promoted inventory must never silently reorder organic results or override the member's sort.

### 5.4 Make the bundle discount server-authoritative, and let sellers set the tier

**Correction to my own first pass:** bundles are not missing. The BundleBuilder, the PDP upsell row, the bag and checkout ledgers all exist. The defect is narrower and is documented by the code itself:

- `web/src/components/bag/useBagWorkflow.ts`: the discount is applied only when `DATA_MODE !== 'live'` — "the backend applies no bundle discount".
- `web/src/components/bundle/BundleTray.tsx`: "Live: no server-applied bundle discount exists, and postage can't be…".
- `web/src/components/checkout/OrderSummary.tsx` exposes `bundleCharged`, defaulting to a fixture-only `−£` line that is omitted in live mode.
- `web/src/lib/data/fixtures.ts` records that the **mobile** app "ships no percentage bundle discount" and that the only seller control is a binary "bundle discount on postage" toggle (`postagePreferences.bundleDiscount`, surfaced at `/settings/postage`).

So Thryftverse currently advertises a bundle benefit in fixture mode that the server will not honour in live mode — which is precisely the class of contradiction DESIGN-SYSTEM.md forbids. Depop's model is server-authoritative and seller-configured: a percentage off when buying 2+ items **or** a combined-shipping incentive, applied "automatically at bag and checkout", advertised by an auto-rendered shop banner, with per-item reviews and sale counts preserved [LIVE help 360017585774].

Build: extend the existing postage preference into a bundle **offer** object (`discountPct` | `combinedShipping`), apply it in the server-side bag/checkout pricing path so live mode and fixture mode agree, render the shop banner from the same object, and keep per-item review and sale-count attribution through the bundle.

### 5.5 Ship the dispute ladder as numbers, not as prose

Thryftverse has `/appeal`, `/buyer-protection`, `/orders` and `/support`, but no published numeric ladder and no constants behind it (§5.2). Depop's is fully specified, and its most aggressive clause is one most marketplaces never dare publish: raise only after **5 days** → seller has **48 hours** → **"If the seller doesn't respond within 48 hours … the dispute will not be escalated to Depop Support, and you will be refunded"** → platform escalation → **30-day** claim window → the item must be retained [LIVE help 4417835938577].

Surface each number where it binds: the "you can raise this in N days" state on the order, the live 48-hour seller countdown in the resolution thread, the 30-day window printed in the receipt, and the auto-refund outcome as its own terminal state with its own copy — not folded into a generic "resolved".

### 5.6 Give the existing `topSeller` badge a threshold-based programme behind it

A `topSeller` label already exists in `web/src/components/profile/hero/ProfileHeroIdentity.tsx` and seller standards badges are declared in `web/src/lib/api/services/sellers.ts` (`topSeller/fastShipper/responsive/…`). What is missing is the **qualification programme**: published thresholds, progress state, and a benefit a seller can feel.

Depop publishes: held for **3 consecutive months** — £/$1,000 monthly sales (A$2,000), **4.5** lifetime rating, disputes **under 3%** of lifetime sales, **50+** new listings per month, ToS adherence → verified badge, **payout on sale rather than on delivery**, priority support, featured opportunities [LIVE]. Thresholds as data; progress rendered in `/seller-hub/analytics`; **instant payout on sale as the headline benefit** (it is the only tier benefit a seller feels within a week); and the §5.1 "tier does not affect organic ranking" clause published alongside it.

### 5.7 Two asymmetries to close in Thryftverse's favour, deliberately

- **Visual search and the "first photo" rule.** Depop's Visual Search is **iOS-only** and matches against **the first photo on the listing** [LIVE help 50943127471377]; Thryftverse already serves `/search/visual` on web with facet counts, so it is ahead on availability. The action is therefore not to build visual search but to **make the seller-facing rule actionable**: tell sellers in the composer that photo one is the match target, and put that instruction where the cover image is chosen — the same place Depop's own seller guidance points.
- **No-printer shipping and auto parcel size.** Depop's answer to "I have no printer" is an emailed **QR code** plus a parcel size "recommend[ed] … based on your listing information", removing the need to weigh the item, with both sides tracking and a £250 seller-protection cap [LIVE depop.com/gb/shipping/]. Thryftverse has `/seller-hub/fulfilment/label`; match exactly two specifics — QR-based drop-off and a parcel-size recommendation computed from the listing's category and attributes — because both delete a step the seller would otherwise have to guess.

### 5.8 What not to copy

- **Do not copy the "Buyer Protection" / "Depop Protection" split.** Depop renders "All purchases through Depop are covered by Buyer Protection" on the PDP while the homepage, help centre and safety page all say "Depop Protection" [LIVE]. Thryftverse's Trust grammar §1 already mandates one protection-copy canon; treat any drift between the PDP trust block, `/buyer-protection`, checkout and the receipt as a release blocker.
- **Do not copy stale fact surfaces.** Depop ships 49M items on the homepage and 68M on the newsroom facts page, and "1.1M new listings/day" against "600,000" [LIVE]. Render catalogue counts from one live counter with one definition of "new listings per day", or state no count at all.
- **Do not copy a fixture-only benefit.** Thryftverse's own bundle discount currently exists in fixture mode but not in live mode (§5.4). Any advertised saving the server will not honour is the same defect class as Depop's two-name protection promise, just wearing different clothes.
- **Do not treat Depop's follower graph as a benchmark.** It could not be verified (§2.8). Design `/profile` from Thryftverse's own material — creator analytics, collections, moodboards, storefront board — rather than implying parity you cannot evidence.

---

## 6. Sources (full URLs, one per line)

https://investors.ebayinc.com/investor-news/press-release-details/2026/eBay-to-Acquire-Depop-from-Etsy/default.aspx
https://investors.ebayinc.com/investor-news/press-release-details/2026/eBay-Completes-Acquisition-of-Depop/
https://dataconomy.com/2026/02/19/etsy-sells-depop-to-ebay-to-focus-on-its-primary-marketplace/
https://news.depop.com/depop-launches-bold-new-brand-campaign-where-taste-recognizes-taste/
https://news.depop.com/depop-makes-selling-free-in-australia-helping-people-earn-more-from-fashion-resale/
https://news.depop.com/company-news/depop-launches-ai-powered-listing-from-one-photo/
https://news.depop.com/company-news/depop-and-spotify-unite-to-launch-partnership-celebrating-the-next-generation-of-music-style-and-cultural-discovery/
https://news.depop.com/company-news/
https://news.depop.com/who-we-are/facts-and-figures/
https://news.depop.com/media-centre/
https://www.further.group/work/depop
https://www.creativereview.co.uk/depop-rebrand-designstudio/
https://www.depop.com/gb/
https://www.depop.com/gb/category/womens/tops/
https://www.depop.com/products/trfndcraft-message-me-for-sizing-please-6dae/
https://www.depop.com/gb/start-to-sell/
https://www.depop.com/gb/sell/
https://www.depop.com/gb/shipping/
https://www.depop.com/safety/
https://www.depop.com/gb/sellers/top-seller-program/
https://www.depop.com/blog/introducing-outfits/
https://www.depop.com/blog/grow-your-shop/
https://depophelp.zendesk.com/hc/en-gb
https://depophelp.zendesk.com/hc/en-gb/articles/9422984899985-How-Depop-ranks-search-results-and-recommends-listings
https://depophelp.zendesk.com/hc/en-gb/articles/9253129255569-Boosted-Listings-Policy
https://depophelp.zendesk.com/hc/en-gb/articles/360050410093-Improving-the-search-ranking-of-your-items
https://depophelp.zendesk.com/hc/en-gb/articles/50943127471377-How-to-use-Visual-Search-on-Depop
https://depophelp.zendesk.com/hc/en-gb/articles/360019648117-Saved-Searches
https://depophelp.zendesk.com/hc/en-gb/articles/4412315779345-Make-Offer
https://depophelp.zendesk.com/hc/en-gb/articles/15495796917777-Send-Offer
https://depophelp.zendesk.com/hc/en-gb/articles/4417835938577-Resolution-Centre-for-buyers
https://depophelp.zendesk.com/hc/en-gb/articles/360038461713-Depop-Protection-for-buyers
https://depophelp.zendesk.com/hc/en-gb/articles/360019750898-How-to-buy-and-sell-safely-on-Depop
https://depophelp.zendesk.com/hc/en-gb/articles/360017585774-Bundles
https://depophelp.zendesk.com/hc/en-gb/articles/8608273715217-Listing-on-web
https://depophelp.zendesk.com/hc/en-gb/articles/8579600880529-How-to-price-your-item
https://depophelp.zendesk.com/hc/en-gb/articles/360001791127-Seller-fees-and-charges
https://depophelp.zendesk.com/hc/en-gb/articles/21752555753361-What-is-the-Marketplace-fee
https://depophelp.zendesk.com/hc/en-gb/articles/39142525420689-Outfits
https://depophelp.zendesk.com/hc/en-gb/articles/360019016817-Shop-Stats
https://depophelp.zendesk.com/hc/en-gb/articles/360026586654-Latest-app-versions
https://apps.apple.com/gb/app/depop-buy-sell-clothes/id518684914
https://talent.octopusventures.com/companies/depop/jobs/71079582-senior-web-engineer
https://talent.octopusventures.com/companies/depop/jobs/60714161-senior-ui-designer-12-month-ftc
https://talent.octopusventures.com/companies/depop/jobs/63577676-android-engineer
https://depopcareers.com/
https://depopstatus.com/
http://web.archive.org/web/20250506103840/https://engineering.depop.com/monitoring-depop-d5331573b13e
http://web.archive.org/web/20250105182017/https://engineering.depop.com/
https://engineering.depop.com/codebase-snapshot-the-depop-website-in-2023-6132cd6f7dd2
https://baymard.com/research-articles/explain-industry-specific-filters
https://baymard.com/research-articles/current-state-product-list-and-filtering
