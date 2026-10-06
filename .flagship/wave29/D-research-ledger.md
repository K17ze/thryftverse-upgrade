# Wave 29 · Track D — Competitor UI/UX Research Ledger
**ThryftVerse flagship audit input · Compiled 2026-10-06 · All "current state" claims from live web research**
Evidence classes: **[P]** primary doc/official changelog · **[O]** official blog/newsroom · **[S]** secondary analysis/trade press · **[C]** community report · **[I]** inference

---

## 1. COMPETITOR CURRENT STATE

### Depop (now eBay-owned)
- **Big context:** eBay completed acquisition of Depop from Etsy on 2026-07-30 (~$1.2B). eBay publicly commits to "preserve Depop's strong brand, community, and product experience." (investors.ebayinc.com press release 2026-07-30, investors.etsy.com — **[P]**)
- **Tile/grid:** Instagram-like photo grid; home is a feed mixing followed sellers + algorithmic suggestions; like/save/follow are the primary tile actions. Search results redesigned (bigger imagery, 3-grid retained). (gummble.com marketplace teardown 2026; Depop Design Medium — **[S]/[O]**)
- **Discovery:** Explore tab = thumbnail grid organized by style tags/trending aesthetics. Explore feed weights buyer-to-seller affinity + freshness; "Similar items" carousel on listings uses visual similarity. (underpriced.app Depop algorithm guide 2026 — **[S]**)
- **PDP buy box:** prominent Buy button; social layer (follow/history) acts as the trust mechanism before PDP. (gummble — **[S]**)
- **Seller profile:** IS the product — avatar, bio, style descriptors, follower count, avg rating, Shop vs Sold tabs. **[S]**
- **Offers:** Make Offer button next to Buy; seller has 24h to accept/decline/counter, else expires; one active offer per item; Offers tab in Inbox tracks Pending/Accepted/Declined/Expired; buyer has 24h to purchase after acceptance. Send Offer (seller-initiated): suggested discounts to people who liked item, one or all likers, 14-day expiry, Auto-respond option. (depophelp.zendesk.com articles 4412315779345, 15495796917777 — **[P]**)
- **New:** "Outfits" — in-app shoppable moodboard/collage styling tool using real marketplace inventory, saved in Likes & Saves, shareable to IG/Pinterest. (news.depop.com, Sept 2026 — **[O]**) AI one-photo listing (category/color/brand/description autofill) + pricing guidance. (news.depop.com — **[O]**)

### Vinted
- **Strategy over surface:** no dramatic redesign in 2026; weekly releases all read "fine-tuned/simpler experience." Real moves are scale: US launch Jan 2026, electronics/homeware/collectibles categories, EUR 1.1B revenue (+38%), Vinted Go logistics + Vinted Pay. (whatsnew.fyi changelog 26.37.0 2026-09-21; Reuters 2026-04-09 — **[P]/[S]**)
- **Nav:** bottom tab bar with labeled icon+text tabs (Home, Sell "+", etc.) — discoverability noted in Sep 2026 design critique. (ixd.prattsi.org 2026-09-09 — **[C]**)
- **Tile/carousel:** image carousels with dot indicators + swipe-end constraint on PDP; listing tiles are photo + price + size/brand overlay + heart. Catalog/browse criticized as redundant with Home search. **[C]**
- **Trust:** Buyer Protection fee paid by buyer; prepaid labels + carrier/pickup-point choice; Item Verification (~GBP 10, London/Hamburg centers, 6,000 brands, 22 authenticators + 200 online verifiers) for luxury. (Vogue Business — **[S]**)
- **Transferable:** labeled tab bar; pickup-point shipping selector; buyer-pays-protection-fee model surfaced transparently; tile minimalism (photo/price/size).

