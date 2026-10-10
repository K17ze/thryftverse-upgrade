# Web UI/UX quality gap vs Pinterest / Depop / Vinted / eBay — research pass, 2026‑10‑09

**Scope:** the Next.js webapp (`web/`) only. Research deliverable — no implementation, **no visual/screenshots inspection**, no subagents.
**Method:** (1) online research current to October 2026; (2) code reading of the current `web/` implementation with file:line anchors; (3) delta against the existing benchmark set (`docs/research/uiux-parity-2026-10/01…05`, `95-parity-matrix.md`) so nothing here repeats work already done.
**Workspace:** root `C:\Users\User\Desktop\thryftverse-upgrade` · branch `feat/product-detail-contract-media-device-closure` · HEAD `cdd3e6d1` (2026‑10‑08) · AGENTS.md charter applies.

**Evidence grades used below**
- **[A]** measured in this repo's source (grep/read, reproducible).
- **[B]** observed on a competitor's own published surface (their site/help centre).
- **[C]** published research or standards text.
- **[D]** inference from [A]+[B]+[C] — stated as inference, with the reasoning shown.

---

## 1. Where the bar actually sits (October 2026)

### 1.1 Depop's live web information architecture [B]

Read directly from `depop.com`'s own navigation markup (June‑2025 product release page, live nav as of 2026‑10‑09). The discovery spine Depop actually ships is not "categories + search" — it is a **layer of named browse objects**:

| Object type | Live examples from their nav | URL shape |
|---|---|---|
| Category × gender × age band | Women/Men/Kids, Plus Size, `Baby (0-12m)`, `Toddler (1-3y)`, `Child (4-12y)`, `Teen (13-16y)` | `/gb/category/…`, `/gb/explore/uk-kw-age-baby/` |
| **Brand pages** | `Levi's`, `Carhartt`, `Dr. Martens`, `Nike`, `Stüssy`, + `/gb/brands/a-z/` | `/gb/brands/levi-s/` |
| **Era edits** | `'80s`, `'90s`, `'00s`, `2010s` (per gender) | `/gb/explore/90s-womenswear/` |
| **Trend / item edits** | `Rugby shirts`, `Baguette bags`, `Cashmere cardigans`, `Lace up boots`, `Babydoll dresses`, `Vintage wool coats`, `summer-trends-2026` | `/gb/explore/rugby-shirts-trending/` |
| **Material & colour edits** | `Scuba`, `Silk`, `Teal`, `Hot Pink` | `/gb/explore/silk/` |
| **Price-band edits** | `Under £10`, `Under £20`, `Under £50`, `Under £100` | `/gb/explore/under-50/` |
| Facet‑prefixed nav | every Sale link carries the discount facet in the URL | `?isDiscounted=true` |
| Attribution on every nav link | `?moduleOrigin=meganav` on all of them | — |

Same page also confirms the seller-side bar: **Photoroom photo editing built into the listing flow** ("adjust lighting, customise backgrounds… keep every listing on-brand"), **Boost Shop** ("can increase chances of selling by 25%"), **Shop stats dashboard**, and **CSV bulk upload / desktop listing at scale**. [B]

Why it matters: the mega-nav *is* the discovery product. It converts "I want something like… I don't know the words" into a clickable object with its own landing page, its own SEO surface, and its own merchandising slot. That is the structural difference between a marketplace with a good grid and one that feels like Pinterest‑class discovery.

### 1.2 Pinterest's visual-search surface (Pinterest's own help centre) [B]

`help.pinterest.com/en/article/use-visual-search-features` states the shipped capability set:

- "Search by individual objects in a Pin: **select and zoom in on specific parts** of an image to search for Pins featuring similar items."
- "Shop for items: **select objects** in a Pin and … see similar items available to buy."
- "Narrow your search: **select suggested keywords or use refinements**."
- "**Cut out objects** and add them to your collages."
- Closeup flow: "Tap the **magnifying-glass-sparkle icon** … Searchable or shoppable items in the Pin will **glow**. Tap any glowing item … Pinch to **zoom** to search specific areas of the image and see recommendations based on what is in view." [B]

Two design decisions to note, not the ML behind them: (a) the affordance is **attached to the image**, always present, and legible before first use; (b) the result of visual search is not only a result list — it is a *refined query* (suggested keywords + refinements) and a *reusable object* (the cut-out that goes into a collage).

### 1.3 Baymard 2026 product-page benchmark [C]

Baymard's 2026 Product Page UX benchmark (155+ sites, 30 000+ scored surfaces):