### eBay
- **View Item (PDP):** full modernization program (page gets 250M views/day, first intentional rewrite in ~10yrs) — larger image modules, content ordered by buyer-importance hierarchy, seller info "accessible throughout." Oct–Nov 2025 test moves seller description ABOVE ad rows and item specifics; possible AI-generated description summary in right column. (innovation.ebayinc.com; valueaddedresource.net 2025-10-31 — **[O]/[C]**)
- **Search/SRP (redesign rolled out Aug 2024, still current):** "Shopping View" full-width no-sidebar-ads grid for visual categories; larger hi-res uniform tiles, rounded corners; redesigned filter dropdowns; centralized delivery/shipping options; interactive price-range histogram filter. (innovation.ebayinc.com 2024-08-08 — **[O]**)
- **AI-native listing:** "next generation" Magical Listing (Q4 2025 rollout, default for new/reactivated listers US iOS/Android): camera guides which photos to take, agents generate title/category/item specifics, real-time pricing recommendations -> +50% listings per lister. (eBay Q4 2025 earnings via mlq.ai, valueaddedresource — **[S]/[P]**)
- **Auction/live:** iOS 26 Live Activities — lock-screen real-time updates in final 10 min of auction, 4x CTR vs push. eBay Live GMV grew 8x YoY (Q2 2026); simulcasting launched; Apple visual intelligence integration for camera->listing search. (diginomica, valueaddedresource Sept 2026 — **[S]**)

### Grailed
- **May 2026 Patch Notes v1 (first quarterly public changelog):** commission cut to 6% (<$120 sales, min $1.99); Account Health score (Excellent/Good/At Risk/Restricted) directly tied to listing visibility; purged 3M+ stale listings (>2yrs, inactive sellers); Trending sort restored; AI-assisted listing beta (photo->category/size/color/style autofill). (grailed.com/drycleanonly/patch-notes-v1; shopfront.app analysis — **[O]/[S]**)
- **Offers:** binding buyer offers; seller-initiated offers to last ~100 favoriters, min 10% discount, <=2 per listing / 10 per day / once per 24h; buyer can buy, counter, or message. (oneshop tools blog — **[S]**, mechanics consistent w/ official flow)
- **Merch:** Grail Sale A/W '26 — platform-wide limited-time discount events segmented (Most Favorited, Deepest Discounts). (grailed.com homepage, accessed 2026-10-06 — **[P]**)

### Vestiaire Collective
- **PLP philosophy (current baseline):** de-cluttered tiles — removed seller badge, like counter, shipping option; hid filters on scroll; went from 2 -> 4 items per screen. Took a YEAR of A/B tests; lesson: test the whole hypothesis, not one-attribute deltas. (Vestiaire Connected Medium, Feb 2023 — older but describes shipped baseline — **[O]**)
- **New CPO/CTO (Mar 2026) + "Smart Listing":** AI identifies brand/material/color/model from one photo, generates description — goal 5min -> 1min listing. AI photo enhancement (background/lighting/shadow) that explicitly NEVER alters product condition/defects. (fashionunited.com Aug 2026 — **[S]**)
- **ChatGPT app in development** for agentic-commerce discovery ("learning phase"). **[S]**
- **Transferable:** strict tile restraint; trust via authentication (not badges); AI listing assist + AI image normalization with a "never hide defects" fidelity rule — important ethics stance for resale.

### Etsy
- **"Algotorial" discovery (2025->2026 rollout):** app home = curated Collections by trend/aesthetic/occasion ("Island Luxe," "Literary Girl") — human experts seed ~50 listings -> ML expands to ~1,000 -> LLM checks cohesion/quality. Personalized rows below editorial units. (etsy.com/news — **[O]**)
- **Conversational/agentic:** first Instant Checkout partner in ChatGPT (Sept 2025); Etsy app in ChatGPT beta (@Etsy prompts, in-conversation results) — treating AI platforms as discovery channel. (etsy.com/news — **[O]**)
- **Offers:** Make an Offer tool — seller sets max discount threshold; buyer gets preset % chips (10/15/20%) or custom; below-threshold offers rejected instantly with "make another offer"; accepted offer -> 48h to complete purchase; non-binding, item not reserved. USD-only, not in seller app. (help.etsy.com — **[P]**)
- **PDP tone:** "emotional layer" — lifestyle photos, shop name/avatar prominent + follow, signals "a real person made this." (gummble — **[S]**)

### Whatnot
- **Live UI systems (current):** pre-bids before shows with status lifecycle in Activity tab -> "Bids" (Winning/Outbid/Expired/Won/Lost); seller Live Shop Auctions tab gets Pre-Bids filter to pick run order by demand. (blog.teamwhatnot.com — **[O]**)
- **Gamified retention:** Giveaways (5-min timer, Standard/Follower-Only/Buyer-Appreciation types, must be in show to win); Rewards Club per-seller loyalty (Bronze->Diamond tiers, seasonal reset, crown icon in show); Points/Gems -> Points Shop -> Jumbotrons (public purchase celebration animations w/ name+avatar) and Reactions (double-tap). (help.whatnot.com — **[P]**)
- **Trust:** shipments >$500 auto-require signature (+$4.15, buyer opt-out voids refund eligibility); Shipment Scanner drop-off proof. **[O]**
- **ASO/UI style:** FOMO messaging, floating-UI screenshots, caption-heavy. (appscreens.store — **[S]**)

---

## 2. PLATFORM / TECH CURRENT STATE

- **Next.js 16 (GA 2025-10-21/22):** `cacheComponents: true` unifies PPR + `use cache` + dynamicIO — **PPR is no longer a separate flag; Cache Components implement it as default App Router behavior**. Model: dynamic-by-default; prerendered static shell served instantly, Suspense-bound dynamic content streams in. New APIs: `updateTag()` (read-your-writes), `refresh()` (uncached data like live counts/notifications), `revalidateTag()` takes cache-life profile. `proxy.ts` replaces `middleware.ts`. Turbopack stable + default; React Compiler stable (opt-in, not default); layout dedup + incremental prefetching in router; devtools MCP. (nextjs.org/blog/next-16; docs cacheComponents — **[P]**)
- **Next.js 16.3 (announced, "almost here"):** "Instant Navigations" — per-navigation choice: **Stream** (`loading` shell instantly, content streams), **Cache** (`use cache` instant previously-rendered UI), or **Block** (traditional). Requires cacheComponents; will become default in a future major. (nextjs.org/blog/next-16-3-instant-navigations — **[P]**)
- **React 19.2 (2025-10-01):** `<Activity>` modes visible/hidden — hidden keeps state, unmounts effects, defers updates (use for pre-rendered off-screen feeds/tab caches); `useEffectEvent` (stable non-reactive callbacks; needs eslint-plugin-react-hooks latest); `cacheSignal` (RSC cache-lifetime AbortSignal); SSR **batches Suspense boundary reveals** before first paint (smoother PPR reveal, better FCP feel); `resume`/`resumeAndPrerender` partial-prerender APIs. (react.dev blog + GitHub v19.2.0 — **[P]**)
- **Security:** CVE-2025-55182 ("React2Shell") affects React 19.0.0-19.2.2 — pin latest patched release before adopting. (makerkit guide — **[S]**; verify exact patched versions)
- **Tailwind v4 (current 2026 line):** CSS-first config — `@import "tailwindcss"` + `@theme` tokens (each token -> CSS var + utility); JS config only via `@config` (ignores corePlugins/safelist). Auto content detection (skips .gitignore'd paths — add `@source` for them). Cascade layers emitted (`theme, base, components, utilities`) — **unlayered global CSS beats utilities**; put resets in `@layer base`. Container queries, `@starting-style`, `color-mix()`, `field-sizing` native. Pitfalls: `@theme inline` bakes values -> breaks runtime dark-mode switching (use two-stage raw-channel vars + non-inline @theme); renamed defaults (shadow-sm->xs, ring 3px->1px). (llmbestpractices.com, talkingtech.io, tomodahinata — **[S]**)

---

## 3. UX EVIDENCE (2025–2026)

1. **Product list quality is still poor industry-wide:** 58% of sites "mediocre" or worse on Product List UX (Baymard 2025 benchmark, 21k+ parameters, 170+ sites). baymard.com/blog/current-state-product-list-and-filtering **[S-primary-research]**
2. **Tile essentials:** 5 attributes users require to evaluate list items — price, title/type, thumbnail, ratings avg+count, variations; 64% of sites fail consistent-attribute presentation; separate elements must be visually distinct (40% fail). baymard.com/research-articles/product-listing-information, list-item-design-ecommerce **[S-primary]**
3. **Thumbnails:** provide 3+ thumbnails per list item where possible — 80% don't. Also: combine product variations into ONE list item (42% don't). (2025 list-UX article) **[S-primary]**
4. **Filtering:** allow multi-select OR logic within same filter type (15% still don't); 2024 research update **revised guidance toward caution on horizontal filter toolbars** — prefer sidebar on desktop; use visual filters (swatches) for visually distinct attributes; Size filter near top + expanded. baymard.com/research-articles/allow-applying-of-multiple-filter-values; product-finding-2024-launch **[S-primary]**
5. **Price grammar:** strikethrough original + bold/color-differentiated sale price; group ALL offer info near price (badge, % off, $ saved, qualifying date); sitewide discount badges belong next to price. 18%+ sites have >=1 discount-display pitfall. baymard.com/research-articles/product-page-price-discounts **[S-primary]**
6. **PDP trust:** display/link return policy in main PDP content — 44% don't; 15% of shoppers abandoned orders in past quarter over unsatisfactory returns. baymard.com/research-articles/current-state-ecommerce-product-page-ux (2026 benchmark: 62% mediocre-or-worse PDP UX) **[S-primary]**
7. **Empty/no-results:** ~50% of sites' no-results pages are dead ends; "search tips" alone fail — effective pages offer query suggestions, category paths, popular content (699-example catalog). baymard.com/blog/no-results-page **[S-primary]**
8. **Skeletons — evidence MIXED, flag it:** NN/g endorses skeleton screens for full-page loads (reduce perceived wait, preview layout, cut CLS) but ACM ECCE and Viget tests found NO significant perceived-speed advantage over spinners; skeletons hurt when shapes don't match final content or waits are very short. Consensus: content-shaped placeholders for >~1s waits; spinner fine for short/generic waits; don't skeleton indiscriminately. nngroup.com/articles/skeleton-screens; viget.com/articles/a-bone-to-pick-with-skeleton-screens; dl.acm.org/10.1145/3232078.3232086 **[S-primary + community-test — conflicting]**
9. **Latency/transparency:** 39% abandon for surprise extra costs; 21% for too-slow delivery — show full fees + delivery DATES (not speeds) early in flow. baymard.com/learn/reduce-cart-abandonment **[S-primary]**

---

## 4. ANTI-AI-DESIGN CONSENSUS (Oct 2026)

- **Two convergence waves documented.** Wave-1 tells: purple->blue gradient, Inter/Geist everywhere, cream #faf8f4, gray-400/500 low-contrast body text, hero eyebrow pill, 3-icon-card grid, em-dashes everywhere, fade-up-on-scroll on everything. (github.com/claudiusararu/unslop-ui-skill — ~100-tell catalog — **[C]**)
- **Wave-2 (agents evading wave-1 bans):** cream + terracotta (~#D97757, Anthropic's own accent — flagged in Anthropic's official frontend-design skill update 2026-09-03), near-black #0B0B0B/#111 + single acid-green/vermilion accent, broadsheet hairlines, tracked-out ALL-CAPS eyebrow labels, `//` prefixes, JetBrains Mono for small labels, pulsing "active" badges that never change state, fake "verified" ticks. (capitalandcompute.net/blog/fix-ai-slop-design; tim-schipper.nl — **[C]**; Anthropic skill itself is **[P]**)
- **Consensus definition:** slop = statistically-average version of every decision; 4+ tells on one page = "centroid look." Banning one default set just moves output to next-most-probable set -> need BOTH a written design direction (Design.md/brief) AND mechanical enforcement (CI detectors: avoid-ai-design exits 2, Gesso 73 rendered-HTML rules). (solodesign.cc, uxskill.laithjunaidy.com — **[C]**) -> Aligns with our AGENTS.md anti-AI policy; audit checklist should now include wave-2 tells.

---

## 5. SO WHAT — 10 most actionable findings for ThryftVerse

1. **Tile anatomy: photo + price + size + like is the resale norm; every extra attribute loses A/B tests.** Vestiaire removed seller badge/like counter/shipping and won. Keep tiles ruthlessly minimal; move trust to PDP.
2. **Search relevance ranks behavior (likes, adds, views) + completeness — listing age is a weak factor.** Depop's published 8-factor model: relevance > popularity > location > buyer habits > seller history > boost. Design facets for attributes users actually filter: size, brand, condition, price.
3. **Offer flows are a solved pattern — copy the state machine, not the pixels:** 24h accept/decline/counter -> expiry; one active offer/item; dedicated Offers tab with Pending/Accepted/Declined/Expired statuses; accepted-offer purchase window (24–48h); seller-initiated offers to likers with min-discount floor (Grailed 10%, Etsy 10/15/20% chips).
4. **AI listing-from-photo is table stakes in 2026** (eBay next-gen Magical Listing +50% listings/lister, Vestiaire Smart Listing 5->1min, Grailed beta, Depop). Two differentiators: camera-guided photo capture (eBay) and "never alter product condition" fidelity rule (Vestiaire) — adopt both.
5. **Live shopping = retention systems, not just video:** Whatnot's pre-bid lifecycle statuses, giveaway timer types, per-seller loyalty tiers, Jumbotron purchase celebrations, double-tap reactions are the product. eBay's lock-screen Live Activities in final 10 min (4x push CTR) is the killer re-engagement pattern.
6. **Next.js 16 Cache Components = the flagship-feel unlock:** static shell instant + streamed dynamic zones via Suspense; `refresh()`/`updateTag()` for live bid/offer states; 16.3 Instant Navigations (stream-vs-cache per link) is the trajectory — build the nav model around it now.
7. **React 19.2 `<Activity>` is the tab/feed state-preserver** (hidden feeds keep scroll+state, effects unmount); SSR Suspense reveal batching makes PPR feel native; `useEffectEvent` for live-event handlers (bid sockets) kills effect-reconnect bugs.
8. **Price grammar:** strikethrough original + distinct sale price + %-off badge + $-saved + date, all clustered at price — Baymard says this grammar is unambiguous; surface fees (buyer protection) transparently early (39% abandon for late fees).
9. **Empty states are conversion surfaces:** ~50% of sites dead-end no-results. Ship query suggestions + category paths + trending/ending-soon fallbacks; empty shop/feed states need an action, not an illustration.
10. **Anti-AI audit must cover wave-2 tells:** near-black+acid accent, cream+terracotta, eyebrow labels, `//` prefixes, always-on pulse badges, fake verified marks are now as flagged as purple-gradient/Inter. ThryftVerse's thrift-authentic voice is the moat — real media, honest condition, one accent, no decorative chrome.

**Conflicting/unverified flags:** skeleton-screen efficacy genuinely contested (NN/g pro vs Viget/ACM nulls) — use content-matched skeletons only for >1s waits. Etsy "algotorial" article undated on fetch (likely H1-2025; Retail TouchPoints says April). Grailed seller-offer mechanics from third-party tool blog, not Grailed docs. Vestiaire PLP source is Feb 2023 — baseline confirmed current but check for newer iterations.