- **48 %** of desktop and **38 %** of mobile sites reach "decent or good" Product Page UX; **52 %** desktop / **62 %** mobile / **64 %** app benchmark as mediocre or worse.
- Cart abandonment mean **70.22 %**; **15 %** of shoppers abandon because **the returns policy was not satisfactory**.
- The 2026 framing is a *confidence system*: specification completeness → return anxiety → conversion quality. Answers must sit **at the decision point** (price, variant selection, shipping expectation, add-to-cart), not in FAQ/help/footer. [C] (https://baymard.com/blog/current-state-ecommerce-product-page-ux, https://baymard.com/lists/cart-abandonment-rate)

For a 1‑of‑1 resale catalogue this is the highest-severity external finding: fit/size/material uncertainty is exactly the category risk Baymard names, and a "spec block by category" is a *design-system* problem, not a copy problem.

### 1.4 The 2026 baseline UI toolkit (Interop 2026, authoritative) [C]

Interop 2026 focus areas — the features five browser engines are actively converging on, i.e. what flagship web UIs are being built with now: **anchor positioning**, **container style queries**, **`<dialog closedby>` + `:open` + `popover="hint"`**, **scroll-driven animations** (`animation-timeline`, `scroll-timeline`, `view-timeline`), **View transitions (same-document *and cross-document*, `:active-view-transition-type()`, `blocking="render"`, `<link rel="expect">`)**, typed `attr()`, **`contrast-color()`**, **custom highlights**, Navigation API (`precommitHandler`), CSS `zoom`, scroll snap, media pseudo-classes (`:playing`, `:paused`, `:seeking`…), `shape()`, plus investigation tracks for **JPEG XL** and cross-browser accessibility trees. (https://web.dev/blog/interop-2026) [C]

### 1.5 Cross-document view transitions + Speculation Rules are production-ready in 2026 [C]

A June‑2026 production report from a large retailer (single-practitioner field data — treat magnitudes as directional, direction as credible):

- Support as of 2026‑06: Chrome/Edge 126+, Safari 18.2+, Samsung Internet 27+; **Firefox still behind a flag** for cross-document. The `@view-transition { navigation: auto; }` rule is **silently ignored where unsupported → no polyfill, no feature detection**.
- Named-element morph (listing card → PDP hero) is "the real magic": assign the same `view-transition-name` **only to the clicked card** (via `pageswap`) and to the destination hero.
- Hard rules: name **leaves, never a list root**; **≤ 8–10 named elements per transition** (snapshot cost ≈ +40 ms on a 200-card listing); **reserve destination geometry first or CLS spikes**; do not name `position: fixed` chrome; transitions **do not run on bfcache restore** (`pageshow`/`event.persisted` fallback needed); keep animation **< 350 ms** for AT announcement margin; wire `prefers-reduced-motion` in both CSS (`animation: none` on `::view-transition-*`) and JS (`viewTransition.skipTransition()`).
- Paired with **Speculation Rules prerender** (`eagerness: "moderate"` — `eager` exhausts Chrome's ~10 concurrent prerender budget and silently drops later candidates): reported p75 **LCP 2.4 s → 0.35 s**, **INP 180 → 120 ms**, soft-nav perceived latency **1 100 ms → 180 ms**. Without prerender, "the transition is a lie" on 4G (Chrome aborts past its 4 s hold budget). With Next.js App Router, set `prefetch={false}` on animated routes so the navigation is a real document swap.

(https://webperfclinic.com/article/cross-document-view-transitions-mpa-2026) [C]

### 1.6 European Accessibility Act: the enforcement facts that bind this app [C]

This app is EU-deployed (`DEPLOYMENT-EU.md`), and its `/accessibility` statement makes a public conformity claim.

- EAA (Directive (EU) 2019/882) has applied to e-commerce since **2025‑06‑28**; the harmonised technical bar is **EN 301 549 → WCAG 2.1 AA**; the same grid applies in every member state — only the *document* and the *sanction* differ. [C]
- Mandatory **accessibility statement** stating the *exact* conformity status (fully / partially / not), known non-conformities, and a **feedback / enforcement route**; it is "the easiest breach for a regulator to spot". Country artefacts differ: **DE** = "Informationen zur Barrierefreiheit" (§14 BFSG), **FR** = RGAA-template statement. [C]
- National maximum fines: **IT €5 000–40 000**, **FR up to €50 000**, **DE up to €100 000**, **ES up to €1 000 000**; statement-only breach cited at up to **€25 000 in France**. [C]
- Enforcement state as of October 2026: regulator investigations and court orders rather than fines — France filed within days of the deadline, Germany's cease-and-desist system activated, Norway daily fines. An overlay widget (accessiBe/UserWay) "ticks none of these boxes". [C] (https://declareaccess.com/eaa-compliance-checklist-ecommerce, https://atyantik.com/blog/european-accessibility-act-enforcement/)
- The 24 e-commerce checks most often failed: contrast on **prices, struck-through prices and sale labels**; product-image alternatives; keyboard-usable checkout with **text errors that name the field and suggest a correction**; `autocomplete` tokens (WCAG 1.3.5); **review-and-correct before confirm** (3.3.4); live-region announcements of "added to cart"/"invalid promo"; focus visible **and never hidden behind a sticky bar** (2.4.7); **200 % zoom / reflow without cut-off content** (1.4.4, 1.4.10); **hover-revealed content dismissible / hoverable / persistent** (1.4.13); modal focus containment; variant selectors as real labelled form controls. [C]

---

## 2. Baseline-toolkit adoption table (measured in this repo) [A]

Same grep sweep over `web/src` (1 612 source files) and `packages/tokens/dist/globals.css`. This is not a criticism of taste — it is the platform layer the flagship-feeling interactions are built on.

| 2026 baseline capability | Present here? | Evidence [A] |
|---|---|---|
| View Transitions — same-document | **Partial** | `web/src/lib/transitions.ts` + `web/src/app/globals.css:1097-1112`: root-only group, "the ::view-transition group **never animates geometry** — no sliding"; 8 opt-in nav sites; reduced-motion triple-gated |
| View Transitions — `view-transition-name` (shared element) | **Absent** | 0 matches for `view-transition-name` in `web/src` |
| View Transitions — cross-document (`@view-transition`) | **Absent** | 0 matches |
| Speculation Rules API (prerender/prefetch) | **Absent** | 0 matches; matrix records "prefetch audit → deliberate zero" |
| CSS container queries / style queries | **Absent** | 0 matches for `@container` / `container-type` |
| Anchor positioning | **Absent** | 0 matches for `anchor-name` / `position-anchor` / `position-area` / `position-try`; menus position with manual `absolute` + pixel offsets (e.g. `SearchAutocompleteDropdown.tsx:47` `absolute inset-x-0 top-full mt-1.5`) |
| Native `<dialog>` / Popover API (`closedby`, `:open`, `popover="hint"`) | **Absent** | 0 `<dialog`, 0 `popover=`; `Sheet.tsx:145-146` hand-rolls `role="dialog" aria-modal="true"`; 0 `showModal` |
| Scroll snap | **Present, thoroughly** | 43 sites across rails (`ui/Rail.tsx:58`, `home/modules/*Rail.tsx`, `pulse/PulseFeed.tsx:190`) |
| `prefers-reduced-motion` | **Present** | 20 matches, including token layer (`packages/tokens/dist/globals.css:672,1034,1042,1075`) |
| `text-wrap` | **Partial** | `text-wrap: balance` in the token file (:842); no `pretty`; 1 use in components |
| `contrast-color()`, `prefers-contrast`, `interpolate-size`/`calc-size` | **Absent** | 0 matches; on-media contrast is hand-authored `scrim-*` tokens + detector 12 |
| Custom highlights (Highlight API) | **Absent** | match emphasis is DOM spans (`SearchAutocompleteDropdown.tsx:91-97`) |
| Media pseudo-classes (`:playing`/`:paused`) | **Absent** | video state handled in JS (`cards/TileVideo.tsx`, `MediaBadge`) |
| `content-visibility` | **Partial** | 2 sites only |
| Virtualized long lists | **Thin** | 3 mentions vs 24 `IntersectionObserver` infinite-load sites |
| JSON-LD structured data (`Product`, `Offer`, `ItemList`, `BreadcrumbList`, `AggregateRating`, `Brand`) | **Absent** | 0 matches for `ld+json` in `web/src` (sitemap/robots do exist) |
| `autocomplete` tokens on forms | **Present, correct** | 68 sites; checkout uses `shipping street-address`, `address-level2`, `shipping postal-code`, `cc-name/cc-number/cc-exp/cc-csc` (`checkout/AddPaymentSheets.tsx:137-330`) — satisfies EAA/WCAG 1.3.5 |
| Icon-only control names, live regions, `aria-pressed`, focus-visible | **Present** | 120 / 52 / 65 matches; plus CI gates `a11y:gate`, `anti-patterns.mjs` (17 detectors) |

Already at parity or deliberately divergent (do **not** re-open): tile hover-reveal quick actions (`cards/TileQuickActions.tsx:16-25` — Vinted reveal grammar, 44 px targets, `.quick-actions` capability gate), per-tile visual search entry (`TileQuickActions.tsx:122-145`), zero-result **recovery** with a surfaced spelling near-miss (`search/SearchRecovery.tsx:21-26`), facet URL contract + shareable filtered views (`filters/filterTypes.ts:7-18`), price histogram + dual-thumb slider, numbered bookmarkable pagination (documented divergence), truthfulness/fail-closed rules, token package + drift gate, dual-theme VRT, axe CI. [A]

---

## 3. The gap register (ranked by leverage, not by effort)

### G1 — No shared-element continuity between a tile and the PDP [A][C]

**Benchmark behaviour.** Pinterest's feed → Pin closeup reads as *one object being opened*: the pin you touched grows into the closeup. eBay's listing → PDP hero behaves the same way. The catalogue feels like a continuous space, not a series of documents.
**Why flagship.** Object permanence. When the object you selected visibly travels, the user's spatial model survives the navigation; working memory isn't re-spent re-locating context, and the wait is perceived as part of the object rather than as loading (Miller/Nielsen response budgets; Doherty threshold). The absence is not neutral — a hard cut after a precise pointer choice is one of the strongest "template site" tells.
**Current state.** `lib/transitions.ts` opts 8 nav sites into a **crossfade only**; `globals.css:1097` states outright the transition "never animates geometry". `view-transition-name` appears nowhere. No prerender, so the hold-time is unfilled. [A]
**Close it.** Cross-document view transitions (`@view-transition { navigation: auto }` on both sides, root-only by default), then one named pair per navigation: on `pageswap`, stamp `view-transition-name: listing-hero` on **the clicked tile only**; on the PDP, the same name on the gallery hero, with **reserved geometry already proven by the aspect-rung contract** (`W32-B` natural dims, `clampFeedMediaAspectRatio`) — which is precisely what prevents the CLS failure mode. Wire `prefers-reduced-motion` in CSS *and* `skipTransition()`; pair with Speculation Rules at `eagerness: moderate` for `/item/*`; keep ≤ 350 ms; never name fixed chrome; add the `pageshow`/`event.persisted` fallback for anything that currently runs on `pagereveal`. **Confidence: high** for the mechanism, **medium** for the exact magnitude until measured on our own field data.

### G2 — The PDP has no visual-search affordance, and the cut-out primitive doesn't exist [A][B]

**Benchmark behaviour.** Pinterest: on every closeup, a magnifying-glass icon; **shoppable/searchable regions glow**; pinch-zoom to search a sub-area; **cut an object out and put it in a collage**. [B]
**Current state.** Feeds have a bare magnifier per tile → `/search/visual?image=…` (`TileQuickActions.tsx:130-145`); mobile long-press seeds visual search from PDP/feed/live (wave 33‑D); multi-object `regions[]` (max 4) and server `refinementGuides` exist. **On the web PDP there is no such affordance at all** — 0 matches for `search/visual|visualSearch|Find visually similar` in `web/src/components/pdp`. And there is **no cut-out/background-removal pipeline** (`cutout|backgroundRemov` → 0 matches); `PhotoEditSheet` does crop/rotate/adjust/enhance only. [A]
**Why it's a real gap, not a missing feature.** The strongest visual-search trigger in a marketplace is the full-bleed hero on the detail page — the largest, best-rendered image, held at the moment of intent. We removed it exactly where it would earn most, and left it on 250 px tiles where the frame is smallest. Second: the cut-out is the *same primitive* Pinterest uses for collage and Depop/Photoroom uses for listing quality (see G12). One capability, three surfaces.
**Close it.** (1) Region overlay on `PdpGallery`/`PdpLightbox` reusing the existing `regions[]` contract — same grammar as the tile, "search this item"/"find similar to this part"; keep it truthful when no image exists (no affordance, no fabrication). (2) Treat a segmentation result as a first-class object that a moodboard can hold — this is the deferred **O5 cutout pipeline** in the parity matrix, and it is now blocking two surfaces instead of one. **Confidence: high** (code-verified absence + published benchmark behaviour).

### G3 — The "query‑free discovery" object layer is missing (brand pages, era/trend/material/price-band edits) [A][B]

**Benchmark behaviour.** Depop's nav is a set of real destinations: brand pages (`/gb/brands/levi-s/`), era edits (`90s-womenswear`), item/trend edits (`rugby-shirts-trending`), material and colour edits (`silk`, `scuba`, `hot-pink-trending`), price bands (`under-50`) — each with its own landing, its own cover art, and `moduleOrigin` attribution. [B]
**Current state.** [A]
- **No brand landing pages**: 0 matches for `brands/[slug]`/`BrandPage`. Brands exist only as facet chips (`search/BrandFacetChips.tsx`) and a `TrendingBrandsRail` on the home page whose destination is a facet URL. So a brand — the single strongest trust-and-recognition object in resale — has no page, no aggregate (popularity, typical price band, related styles), and no SEO surface.
- **Style/era/material vocabulary is write-only**: `lib/hooks/sell/tagTaxonomy.ts:12` carries `grunge, preppy, techwear, retro, boho, oversized, 90s, 80s`; `visualsearch/visualSearchTypes.ts` carries `Y2K` and `COLOR_VOCAB`. None of it is a browse dimension. `filters/filterTypes.ts:94-119` `ListingFilters` has conditions, price, categories, sizes, brands, colours, sold, onSale, openToOffers, freeDelivery — **no material, no era/style, no pattern, no age-band**.
- **Price-band surfaces are ad hoc**: `auctions/hub/AuctionsHubPrimitives.tsx:69` (`Under £25`), `home/modules/EntryBand.tsx:55` (`Under £150`). No systematic band IA (Depop: £10/£20/£50/£100 as nav objects).
**Why flagship.** Recognition-before-recall. Most resale intent is not a formulated query — it's a vibe with a price ceiling. A named edit object externalises that intent (Nielsen's "recognition rather than recall"), gives the recommendation engine an *auditable* merchandising slot, and turns style vocabulary from a tagging nuisance into the catalogue's spine. It is also how a marketplace stops looking like a search engine with a grid bolted on.
**Close it.** (1) Brand pages from the existing brand facet data (aggregate counts, price distribution using the existing `priceHistogram` machinery, "other pieces from this maker", "sellers who sell this"). (2) Promote `tagTaxonomy` to a governed browse dimension with a *bounded* set (era, material, silhouette) — bounded because unbounded tag clouds are the fastest route back to generic. (3) Standard price bands as real routes. Every one of these should reuse `CuratedEditsRail`'s already-good card grammar (bare cover media + caption on canvas). **Confidence: high** on the code facts; **medium** on which subset earns traffic (measure, don't guess).

### G4 — Search entry is a text list; flagship search entry is a media + guidance surface [A][B]

**Benchmark behaviour.** Autocomplete in Pinterest/eBay/Depop returns *rich* rows — query + thumbnail or brand mark + destination type (query / board / category / shop) — and the pre-query state (Pinterest Ideas bar, Depop landing) shows trending queries and guided refinements. eBay 2026 additionally ships natural-language search and photo-first entry. [B]
**Current state.** `search/client/SearchAutocompleteDropdown.tsx` renders icon + text rows with matched-fragment emphasis and category suffix (`:80-105`); rows are `term` + optional `category` (`searchMatch.ts`); the dropdown is `absolute … top-full` with a manual offset (no anchor positioning). We do have the hard parts — combobox semantics, `aria-activedescendant`, ENTER-only commit, MIND attribute grammar, real trending queries, `RotatingSearchHint`, `SearchGuides`, server `refinementGuides`. What's absent is the **media band**: no thumbnail/brand mark in suggestions, no "popular right now" media row inside the open field, no query-type chips in the results header. [A]
**Why flagship.** Autocomplete is the highest-traffic, most-repeated surface in a catalogue — its information density is a large share of "does this product feel good to use". Thumbnails convert a text list into a *recognition* task (0.1 s budget: suggestions must appear inside ~100 ms or the user types on and the affordance dies). Guided refinement after results is how you keep a narrow query from becoming a dead end (choice overload / Hick's law — offer few, but offer them *after* intent is known).
**Close it.** Rich suggestion rows (small media, brand identity, destination kind), a compact media "popular now" strip in the open-combobox state, and a query-refinement rail on the results header fed by the existing `refinementGuides`. Adopt anchor positioning + `popover` so the dropdown stops needing offset arithmetic and stops clipping inside scroll containers. **Confidence: high** on current shape; **medium** on how much of the media band is worth the query cost.

### G5 — Feed media geometry policy is wider than any benchmark, and density caps early [A][B]

**Benchmark behaviour.** Resale/discovery grids hold a **portrait-dominant, bounded height family**: Depop/Vinted listing media is 4:5–3:4, eBay tiles are square-to-portrait; Pinterest historically bounded pin aspect (2:3–3:4) and truncates anything extreme so no single file owns a column. A deliberately **cut-off column at the viewport edge** advertises that the feed continues. [B] [D]
**Current state.** [A]
- `lib/utils/media.ts:136-144`: `FEED_MEDIA_RATIO_MIN = 0.75`, **`FEED_MEDIA_RATIO_MAX = 2.1`**. Inside the 250 px column model (`feed/masonry/useMasonryColumns.ts:24-29`) a 2.1 file renders **250 × ~119 px** — a horizontal band inside a vertical wall. In a clothing/accessories catalogue this is almost always a bad crop of a garment, and it flattens the height rhythm masonry depends on.
- Column target 250 px, **`min 2`**, and clamped to `SHELL_MAX_PX = 1440`; the hook measures `window.innerWidth`, not the container, with a hardcoded SSR snapshot (`() => 4`, "corrected before first paint"). On wide screens the grid stops growing instead of adding columns; and no explicit partial-column peek is authored.
**Why flagship.** Visual foraging in a grid is a height-variation task: the eye scans column edges, and both uniformity (scaffolding) and wild variance (noise) break the scan. A bounded family *with* variety is what makes a wall of user photos read as "curated". The edge-peek exploits Gestalt continuity — a partially visible object is stronger evidence of more content than any scroll indicator, and it costs nothing.
**Close it.** Tighten the feed band toward a portrait family (e.g. keep 0.75, cap around **1.3–1.4** for *display* only, exactly as the current comment already argues display-only), with the existing clamped-crop + focal-point machinery doing the work; raise the shell ceiling or read the container width; author one deliberate peek column at ≥ 3 columns. Verify against `visual:gate` baselines rather than by eye, since the aspect-rung detector already exists. **Confidence: medium-high** — code facts are certain; the exact ceiling is a judgment call that should be A/B'd against click-through, not asserted.

### G6 — Tile metadata budget exceeds every benchmark we're measured against [A]

**Current state.** `ProductTile.tsx:251` documents the budget: "disclosure → brand → title → size·condition → price + was/free delivery → seller/likes footer", and `TileMetadata.tsx` implements up to **six** stacked lines (disclosure `:118`, identity `:93`, price + struck original + free delivery, `size · condition` `:89`, auction state **or** "or Best Offer" `:109-114`, demand footer `:95-107`, plus optional seller attribution `:175-182`). [A]
**Benchmark comparison.** Depop/Vinted tiles carry price + at most two short lines; Pinterest organic tiles carry **nothing on the media** and reveal shopping detail on hover/at the closeup. The repo's own charter calls the opposite pattern "label-everything disease" and "duplicate headings" — a defect, not a style. [B][D]
**Why it matters.** A 250 px tile cannot hold six information layers and still let the garment do the talking; each added line is a competing claim on the same 12 px of attention and pushes the first media row down the page. Progressive disclosure (identity + price + one scarcity signal on the tile; everything else on hover-reveal or at the PDP) measurably increases the media share of the viewport, which is the thing the benchmark apps are actually doing.
**Close it.** Make the tile's default budget **three** lines (identity, price, one demand/scarcity signal), move `size · condition` and authenticity to a compact glyph row that reveals on hover/focus-within (same `.quick-actions` gate already built), and keep the full record on the PDP. This is a *subtraction* pass, so run it through `visual:gate --theme=both` and the first-useful-Y measurement the charter already defines. **Confidence: medium-high** — the count is code-certain; the ideal budget should be validated against the VRT baselines and PDP-entry rate.

### G7 — No structured data at all: the catalogue is invisible to the surfaces that now front it [A][C]

**Current state.** Zero `application/ld+json` in `web/src` (1 612 files). `sitemap.xml`, `robots.txt`, OG metadata exist; `/item/[id]`, `/category/[slug]`, `/browse`, `/search`, `/u/[username]` render without `Product` / `Offer` / `AggregateRating` / `BreadcrumbList` / `ItemList` / `Brand`. [A]
**Why flagship.** eBay/Depop/Vinted ship it, and in 2026 it is the substrate for (a) rich results on the pages that carry the whole organic funnel (a PLP is 3–5× a product page in organic value — the reason PLPs get this much design attention), (b) merchant/shopping surfaces, and (c) the newer agentic shoppers that read a catalogue as typed entities rather than as HTML. It also pairs directly with **G3**: a brand page without a `Brand`/`CollectionPage` entity is a page without an identity outside our own router.
**Close it.** Server-rendered JSON-LD from the *existing* contracts (`zod`-validated domain types + `pdpEvidence`), fail-closed exactly like the UI: no `Offer` without a price row, no `AggregateRating` without a persisted review aggregate, no `Brand` without a brand record. This mirrors the charter's own "no badge without a tier" rule, so it should be built at the contract layer, not in components. **Confidence: high.**

### G8 — Overlays are hand-rolled where 2026 gives them for free [A][C]

**Current state.** `Sheet.tsx:145-146` implements `role="dialog" aria-modal` manually; `showModal` appears 0 times; `popover`/`<dialog closedby>`/`:open`/`popover="hint"` appear 0 times; menus are absolutely positioned with pixel offsets and manual flip logic; `scrollable-region-focusable` returned zero nodes only because scroll regions are hand-managed. [A]
**Why flagship.** Every flagship web app has a small number of overlay behaviours that must be *identical* everywhere: Esc, light dismiss, click-outside, background inertness, top-layer stacking, focus containment and return, no scroll-through behind the sheet. Hand-rolling these per surface is how three different sheet behaviours appear in one product — the exact "inconsistent primitives" defect the charter names — and it is where accessibility regressions hide between waves. Interop 2026 is actively converging `<dialog closedby>`, `:open` and `popover="hint"` (tooltip-grade subordinate popover). [C]
**Close it.** One overlay primitive over `<dialog>` with `closedby` chosen per surface, `:open` for entry animation (`@starting-style` + `transition-behavior: allow-discrete` for discrete properties), native popover for the *hint*-class surfaces (feed menu, facet tooltips, size hints), and anchor positioning for placement. Then delete the per-surface keyboard/scroll-lock code and let `a11y:gate` prove it. **Confidence: high** on facts, **medium** on migration cost (this touches many surfaces; do it as one owned pass, not opportunistically).

### G9 — On-media contrast is hand-tuned where the platform now computes it [A][C]

**Current state.** Wave 31 promoted `scrim-*` tokens + detector 12 (`on-media-status-token`) after judging 8 contrast findings, and the parity matrix records **8 remaining contrast-over-media findings parked as a "pixel judgment queue"**. `prefers-contrast` support: 0 matches. `contrast-color()`: 0 matches. [A]
**Why flagship.** A discovery product's text lives on other people's photographs — a class of contrast problem that static tokens cannot fully solve, because the background is the product. Interop 2026 includes `contrast-color()`, which resolves a colour with guaranteed contrast against a specified background. [C] Flagship apps handle this with an *automatically derived* scrim (image-derived luminance → token choice), not per-case authoring.
**Close it.** Turn the 8-item queue into a **measured** pipeline: sample the reserved media box (the LQIP is already there — `AppImage` `blurDataURL`), derive the scrim token, and keep a CI probe that reports any rendered pair below 4.5:1/3:1. Add `prefers-contrast: more` parity in the token layer (the app already ships a high-contrast mode in the boot path per the matrix — extend it to on-media surfaces). **Confidence: high** on the residual; **medium** on `contrast-color()` support maturity — verify Baseline before depending on it in the token compiler.

### G10 — EAA is treated as an accessibility gate, not as a per-market legal artefact [A][C]

**Current state.** The repo's accessibility engineering is genuinely ahead of the market: axe CI blocking on critical/serious, dual-theme, 17 anti-pattern detectors incl. `label-content-name-mismatch` and `target-size` at the 24 px floor, `scroll-padding-top` for WCAG 2.4.11, a W3C-WAI-structured `/accessibility` statement with a **rot gate** that fails CI if the statement's promises or review date go stale. [A]
**What's still open.** [C] The statement is one generic document. EN 301 549/WCAG 2.1 AA is one bar everywhere, but the *required consumer-facing artefact* differs (DE §14 BFSG "Informationen zur Barrierefreiheit", FR RGAA template), the statement must state **partial conformity + known non-conformities + a feedback/enforcement route**, and it must be reachable from every locale the app serves. Fines to 2026-10: FR up to €50 k (statement-only breach ~€25 k), DE up to €100 k, ES up to €1 M; enforcement is already running as investigations and court orders.
**Also on the 24-point list, worth a deliberate check of our own [A] vs [C]:** 200 % zoom and 400 px reflow without cut-off text (1.4.4/1.4.10) across the masonry grid and the buy dock; **1.4.13** applied to hover-revealed controls (the tile action cluster must be dismissible/hoverable/persistent — our `focus-within` + touch-always rules are the right instinct, but should be asserted, not assumed); variant/size selection as a *labelled* form control on the PDP; the review-and-correct step (3.3.4) at checkout; and a documented manual AT pass (the matrix already lists the OATMEAL pass and 8 needs-review items as open).
**Close it.** Localise the statement artefacts per market (generated, like `/help/fees` is generated from enforced constants — the same honesty pattern), and add the EAA checklist as an explicit named test set in `a11y:triage` rather than as tribal knowledge. **Confidence: high.**

### G11 — Category-specific specification blocks are the biggest PDP gap the 2026 research names [A][C]

**Benchmark.** Baymard 2026: only 38 % of mobile PDPs reach "decent or good"; the failure mode is specification completeness and return anxiety **at the decision point**, not visual polish ("better visuals alone do not solve missing information"). [C]
**Current state.** The PDP is decomposed well (`BuyPanel`, `PdpPriceBlock`, `PdpShippingInfo`, `ListingQA`, `SizeGuideSheet`, `pdpEvidence`, `VerificationRecord` + `OrderVerificationReport`, per-item postage truth, `PdpMarket` with a "N similar sold" ledger). What is **not** there is a *required spec block per category* — garment flat measurements (pit/length/sleeve), shoe size conversion, bag dimensions/hardware notes, watch movement + case diameter, material composition and care. `ListingQA` and `SizeGuideSheet` exist as escape hatches; a spec block would be the primary structure. [A]
**Why flagship.** For 1-of-1 resale, the dominant pre-purchase questions are fit, dimensions, and "what does 'Good' mean here" — the exact trio Baymard maps to returns. Every unanswered question is paid for later in chat, dispute, and return cost, and it is also why the buy box feels cautious rather than confident.
**Close it.** Define per-category **required measurement fields at the contract layer** (sell flow asks for them; the tile/PDP render them as one dense block adjacent to price and the buy action), plus the returns answer *at* the decision point: who pays return postage, the window, and the condition-mismatch path. The existing `shipping_payer` and `VerificationRecord` machinery is already 80 % of that content. Track it the way the research suggests: question density by product family vs spec-block coverage vs return reason — a confidence score, not a blended engagement KPI. **Confidence: high** on the research direction; **medium** on which categories are missing most (measure from `listing_events` + chat reasons).

### G12 — Catalogue image quality is a seller problem, not a product control [A][B]

**Benchmark.** Depop ships photo editing **inside the listing flow** at no cost (Photoroom: "adjust lighting, customise backgrounds and create clean, consistent images"), and the *purpose* they state is catalogue consistency — "an easier way to keep every listing on-brand". Vinted does the equivalent with automatic listing/pricing/parcel suggestions. [B]
**Current state.** `PhotoEditSheet` + `photoEdit/{CropOverlay,CropRotateControls,AdjustControls,EnhanceControls}` + an AI phase in `usePhotoEditWorkflow` — a competent editor exists, but **no background normalisation/cut-out** (0 matches), no per-category crop presets, and nothing that makes a seller's ten photos *agree with each other*. [A]
**Why flagship.** A grid is judged by Gestalt similarity: consistent background, lighting and framing make 60 heterogeneous objects read as one curated wall; inconsistency reads as a pile. This is the aesthetic-usability effect at catalogue scale, and it is also the cheapest way to make the masonry look authored instead of aggregated. It also feeds G2 (cut-out) and G5 (crop behaviour).
**Close it.** One cut-out/background-normalisation step offered *during* listing (default-on for apparel, opt-out), with the derived layer stored so the feed can render the object on a neutral ground. Reuses the same segmentation as visual search — build it once, use it in three surfaces. **Confidence: medium-high** (absence is code-certain; the model/hosting choice is a product decision).

### G13 — Rails and long lists: no viewport-relative virtualization, no scroll-driven chrome [A][C]

**Current state.** Rails are scroll-snap-based (good) but item counts are fixed by hand at each surface; virtualization appears in 3 places vs 24 infinite-scroll observers; chrome behaviour on scroll is static (no scroll-linked condensation), and scroll-driven animation primitives (`animation-timeline`/`view-timeline`, an Interop 2026 area) are unused. [A][C]
**Why flagship.** Long catalogues feel premium when the *chrome* gets out of the way as content takes over and when off-screen objects cost nothing. Pinterest/eBay both shrink header chrome on scroll and keep the media row budget constant.
**Close it.** Scroll-driven animation for header condensation and rail-edge affordances (pure CSS, compositor-driven, `prefers-reduced-motion` gated), and window-based virtualization on feed/result lists. Keep the motion budget the charter already sets — one gesture, one language. **Confidence: medium** (worth doing; lowest risk if sequenced last).

---

## 4. Deliberate non-gaps (so this list isn't re-litigated)

Numbered pagination with `?page=N` (accessibility + shareability beat infinite scroll for a search surface); a mobile bottom tab bar (native port); own type/radius/height vocabularies (one system, consistently applied); no `backdrop-filter` chrome (opaque + hairline, budget-enforced); a 48–168 h offer window vs Depop's 14 d (documented policy); hover-as-background-mutation controls (same model eBay uses); masonry grid-flow instead of a DAG solver (equivalent rendered outcome, already ruled). [A]

---

## 5. How I'd sequence this (research conclusion, not a commitment)

**Wave A — continuity and the visual-search hole (highest user-visible effect, smallest blast radius).**
G1 named-element cross-document view transitions + Speculation Rules at `moderate` on `/item/*` (with the CLS/`pageswap`/reduced-motion rules from §1.5) · G2 PDP region visual-search. Measure: PLP→PDP conversion, transition success/abort rate, PDP→visual-search start rate.

**Wave B — the discovery object layer.**
G3 brand pages + bounded era/material/price-band edits (reusing `CuratedEditsRail` card grammar and the `priceHistogram` machinery) · G7 JSON-LD from contracts, fail-closed · G4 rich suggestion rows. Measure: zero-query browse paths entering a product, brand/edit page entry, suggestion CTR.

**Wave C — restraint and completeness.**
G6 tile budget 6→3 lines (verified through `visual:gate --theme=both` + first-useful-Y) · G5 display-band tightening and authored peek column · G11 category spec blocks + returns answer at the buy box · G12 cut-out as a listing-time default for apparel. Measure: media share of the first viewport, tile CTR, PDP→cart rate, chat-question density by family, return reason vs spec coverage.

**Wave D — platform consolidation (do after the product wins are visible).**
G8 one `<dialog>`/popover/anchor-positioning overlay primitive · G9 derived on-media contrast + `prefers-contrast` · G10 per-market EAA statements + the named 24-point check set · G13 virtualization + scroll-driven chrome.

---

## 6. Sources

Research performed 2026‑10‑09; `web_search` was unavailable in this session (no search API key), so discovery went through DuckDuckGo HTML endpoints and direct fetches.

- https://www.depop.com/blog/depop-product-release-june-2025/ — Depop's own nav IA + June‑2025 seller release (Photoroom, Boost Shop, Shop stats, web bulk CSV listing). [B]
- https://help.pinterest.com/en/article/use-visual-search-features — Pinterest's shipped visual-search capability set (object selection, glowing shoppable items, suggested keywords/refinements, cut-out → collages). [B]
- https://web.dev/blog/interop-2026 — Interop 2026 focus areas (anchor positioning, container style queries, dialog/popover `closedby`+`:open`+`popover=hint`, scroll-driven animations, cross-document view transitions, `contrast-color()`, custom highlights, Navigation API, media pseudo-classes, `shape()`, `zoom`; JPEG XL investigation). [C]
- https://webperfclinic.com/article/cross-document-view-transitions-mpa-2026 — cross-document View Transitions in production 2026, named-element rules, Speculation Rules pairing, bfcache/reduced-motion behaviour, Next.js `prefetch={false}` caveat. [C]
- https://baymard.com/blog/current-state-ecommerce-product-page-ux and https://baymard.com/lists/cart-abandonment-rate via https://ecomtoolkit.net/blog/ecommerce-analyses-for-specification-completeness-return-anxiety-and-conversion-confidence-2026/ — 2026 Product Page UX benchmark (48 %/38 % decent-or-good; 52 %/62 %/64 % mediocre-or-worse) and cart-abandonment figures (70.22 %; 15 % returns-policy). [C]
- https://baymard.com/research-articles/ecommerce-search-query-types — 2026 search-UX benchmark framing ("56 % mediocre or worse", query-type best practices). [C] (fetched; body truncated)
- https://declareaccess.com/eaa-compliance-checklist-ecommerce — EAA/EN 301 549 → WCAG 2.1 AA, the 24 e-commerce checks, per-country fines and required statements. [C]
- https://atyantik.com/blog/european-accessibility-act-enforcement/ — what EAA enforcement actually looked like by October 2026. [C]
- Local prior research, used as the "already known" baseline so this pass only adds delta: [04-competitor-pinterest.md](docs/research/uiux-parity-2026-10/04-competitor-pinterest.md), [03-competitor-depop.md](docs/research/uiux-parity-2026-10/03-competitor-depop.md), [02-competitor-ebay.md](docs/research/uiux-parity-2026-10/02-competitor-ebay.md), [95-parity-matrix.md](docs/research/uiux-parity-2026-10/95-parity-matrix.md), [resale-web-ux-benchmark-depop-vinted-grailed-vestiaire-2026.md](docs/research/resale-web-ux-benchmark-depop-vinted-grailed-vestiaire-2026.md).

**Limitations, stated honestly.** No screenshots, no device or browser session, no field/CrUX numbers were read — every claim about *rendering* here is derived from source code and from competitors' own published text, and the two places where a judgment number is proposed (feed ratio ceiling in G5, tile line budget in G6) must be settled against the existing `visual:gate` baselines and funnel metrics, not asserted. Baymard figures are second-hand through EcomToolkit's 2026 summary (the primary Baymard articles were paywalled/truncated on fetch). View-transition magnitudes are one practitioner's field report, not a benchmark.

## 7. Implementation record — Wave A closed (G7 + G2), 2026‑10‑09

Scope discipline was fixed before the first edit, because the brief was "upgrade without degrading": **additive only**. Nothing was removed, no existing visual or motion behaviour was touched, and no gap whose closure is a *removal* (G5 ratio ceiling, G6 tile line budget) or a *geometry change* (G1 shared-element transition) was attempted. G1 specifically collides with this app's documented crossfade policy — `web/src/lib/transitions.ts` states the group "never moves geometry" — so it needs a CLS argument and a `view-transition-name` contract before it can be attempted honestly. That argument is not written yet.

### G7 — structured data (closed)

| Surface | Nodes emitted | Truth source |
| --- | --- | --- |
| `/item/[id]` | `Product` + `Offer` (+`Brand`, `ShippingDetails`, `MerchantReturnPolicy`, `additionalProperty`, seller `Person`/`AggregateRating`) + `BreadcrumbList` | the resolved `Listing` row |
| `/category/[slug]` | `CollectionPage` + `BreadcrumbList` | the resolved category |
| every other route | none | — |

New: `web/src/lib/seo/siteOrigin.ts`, `web/src/lib/seo/structuredData.ts`, `web/src/components/seo/StructuredData.tsx`. Wired into [page.tsx](web/src/app/item/[id]/page.tsx) and [page.tsx](web/src/app/category/[slug]/page.tsx); [sitemap.ts](web/src/app/sitemap.ts) now reads the same `siteOrigin()`, so the sitemap host and a node's `@id` cannot disagree.

The fail-closed rules are the module's whole point, so they are written down rather than implied:

- **auction listings emit no `offers`** — a live bid is not a price, and schema.org has no honest `Offer` shape for "currently £X, decided at ⟨time⟩". A wrong price is worse for a crawler than no price.
- `paused` / `draft` / `removed` / `deleted` / `unknown` emit no `offers` at all (there is no offer to describe); `sold` → `SoldOut`; `reserved` → `LimitedAvailability` (the only thing the row states about its future).
- an absent `status` is treated as purchasable **because the interface treats it that way** — `isSold` / `status === 'sold'` are the only unavailable signals the UI acts on (see `TileMetadata`). Markup and page must not tell a crawler and a customer different things.
- `aggregateRating` only when `rating` **and** `reviewCount` are both present (a score with no denominator is not a score). `MerchantReturnPolicy` only when `accepted === true` **and** a positive `windowDays`; `accepted === null` means the server did not say, so no enum is emitted.
- `itemCondition` carries only the new/used claim; the catalogue's fine-grained condition (`Very good`, `Satisfactory`, …) rides in `additionalProperty`, which is where a vocabulary schema.org doesn't have belongs.
- Free delivery is stated as `minimumShippingPrice: 0`, not as the word "free" — the same reading the tile's delivery line and the order write already use.
- Deliberately absent: `ItemList` on result surfaces (their rows are client-owned), `WebSite`/`SearchAction` (Google retired the sitelinks search box), `sku`/`mpn` (no such field in the contract), `priceValidUntil` (the row has none).
- `name` is built with `listingIdentity()` — the brand-then-title grammar the tile's accessible name, the cover alt and the stretched-link label already share — so the crawler's product name and the one a screen reader announces are the same string.
- JSON-LD is escaped for `<`, `>`, `&`, U+2028/U+2029: a listing title containing `</script>` would otherwise end the element and print the rest of the document as text.

Measured against a production build (`next build` + `next start -p 3017`, fixture mode):

```text
/item/l1        Product + BreadcrumbList · price 200 GBP · InStock · UsedCondition · seller AggregateRating 4.8 / 54
/item/l4        Product + BreadcrumbList · offers absent        (auction — a bid is not a price)
/item/l19       offers.availability = SoldOut                    (isSold + status 'sold')
/category/women CollectionPage + BreadcrumbList · mainEntity absent
/search?q=…     0 ld+json blocks                                 (client-owned rows)
/sitemap.xml    200 · 18 URLs · same host as every node @id
```

### G2 — PDP visual search (the affordance is closed; the cut-out primitive is not)

`/search/visual` already existed with region selection (`VisualSearchRegionPicker`, max 4 regions) and a documented `?image=` entry point — what did not exist was any way to reach it from a product page. Two entries were added, both on surfaces where the image is what the person is looking at:

1. **Fullscreen viewer** — [PdpLightbox.tsx](web/src/components/pdp/PdpLightbox.tsx): `search` icon-button at top-left, the mirror of Close, through `IconButton href` so it is a real link (44px target, middle-click, open-in-new-tab). It queries *the frame on screen*, so paging changes what the search means, and it hides on a video frame for the same reason the zoom control does — there is no still to claim similarity to.
2. **Sold lane** — [PdpActions.tsx](web/src/components/pdp/PdpActions.tsx): a quiet "Search by photo" link beside the existing "Browse similar items". A sold 1-of-1 has no equivalent row to deep-link to, but its photo is a real query; this is the same rule the tile's magnifier already states, and it stays absent when the listing has no image.

Why **not** the PDP gallery stage, stated so it isn't re-litigated: that stage already owns five positions — expand (top-right), prev/next (sides), counter (bottom-right), the single-signal urgency slot (bottom-left), sustainability chip (top-left). A sixth on-media control is crowding, and moving the decorative expand chip to make room changes committed `item-1440` / `item-390` baselines for no measured gain. Mobile reaches the affordance through the tap-to-lightbox path the gallery already documents.

Verified with a Playwright probe against a dev server (deleted after the run):

```text
lightbox control present=true target=44x44 (44px floor)
href=/search/visual?image=https%3A%2F%2Fimages.unsplash.com%2F…
axe violations with the dialog open (wcag2a/aa, wcag21a/aa): none
clicked -> /search/visual?image=… · visual-search surface mounted=true
sold lane link present=true height=44 href=/search/visual?image=…
```

Static gates on the same tree: `tsc --noEmit` clean, `eslint .` 0 errors (13 pre-existing warnings in scratch scripts and one untouched hook), `anti-patterns` **17/17 enforced detectors clean**.

**`visual:gate` was not run as a verdict on this pass, and the reason matters.** `visual:gate:both` reports 16/16 FAIL in this working tree — including `home`, `browse`, `wallet`, `settings` and `statement`, which this pass did not touch. The tree already carried 49 modified files before this pass (`Header`, `AppShell`, `Footer`, `HomeControlBar`, `TileMetadata`, `PdpPriceBlock`, `PdpSellerCard`, plus a pre-existing restructure inside `PdpActions`'s offer rows that is not mine), against baselines committed at `cdd3e6d1`; the reported diff boxes begin at y = 10–14, i.e. in the header band every captured surface renders. So the gate cannot attribute anything to this pass right now, and `--approve` was not run: re-baselining somebody else's unreviewed in-flight wave is not this pass's decision.

What *is* established about visual impact, without a screenshot: both new controls mount only in states no baseline captures (the `search` control exists inside `[role="dialog"]` and only when the fullscreen viewer is open; the sold-lane link renders only in the sold branch, and the captured `item-1440`/`item-390` surfaces are `/item/l1`, a live listing), and the only DOM this pass adds to a captured route is a `<script type="application/ld+json">` element, which has no layout box. Those are claims about mount conditions verified by the probe, not a pixel comparison — the honest status is "no visual regression expected, gate unrunnable until the in-flight wave re-baselines".

### What this pass did not do, and what is still open

- **G1 (shared-element continuity)** — deferred on purpose, for the reason above. The preconditions are a `view-transition-name` contract on tile cover + PDP hero and a CLS budget written down, not a hopeful patch to `lib/transitions.ts`.
- **The cut-out / background-removal half of G2** — untouched. Pinterest's collages start from a cut-out; this app has no such primitive, and inventing one is a different piece of work than adding an affordance that uses an existing route.
- **Category description copy** — `Shop second-hand women from independent sellers…` reads badly for a top-level department. That string predates this pass; it is now also in the structured node *because* the meta description and the node must be one sentence. Fixing it is a copy decision with SEO consequences, so it is flagged here rather than silently rewritten.
- **No unit-test harness in this checkout** — `AGENTS.md` describes `web/src/__tests__/` and `node scripts/run-tests.mjs --scope=web`, but neither exists here (`git ls-files web/src/__tests__` → 0). The builders are pure functions with no I/O, so a `node --test` file covering each fail-closed branch drops straight in once the harness returns; this pass verified by live render instead, which is weaker for regression purposes and is stated as such.
- **Skill coverage** — the installed catalog was searched (name-first, then description patterns for `view transition`, `json-ld`/`structured data`/`schema.org`, `prerender`/`speculation rules`, `masonry`, `visual search`, `core web vitals`): no skill covers any of them. The closest fit remains `make-interfaces-feel-better` + `frontend-a11y`, both already loaded. No new skill was created for this pass.
