# eBay — deep UI/UX teardown (web + mweb)

**Benchmark date: 2026-10-02.** Method note: `ebay.com` HTML, `/help/*`, and `ebayinc.com/accessibility` were **not** retrievable this session — www.ebay.com returned HTTP 403, the help article for Best Offer returned eBay's bot-check CAPTCHA, and `ebayinc.com` returned 403. The strongest evidence used here is therefore eBay's own **open-source Evo implementation** (`eBay/evo-web`), the **published `@ebay/design-tokens` package** (which I downloaded and read in full), the **eBay Playbook** design-system documentation, the **MIND Patterns** documentation (full corpus downloaded), and eBay-published engineering/design writing. Every claim carries a grade. Where I could not verify, I say so.

**Naming correction (this matters for our own docs):** the task named "EVAN" and "Skin". Evidence says: the current system is **eBay Evo** (launched Nov 2024) [LIVE][DOC]. "**Skin**" is not a predecessor — it is the **CSS package inside the Evo monorepo** (`@ebay/skin@19.37.0`, `repository.directory: packages/skin`, `homepage: opensource.ebay.com/skin`) [LIVE]. eBay Playbook self-describes the theming guide as "Skin CSS Theming Guide" while the page title is "Evo Web" [LIVE]. **"EVAN" appears nowhere in any eBay source I fetched — treat it as a naming error in our own documentation and correct it.** [INFER: the name may derive from an internal abbreviation of "Evo" + something; no evidence found either way.]

---

## 1. Executive read (<=150 words, the sharpest thing I learned)

eBay's design system is a **constraint engine, not a component library**. Evo ships exactly **two** shadow tokens — `shadow-subtle` documented only for "navigation elements", `shadow-strong` only for "transient elements like snackbars and popovers" — and **zero** shadow tokens for cards, tiles, or buttons [LIVE, from downloaded `@ebay/design-tokens@2.4.3`]. Interaction feedback is a **state layer** (`rgba(0,0,0,0.04)` hover, `0.08` press), not elevation. Spacing stops at 48px; radius is a closed 5-value set with per-context aliases (`radius-photo-large: 16px`, `radius-form-input: 8px`). The consequence: a designer physically **cannot** add decorative chrome without leaving the token system. Restraint is enforced by scarcity, not by review. That is the single highest-leverage idea to steal — and it is architectural, not cosmetic, because it is what lets eBay ship 55+ commerce components without the silhouette drifting.

---

## 2. What they actually ship — observable, evidence-graded

### 2.1 System identity and scale

| Fact | Value | Grade |
|---|---|---|
| Design system name | eBay Evo | [LIVE] [DOC] |
| Public launch | Nov 18, 2024 ("eBay embraces evolution") | [LIVE] |
| Fast Company Innovation by Design 2025 | 3 honorable mentions (UX, Large Business, Enduring Impact) | [LIVE] |
| Colour palette | "cohesive 136-color palette… includes type contrast pairings that are AA-compliant" | [LIVE] (eBay's own claim) |
| Core token count | **397** CSS custom properties in `evo-core` alone | [LIVE] |
| Tokens package | `@ebay/design-tokens@2.4.3`, built with Style Dictionary ^5.0.1 | [LIVE] |
| CSS package | `@ebay/skin@19.37.0`, 1,958 files, 15.8 MB unpacked, MIT | [LIVE] |
| React package | `@evo-web/react@0.4.8` (pre-1.0), peer `react@^19`, `@ebay/skin@^19` | [LIVE] |
| Template engine | **Marko** (`marko@^6.3.56`), `@marko/run` — not React, for the main site | [LIVE] |
| `@ebay/design-tokens` own name | "eBay Design System Tokens" — **not** Evo-branded | [LIVE] |
| Vendored sub-brands in the palette | `--color-brand-depop-red: #e20020` (Depop Red DP200), Tise tan/peach/dark-purple | [LIVE] |

The palette contains ~170 colour entries: 20 hue families × 8 steps plus neutral 100–900, plus brand and expressive-theme tokens [LIVE]. eBay's public "136-color" figure is a Figma-library count, not a CSS count; both can be true. Do not cite 136 as a CSS token count [INFER for the reconciliation].

### 2.2 Colour — two-tier, semantic-first, and unusually disciplined

The semantic layer is the whole point. Every token carries a **purpose string** in the generated CSS [LIVE]:

- **Backgrounds (17):** `primary` (neutral-100), `secondary` (neutral-200), `secondary-on-elevated` (neutral-200), `tertiary` (neutral-300), `elevated` ("Used on elevated surfaces like sheets, menus, and tips", neutral-100), `inverse` (neutral-700), `strong` (neutral-800), `accent` (blue-500), `attention` (red-600), `success` (kiwi-600), `warning` (yellow-400), `education` (blue-100), `on-image` (`rgba(255,255,255,0.9)`), `faint`, `disabled`, `transparent`, `on-secondary`.
- **Foregrounds (17):** `primary` (neutral-800), `secondary` (neutral-600), `accent` (blue-500), `attention` (red-600), `success` (kiwi-600), `warning` (**yellow-550** `#b97e31`, not yellow-400 — a deliberate contrast fix), `link-primary`, `link-legal` (blue-**650**), `link-visited` (**pink-600** `#a51359`), plus a full `on-*` family.
- **Borders (12):** `subtle` (neutral-300, "**Decoration for non-interactive content, dividers, and separators**"), `medium` (neutral-500, "Contains content or signifies the boundary of an interactive element"), `strong` (neutral-700, "**For selected elements with a border**"), plus `accent`/`attention`/`success`/`disabled` and `on-*` pairs. **`stroke-default` resolves to `border-medium`, not `border-subtle`** [LIVE] — an interactive boundary is deliberately a darker grey than a divider.
- **No `error` token exists.** The vocabulary is `attention` (error) and `confirmation` (success) [LIVE]. This is a non-obvious, actively-enforced semantics choice.

Heritage brand colours are fully tokenized as `--color-brand-1..4` [LIVE]: `#f02d2d` (red-500), `#0968f6` (blue-500), `#ffbd14` (yellow-400), `#92c821` (green-500). Focus stroke is a hard-coded `--color-state-focus-stroke: #005fcc` (light theme only — **it is not redefined in `evo-dark`** [LIVE]; that looks like a real gap).

**Theming is data, not CSS overrides.** Seven generated token sets ship: `evo-core`, `evo-light`, `evo-dark`, `live-light`, `evo-live-dark`, `live-marketing-light`, `live-marketing-dark` [LIVE]. Evo is **not** an eBay-red brand theme: `live-light` sets `background-primary: neutral-900` and `accent: kiwi-400` — eBay Live runs dark with a green accent [LIVE]. Four independent dimensions ship as first-class concepts: mode (light/dark), **theme (Evo / Live / Live-marketing)**, locale, and breakpoint [LIVE].

### 2.3 Typography

`Market Sans` self-hosted from `https://ir.ebaystatic.com/cr/v/c1/market-sans/v2.0/`; default stack `Market Sans, Arial, sans-serif` [LIVE]. **Only two weights ship in the modern layer: `font-weight-400: 400` and `font-weight-600: 600`** [LIVE]. (Legacy `_variables.scss` still carries `$font-weight-regular: 500` / `$font-weight-bold: 700` marked "TODO: remove these in next major version" [LIVE] — do not copy the legacy values.) All size tokens are `rem` [LIVE]: 0.625 / 0.75 / 0.875 / 1 / 1.25 / 1.5 / 1.875 / 2.25 / 2.875 / 4 rem.

Critically, eBay ships **14 composite `typography-*` shorthand tokens** — weight + size + line-height + family in one value [LIVE], e.g. `--typography-display-1: 600 2.875rem/56px 'Market Sans'`, `--typography-body: 400 0.875rem/20px 'Market Sans'`, `--typography-signal-2: 600 0.625rem/12px 'Market Sans'`. Line heights are a separate absolute scale (12/16/20/24/28/32/40/46/56px) and the body ratio is a **unitless** `--font-line-height-default: 1.4286` with the comment "Ratio of 20px (base line height) / 14px (body font). This needs to be unitless for optimal scaling" [LIVE]. Letter-spacing is a real scale (`display-1: -0.92px`, `display-2: -0.72px`, `display-3: -0.6px`, `signal-1: +0.7px`, `signal-2: +0.5px`) [LIVE].

### 2.4 Radius, elevation, opacity — the anti-decorative core

Radius is a **closed set with semantic aliases** [LIVE]:

| Token | Value | Purpose alias |
|---|---|---|
| `radius-none` | 0px | |
| `radius-small` | 4px | |
| `radius-medium` | **8px** | `radius-form-input: 8px` |
| `radius-large` | **16px** | `radius-photo-large: 16px`, `radius-popover-container: 16px` |
| `radius-extra-large` | 24px | |
| — | 8px | `radius-photo-small` |

Elevation is **exactly two tokens, each with a written scope** [LIVE]:
- `--shadow-subtle: 0px 4px 12px 0px rgba(0,0,0,0.07)` — "**Shadow used for navigation elements**"
- `--shadow-strong: 0px 5px 17px 0px rgba(0,0,0,0.2), 0px 2px 7px 0px rgba(0,0,0,0.15)` — "**Shadow used for transient elements like snackbars and popovers**"

Playbook confirms the doctrine: "Our shadow tokens define the elevation styles we use to create depth and hierarchy… Use them **instead of custom shadow values**" [DOC][LIVE]. **There is no card shadow, no button shadow, no tile shadow.** Card and tile elevation comes from `background-secondary` / `background-elevated` on a `background-primary` canvas.

Interaction is a **state layer** (opacity overlay), not a shadow or colour swap [LIVE]:

| State | Light | Dark |
|---|---|---|
| focus | `rgba(0,0,0,0.04)` | `rgba(255,255,255,0.08)` |
| hover | `rgba(0,0,0,0.04)` | `rgba(255,255,255,0.08)` |
| hover-on-selected | `rgba(0,0,0,0.16)` | `rgba(255,255,255,0.32)` |
| pressed | `rgba(0,0,0,0.08)` | `rgba(255,255,255,0.12)` |
| selected | `rgba(0,0,0,0.12)` | `rgba(255,255,255,0.16)` |
| drag | `rgba(0,0,0,0.12)` | `rgba(255,255,255,0.12)` |

Opacity primitives: `opacity-50: 0.04`, `opacity-100: 0.08`, `opacity-150: 0.12`, `opacity-200: 0.16` [LIVE]. Scrim for dialogs/flyouts: `rgba(0,0,0,0.64)` [LIVE].

**Note the hover radius:** every hover state in the entire system is a ~4% black wash. There is no hover-lift, no hover-scale, no hover-glow. That is why eBay does not read as AI-made.

### 2.5 Spacing, dimension, breakpoints, grid

Base-8 with 2/4/6px micro steps: `spacing-0/25/50/75/100/150/200/250/300/400/500/600` = 0/2/4/6/8/12/16/20/24/32/40/48px [LIVE]. The same values exist as `dimension-*` for non-spacing geometry, plus `dimension-0 … dimension-1000: 80px` [LIVE]. **The scalable scale deliberately stops at 48px** — larger gaps are page-grid concerns, not spacing tokens.

Action sizing is a first-class dimension family [LIVE]: `dimension-action-height-small: 32px`, `-medium: 40px`, `-large: 48px`, and **`dimension-tap-target-minimum: 48px`** (exceeds WCAG 2.2 AA's 24px and Apple's 44pt). Icon sizes: 12 / 16 / 24 / 32 / 64px [LIVE].

Breakpoints exist **twice** [LIVE]: a product set (`extra-small: 320`, `small: 512`, `medium: 600`, `large: 800`, `extra-large: 1100`, `extra-large-2: 1400`, `extra-large-3: 1920`, plus iOS/Android compact/regular/expanded at 320/600/800) and a legacy Sass set (`XS 320 / SM 512 / MD 768 / LG 1024 / XL 1280 / XL2 1440 / XL3 1680 / XL4 1920`). **These disagree at MD (600 vs 768), LG (800 vs 1024) and XL (1100 vs 1280)** [LIVE] — a live migration seam worth knowing about before we copy either.

Page grid [LIVE]: `--spacing-page-grid-gutter: 8px`, `--spacing-page-grid-margin: 16px` in tokens; the grid config adds `page-grid-max-width: 1584px`, **8 columns small / 16 columns large**, outside margins 16px (small) / 32px (large) / 48px (max), column gap `spacing-100` small → `spacing-200` large.

Motion [LIVE]: durations `instant 17ms`, `short-1 50ms`, `short-2 83ms`, `short-3 167ms`, `medium-1 250ms`, `medium-2 333ms`, `medium-3 500ms`, `long-1 667ms`, `long-2 833ms`, `long-3 1000ms`; nine named easings with documented intent (`quick-enter cubic-bezier(0,0,0,1)`, `quick-exit cubic-bezier(1,0,1,1)`, `soft-enter`, `soft-exit`, `standard cubic-bezier(0.3,0,0,1)`, `bounce cubic-bezier(0.3,0,0,1.25)` "Expressive movements, like a badge popping up", `continuous`, `linear`). **The whole system fits in ten durations and nine curves.** No spring physics, no scroll-linked animation tokens.

### 2.6 Component grammar

Evo ships a **versioned, lifecycle-governed** component set with states `experimental → beta → stable → legacy → deprecated` [LIVE][DOC]. The CSS-component manifest in the repo enumerates ≥53 components [LIVE, from repo tree]: 3d-viewer, accordion, alert-dialog, avatar, badge, breadcrumbs, button, card, ccd, character-count, checkbox, confirm-dialog, cta-button, details, dialog, eek, fake-menu, fake-menu-button, fake-tabs, file-input, file-preview-card(-group), filter-chip, filter-input, icon, icon-button, image-placeholder, infotip, layout-grid, list, listbox, listbox-button, menu, menu-button, number-input, pagination, progress-spinner, progress-stepper, radio, segmented-buttons, select, selection-chip, signal, skeleton, switch, tabs, textbox, toggle-button(-group), tooltip, tourtip, tri-state-checkbox.

**Commerce-native components that a naive clone never builds** [LIVE]: `evo-eek` (energy-efficiency rating + range), `evo-signal` (ship "Ready to Ship"-class status chips), `evo-ccd` (price/quantity/comparison data display), `evo-3d-viewer`, `evo-file-preview-card`, `evo-character-count`, `evo-image-placeholder`, `evo-filter-chip`, `evo-filter-input`, `evo-pagination`, `evo-list-row`, `evo-progress-stepper`.

Playbook names the same set with design intent [DOC]: item tile, media container, list row, section header, top navigation bar, search field, action bar, filter menu, action menu, navigation menu, sheet (context/focus), tip (tooltip/tourtip), bulk editing pattern, empty states, selection, file-upload.

**Component lifecycle is a governance artifact, not a label** — a component marked `deprecated` is "marked for removal in next major version and should no longer be used" [DOC].

### 2.7 Filtering — the SRP facet contract, published

Evo publishes a **filtering pattern spec** that is the single most directly reusable artifact for our search rail [DOC][LIVE]:

- **Seven filter types with a component mapping table:** quick filter (filter chip), single-select (radio), multi-select (checkbox), multi-category select (checkbox + radio + switch + toggle group), range (text field + dual-handle slider + histogram), text filter (text field scoped to the group), visual filter ("use sparingly… may not always be the quickest or clearest to read").
- **Filter ordering rule:** 1) global filters (condition, format, sort) → 2) contextual (category, seller type, buying format) → 3) lower-frequency (zip code, return type).
- **Counter rule:** "When filtering within a panel, the primary CTA updates with a **count in numerals**" — no filter change → `Done`; filters applied → `See 120 results`; max → `See 5,000+ results`.
- **Reset rule:** "Ensure users have access to clear or reset actions… **Avoid clear or reset actions when a single selected filter can be removed directly.**"
- **Immediate vs explicit apply** is an explicit decision framework, not a default.
- **Chip label rules:** sentence case, no ending punctuation, 1–3 words, **max 37 characters**; chip container **min width 56px, max width 296px**; expressive chips min 72px; counters append as `(2)` directly after the label — "**Avoid extra words like 'selected'**".
- **Chip is not navigation:** "**Don't use filter chips to navigate users to new experiences or views. Use tabs instead.**" — chips refine the current view only.

### 2.8 MIND Patterns — the accessibility layer

The library is **alive**: `eBay/mindpatterns` was pushed **2026-09-29**, MIT-licensed, 84 stars, 34 open issues [LIVE]. Groups are **M**essaging (14), **I**nput (18), **N**avigation (7), **D**isclosure (12), plus Structure (10), Techniques (9), Anti-Patterns (10), Appendix [LIVE, full index fetched]. eBay's target is **WCAG 2.2 Level AA**, tested on Chrome+JAWS, Firefox+NVDA, Safari+VoiceOver [LIVE].

Non-obvious engineering decisions worth stealing [LIVE]:

- **Combobox deliberately follows ARIA 1.0, not 1.1** — "Our combobox follows the ARIA 1.0 specification, as it has less issues than the ARIA 1.1 version", referencing the W3C wiki "Resolving ARIA 1.1 Combobox Issues". Keyboard contract: focus stays in the textbox always; `aria-activedescendant` provides pseudo-focus; `SPACEBAR` **must always** insert a space; `ENTER` collapses the listbox (submits only with `autoSelect`); `ESC` collapses. `autocomplete="off"` is **required** ("Disables built-in HTML5 autocomplete which interferes with this control"). Options need `aria-selected="true"` on the active option because "**Required by voiceover (but not other screen readers)**". And the pattern recommends `aria-roledescription="Use up and down arrow keys to navigate combobox options. Combobox options may change based on input."` because screen readers don't convey combobox operation — a detail almost no marketplace implements.
- **Chips-combobox = the applied-filter mechanic.** Chip markup: `<span class="chip__text" id="…">` + `<button aria-label="Remove" aria-describedby="<chip text id>">` with the × glyph `aria-hidden="true"`. Explicit anti-pattern: "**There may be a tendency to consider using a comma (`,`) to fire off the creation of a chip. The current guidance is to avoid doing so.**" — ENTER is the universal submit. Custom (typed) chip creation is keyboard-only.
- **Pagination is a link list, never buttons** — "Do not use buttons for URL based pagination. Because the URL is updated, and the browser history stack updated, a link is the correct tag to use." Bookends **must** stay keyboard focusable even when visually disabled, using `aria-disabled="true"` ("partially disabled"), because "if the button changes state to inoperable while focus is on the button, we want focus to remain in place". Heading is a labelled `<nav>` with an offscreen `<h2>` that "can also be used to give a quickview of the current page" ("Results Pagination - Page 1"). Current item is `aria-current="page"`.
- **Carousel (our item gallery / moodboards):** `role="group"` + `aria-roledescription="Carousel"` + `aria-labelledby` the preceding heading; items **must** be a list; previous/next **must** be `<button>`; pagination dots **must** be buttons; **items outside the viewport must not be focusable and must be `aria-hidden="true"`**; "Peeks **must not** be focusable or interactive"; continuous carousels **must not** auto-start; if auto-progressing, a pause/play button **must** be first in tab order and **always visible**; auto-progression **must** pause on focus **and** on hover. Focus order is fully specified.
- **Tabs vs fake-tabs is a real fork:** tabs = no page reload, `role=tablist/tab/tabpanel`, roving tabindex, `autoSelect` follows focus, offscreen panel headings exactly one level below the tablist heading; **fake tabs** = real links that reload, for URL-addressable views. `autoSelect` on/off is prescribed by whether panel content is server-rendered or AJAX-lazy.
- **Table (our seller hub):** `<thead>`+`<tbody>` required; every cell needs a column and/or row header; **string columns left-aligned, numeric right-aligned (vice versa for RTL)**; container `role="group"` + `aria-label` + `tabindex="0"` so it can scroll; sortable headers are **tri-state** buttons cycling rest → descending → ascending → rest with `aria-sort`; loading state sets `inert` + `tabindex="-1"` and, for links, **renames `href` to `data-href`** then restores it.
- **Live regions: the "downstream rule"** — "any change *on* or *after* the currently focussed element will be discovered in the natural reading order and therefore does not need to be communicated." Errors are **upstream** and need a live region announcing *existence*, not full content. And explicitly: "**An announcement of number of items in watchlist could quickly get repetitive and annoying**" — i.e. do **not** live-announce watchlist counts while a user is adding items from search results. A focused button **must not** be a live region (double announcement); change its label to "Busy" instead.
- **Keyboard interface taxonomy:** roving tabindex for menu/radio/tablist; **active descendant for combobox/listbox**. `SPACEBAR` and `ENTER` both activate buttons; **only `ENTER` activates links** (space scrolls).
- **Antipatterns with real teeth:** hand cursor on buttons ("The hand cursor is reserved for links"), `javascript:` hrefs, `title` as tooltip, tabindex-itis, disallowing pinch-zoom, mouse-hover on static elements, `role="application"` ("**DANGER!**… Applying this role to the body tag, for example, can render the entire page unusable"), and **`<noscript>` used for anything but lazy-image fallback**.
- **The global-header contract:** "Ensure that your main content wrapper has `id="mainContent"`, `tabindex="-1"`, `role="main"` — **This is required by 'Skip to Main Content' link in eBay global header**." [LIVE]
- **OATMEAL** (`ebay.gitbook.io/oatmeal`) is the companion manual-testing methodology with issues triaged **P1–P4** [LIVE].

### 2.9 Seller Hub — observable structure

From eBay's own Seller Center page [LIVE]:
- Classic "My eBay All Selling" (20+ years old) is being **migrated** into Seller Hub at `/sh/allselling/listings` and `/sh/allselling/orders`.
- Two distinct densities are maintained on purpose: an **at-a-glance** "All Selling" view (up to 200 items, checkbox bulk-select, per-section filter dropdowns **with counts for each filter value**) and **full** Listings/Orders pages with "more filters, sorts and data" and direct/bulk actions (send offers to buyers, add promoted listings, edit item specifics).
- Sections are named for the **seller's job**, not the database: `Orders (Sold)`, `Active Listings` — and after feedback, **Active Listings was moved above Orders** and a paid/unpaid breakdown was added inside the Orders section.
- Left-hand navigation is the organising spine: Overview / Listings / Orders / Marketing / Performance / Payments.
- eBay applies the **filter-chip pattern inside Seller Hub** (the Orders page with `Ready to ship` chips is the documented reference screenshot) [DOC].

### 2.10 Item page — module order (the load-bearing composition fact)

eBay's View Item page serves **>250 million views/day** [LIVE, eBay engineering]. The standard module order as observed and documented Oct 2025 [LIVE, third-party with screenshots; eBay does not publish this]:

`eBay Live and/or Promoted Stores banner` → `row of ads` → `images + title + seller info panel + Buy It Now / Add to Cart / Make Offer / Add to Watchlist` → `2 rows of ads` → `Item Specifics` → `Item Description` → `About the Seller / feedback` → `Promoted Stores ad` → `Product Ratings and Reviews` → `continuous ad modules to end of page`.

A **design test** (Oct–Nov 2025) moved **description above seller info and item specifics**, cut the ad row above the images entirely and reduced the mid-page ad rows from 2 to 1 [LIVE, same source]. Read this as: **the buy box is fixed, the content beneath it is a negotiation between commerce value and ad inventory** — and eBay resolves that in favour of seller content when it hurts conversion. The architecture underneath is a **module stream**: eBay rebuilt View Item as a module-by-module migration into a service that feeds desktop/mweb/iOS/Android from one structured-data source, hitting >90% migrated and claiming **200% velocity gain** and "**50 percent reduction in effort (in days) for new product improvements**" [LIVE, eBay engineering blog].

### 2.11 Search, autosuggest, and the SRP

- **Search engine is "Cassini"** [LIVE, eBay engineering]. Query flow: frontend → search service → query rewrite/expansion + session contextualisation → retrieval → ranking.
- **Autosuggest is CDN-cached at the edge for up to 24 hours** because "suggestions do not change for letter combinations for at least a day"; personalisation was **deliberately dropped for suggestions on web in international markets** ("latency was more important than the small benefit of personalization") [LIVE].
- **The first 10 result images are streamed to the browser in a chunk alongside the response header**, before the rest of the markup, so downloads start earlier — global on web [LIVE].
- **Predictive prefetch of static assets** home→search→item, plus **top-10 search item prefetch** (server-side cache globally; browser `requestIdleCallback` prefetch in AU) which produced "**a 759ms faster median above-the-fold time**" and a measured positive conversion impact [LIVE].
- The published speed economics: "**for every 100 milliseconds improvement in search page loading time, eBay saw a 0.5% increase in 'Add to Cart' count**", with performance budgets derived from a CrUX competitive study; achieved +10% homepage / +13% search / +3% item page [LIVE]. **Source is dated 2020 — treat the 100ms/0.5% figure as eBay's own historical claim, not a 2026 benchmark.**
- **Search result cards now carry multi-image browsing.** A Jul 2025 test added **dots (max 4) at the bottom of the SRP thumbnail** and hover left/right arrows to page through up to 4 listing images without opening the listing [LIVE, with a quoted seller description]. Reported defects from that test, worth pre-empting: the dots **obscured content** (coin collectors noted the dots sat precisely over the coin's year), and the control **skipped videos** in the gallery [LIVE]. eBay community reception was positive — "GREAT NEW FEATURE- thanks ebay for good design- can now scroll pics on the search page" [LIVE].
- **Vector/visual similarity is in production:** multimodal (image + title) embeddings from a ResNet-50 + BERT-style dual encoder trained with contrastive loss on **recently sold listings**, indexed into Cassini via ANN search; surfaces as a "**See visually similar items**" link on the SRP, launched first in Furniture & Home Decor then widened [LIVE]. Reading: eBay's "similar items" is **not** category co-occurrence, it is learned embedding geometry over sold inventory.
- **Pagination, not infinite scroll, is the documented baseline for results**: MIND's Pagination pattern uses `ebay.com/sch/i.html?_nkw=guitars&_pgn=2` URLs, i.e. **`_pgn` is the page parameter and results are real, bookmarkable URLs** [LIVE]. Item pages are `/itm/<id>` [LIVE]. SRP URL is `/sch/i.html?_nkw=<query>` [LIVE].
- **A 240-per-page results option exists** and is popular enough that a third-party Firefox extension "eBay: Always Show 240 Listings" was built to force it [LIVE search result, not verified on-site].

### 2.12 Watchlist / offers / best offer / checkout

Verified structure [LIVE]:
- Watchlist is a **top-level global-nav destination** (`/mye/myebay/watchlist`) and also the first item under the "My eBay" expander; the "My eBay" menu enumerates Summary, Recently Viewed, **Bids/Offers**, Watchlist, Purchase History, Buy Again, Selling, Saved Feed, **Saved Searches**, **Saved Sellers**, Payments, My Garage, Preferences, My Collection, Messages, PSA Vault, Issue Resolution Center, Notifications, Cart [LIVE]. **Note the three distinct retention primitives — watchlist (item), saved searches (query), saved sellers (entity).**
- Best Offer exists as a **first-class API domain** with `GetBestOffers` and `RespondToBestOffer` [LIVE, developers.ebay.com]. Buyer-initiated offers on *watched* items are the "**offers to buyers**" mechanic reachable as a bulk action directly from the Active Listings page and the All Selling page [LIVE].
- `eBay Balance` — buyers keep proceeds from returns or sales as spendable balance; in the UK "several million active C2C sellers" use it [LIVE, eBay Design 2025 review].
- **Checkout itself could not be fetched** (bot protection). [INFER, clearly labelled: from the MIND patterns and the APIs, checkout is a normalised multi-step flow with a single `background-elevated` order-summary surface, not a single-page form.] **Do not treat this as verified.**

### 2.13 What changed 2025–2026

| Change | Evidence |
|---|---|
| Evo shipped across product AND marketing; won Fast Company 2025 | [LIVE] |
| eBay Live rebuilt and promoted front-and-centre; new "Live" theme family added to tokens (`live-*` mixins) | [LIVE] |
| AI-powered search/discovery stated as live; "focused on ways to support buyers moving fluidly between exploration, filtering, and information-seeking" (Barbara Kofler, Sr. Content Designer) | [LIVE] |
| AI listing generation from a photo/video — including **a room full of items** — with auto-pricing; live in AU as "**eBay My Closet**" (wardrobe organisation + resale + syncing off-eBay purchases) | [LIVE] |
| AI used *internally* for seller research because "sellers are often less engaged and harder to recruit" | [LIVE] |
| AI design tokens are a shipped system: `--color-ai-gradient-full-spectrum`, `-green/-blue/-purple-strong`, `-subtle`, solid AI colours, and **dedicated AI skeleton shimmer gradients** | [LIVE] |
| SRP multi-image hover/dots (test, Jul 2025) | [LIVE] |
| Item page module-order redesign test (Oct–Nov 2025) | [LIVE] |
| **Agentic commerce went hostile-then-negotiated:** eBay blocks unauthorised "buy for me" agents/chatbots from checkout from **20 Feb 2026**; Ars Technica, 22 Jan 2026; eBay had earlier been an OpenAI Operator launch partner | [LIVE] |
| Meta affiliate/social-commerce partnership (creators embed listings in content) | [LIVE] |
| Evo open-sourced as `eBay/evo-web` with a *current* CI: Playwright, Vitest 5 browser mode, Storybook 10, **Percy visual regression**, changesets, stylelint, `@storybook/addon-a11y`, React 16/18/19 smoke tests | [LIVE] |

---

## 3. Benchmark spec — the numbers and rules we must hit

| Dimension | Exact target | Evidence | Grade |
|---|---|---|---|
| **Elevation** | Exactly **2** shadow tokens system-wide. Shadows permitted **only** on navigation and transient elements (snackbar/popover/sheet). **Zero** shadow on cards, tiles, buttons, inputs. | `@ebay/design-tokens@2.4.3`; Playbook shadow tokens ("Use them instead of custom shadow values") | [LIVE][DOC] |
| Navigation shadow | `0 4px 12px rgba(0,0,0,0.07)` | same | [LIVE] |
| Transient shadow | `0 5px 17px rgba(0,0,0,0.2), 0 2px 7px rgba(0,0,0,0.15)` | same | [LIVE] |
| Hover feedback | Flat state layer `rgba(0,0,0,0.04)` light / `rgba(255,255,255,0.08)` dark. **No lift, no scale, no glow.** | same | [LIVE] |
| Press feedback | `rgba(0,0,0,0.08)` light / `rgba(255,255,255,0.12)` dark | same | [LIVE] |
| Selected state | `rgba(0,0,0,0.12)` light / `rgba(255,255,255,0.16)` dark | same | [LIVE] |
| Radius scale | 0 / 4 / 8 / 16 / 24 px. **Only 5 values, ever.** | `--radius-none/small/medium/large/extra-large` | [LIVE] |
| Radius semantics | photos 8px (small) or 16px (large); popover container **16px**; form inputs **8px** | `radius-photo-small/large`, `radius-popover-container`, `radius-form-input` | [LIVE] |
| Tap target | **48px minimum** | `--dimension-tap-target-minimum: 48px` | [LIVE] |
| Action heights | 32 / 40 / 48 px (small/medium/large) | `--dimension-action-height-*` | [LIVE] |
| Spacing scale | 0/2/4/6/8/12/16/20/24/32/40/48 px — **scale stops at 48** | `--spacing-*` | [LIVE] |
| Icon sizes | 12 / 16 / 24 / 32 / 64 px | `--dimension-icon-*` | [LIVE] |
| Font family | `Market Sans, Arial, sans-serif`; 2 weights only: **400 / 600** | `_variables.scss`, `--font-weight-400/600` | [LIVE] |
| Type scale (rem) | 0.625 / 0.75 / 0.875 / 1 / 1.25 / 1.5 / 1.875 / 2.25 / 2.875 / 4 | `--font-size-*` | [LIVE] |
| Body line-height | **unitless 1.4286** (20px/14px) | `--font-line-height-default` | [LIVE] |
| Line-height scale | 12/16/20/24/28/32/40/46/56 px | `--font-line-height-*` | [LIVE] |
| Letter-spacing | display-1 −0.92px, display-2 −0.72px, display-3 −0.6px, signal-1 +0.7px, signal-2 +0.5px | `--font-letter-spacing-*` | [LIVE] |
| Composite type styles | **14** named `typography-*` shorthands (weight+size+leading+family in one value) | `--typography-*` | [LIVE] |
| Grid | max-width **1584px**, **16 cols** large / 8 cols small, gutter 8px, margins 16/32/48px | `_variables.scss` grid config | [LIVE] |
| Breakpoints | 320 / 512 / 600 / 800 / 1100 / 1400 / 1920 px (product set). **Ignore the legacy Sass set (768/1024/1280).** | `--breakpoint-*` vs `$screen-size-*` | [LIVE] |
| Motion durations | 17 / 50 / 83 / 167 / 250 / 333 / 500 / 667 / 833 / 1000 ms — **no other values** | `--motion-duration-*` | [LIVE] |
| Motion easing | `standard cubic-bezier(.3,0,0,1)`, `quick-enter (0,0,0,1)`, `quick-exit (1,0,1,1)`, `soft-enter (0,0,.7,1)`, `soft-exit (.3,0,1,1)`, `bounce (.3,0,0,1.25)` | `--motion-easing-*` | [LIVE] |
| Focus ring colour | `#005fcc` (**redefine this for dark ourselves — eBay does not**) | `--color-state-focus-stroke` | [LIVE] |
| Scrim | `rgba(0,0,0,0.64)` | `--color-scrim-background` | [LIVE] |
| Divider vs interactive border | divider = `neutral-300 #e5e5e5`; interactive boundary = `neutral-500 #8f8f8f`; selected = `neutral-700 #363636` | `border-subtle` / `stroke-default`→`border-medium` / `border-strong` | [LIVE] |
| Error/success vocabulary | `attention` (not "error"), `confirmation` (not "success"); `education` for feature teaching | semantic token names + purpose strings | [LIVE] |
| Visited link | **pink** `#a51359` (pink-600), not purple | `--color-foreground-link-visited` | [LIVE] |
| Filter chip | label 1–3 words, max **37 chars**; container **min 56 / max 296 px**; counter inline `(2)`, never "2 selected" | Playbook filter chip | [DOC][LIVE] |
| Filter panel CTA | `Done` → `See 120 results` → `See 5,000+ results` | Playbook filtering pattern | [DOC][LIVE] |
| Chip doesn't navigate | Refine current view only; navigation goes to tabs | Playbook filter chip best practices | [DOC][LIVE] |
| Pagination | Real `<a>` links, `<ol>` list, `<nav aria-labelledby>` + heading, `aria-current="page"`, bookends `aria-disabled` but **still focusable**, URL updated | MIND Pagination + `_pgn` param | [LIVE] |
| SRP image | First **10** result images streamed in the header chunk; WebP everywhere | web.dev case study | [LIVE], source **2020** |
| Prefetch | Prefetch next-likely page's CSS/JS; prefetch top-10 result items on idle | web.dev case study | [LIVE], source **2020** |
| Autosuggest cache | CDN, `max-age` up to 24h; personalisation dropped for latency | web.dev case study | [LIVE], source **2020** |
| Screen-reader combobox | `role=combobox` + `aria-expanded` + `aria-owns` + `aria-activedescendant` + `autocomplete="off"` + `aria-selected="true"` on active option + `aria-roledescription` instruction string | MIND Combobox + Checklist | [LIVE] |
| Carousel offscreen items | Not focusable **and** `aria-hidden="true"`; peeks non-interactive; no auto-start; pause/play first in tab order if auto | MIND Carousel | [LIVE] |
| Data table numerals | Numeric columns right-aligned, string left (mirrored for RTL); tri-state sort buttons + `aria-sort` | MIND Table | [LIVE] |
| Live-region discipline | Announce **upstream** changes (errors) only; downstream changes silent; **never** announce watchlist counts on repeated add | MIND FAQ + Live Region | [LIVE] |
| Global header a11y hook | Main wrapper `id="mainContent" tabindex="-1" role="main"` | MIND Checklist | [LIVE] |
| WCAG target | **WCAG 2.2 Level AA** | MIND master; OATMEAL | [LIVE] |
| Motion restraint | Whole system = 10 durations + 9 curves; no spring/scroll tokens | tokens | [LIVE] |
| Component governance | Every component carries a lifecycle state (experimental/beta/stable/legacy/deprecated) | Playbook system definitions | [DOC][LIVE] |

---

## 4. The architecture and systems behind it (how it is built)

**1. Three-layer token pipeline, generated not hand-written.** Raw values → core tokens → semantic tokens → component tokens, with the source of truth in a separate `@ebay/design-tokens` repo built by **Style Dictionary ^5** and published as a versioned npm package (2.4.3). `@ebay/skin` consumes it via `@use "@ebay/design-tokens/dist/mixins/evo-core" as tokens` and emits CSS custom properties under `:root` [LIVE]. Consequence: **`--radius-medium` is generated, not authored in the CSS repo.** Semantic aliases are hand-added in the consuming file, which is why the purpose strings live on semantic tokens and not primitives.

**2. Theming is composable mixins, not a CSS override file.** Seven mixin sets (`evo-core`, `evo-light`, `evo-dark`, `live-light`, `live-dark`, `live-marketing-light`, `live-marketing-dark`) plus three class-scoping shims (`evo-light-class`, `evo-dark-class`, `evo-live-*-class`) so a subtree can be forced into a different theme [LIVE]. `evo-dark` is wired to `@media (prefers-color-scheme: dark)`; the `-class` variants are the explicit-override path.

**3. One component, three renderers.** Marko (`.marko`), React (`@evo-web/react`, peer React 19), and plain CSS (`evo-css-components`), all sharing the same `@ebay/skin` CSS and the same Bones DOM convention [LIVE]. The DOM contract is the portability layer — MIND says CSS/JS "will be expecting this **exact** DOM structure convention" [LIVE].

**4. Accessibility logic lives in headless vanilla modules, not in the framework.** eBay depends on **makeup-js** for behaviour: `makeup-active-descendant`, `-roving-tabindex`, `-expander`, `-combobox`, `-listbox`, `-listbox-button`, `-menu`, `-menu-button`, `-dialog`, `-alert-dialog`, `-confirm-dialog`, `-input-dialog`, `-lightbox-dialog`, `-panel-dialog`, `-fullscreen-dialog`, `-drawer-dialog`, `-toast-dialog`, `-snackbar-dialog`, `-modal`, `-keyboard-trap`, `-screenreader-trap`, `-floating-label`, `-focusables`, `-prevent-scroll-keys`, `-key-emitter`, `-switch` [LIVE]. Positioning is `@floating-ui/dom` (and `@floating-ui/react` for the React renderer); media is `shaka-player`, `videojs`, and Video.js DASH/HLS/native-HLS plugins [LIVE]. **This is the single most copyable architectural decision: accessibility is a dependency, not a component concern.**

**5. Accessibility is enforced in three places, at three times** [LIVE]:
   - **Author-time:** an **axe-core-powered linter inside the Marko language server** flags missing alt text, invalid ARIA etc. in the editor, "much like spell check in a word processor". eBay explicitly rejected axe-core-as-the-only-tool because "there is **not a direct mapping from code for the rendered page back to the Marko code**" — so they moved it upstream into the compiler pipeline.
   - **CI-time:** `@storybook/addon-a11y`, Percy visual regression on Storybook snapshots.
   - **Design-time:** the open-source **Include** Figma plug-in, which makes a list of a mockup's images and prompts for alt text, and **auto-generates a 200%-text-enlarged copy of the design** to expose overflow [LIVE].
   Plus a legacy internal **WAE** (Web Accessibility Evaluator) that screens built pages, and public **OATMEAL** manual test methods with P1–P4 triage [LIVE].

**6. Surface architecture is a module stream fed by one service.** View Item's legacy stack required the same work done 3× (desktop monolith, native experience service, mweb service). The fix was to insert a new service **between the data layer and the legacy system**, proxy legacy through it, then replace modules one at a time — "new features are written only once" for all four platforms. eBay's published lesson: "we needed to **completely segregate the back-end code modernization from any user-facing behavior changes**" because the first holistic migrations produced measured **negative customer-experience impact** [LIVE]. Above-the-fold vs below-the-fold is a **service-layer** concept: "Experience Services" are view/device-based (not entity-based) and flush above-the-fold data first, with below-the-fold data passed in a later chunk or lazy-loaded [LIVE].

**7. Design–engineering is a product, not a handoff.** eBay funds "Design Technology" (Sr. Manager Stephen Scaff) to build "real-time prototypes", and the Playbook itself is a 280-page, 2,700-asset, 50-collaborator internal product with interactive colour/type/icon/a11y tools [LIVE]. The Evo repo now carries its own **AI agent skills** (`evo-component`, `evo-a11y`, `evo-migrate-react`, `evo-pipeline`, `evo-qa`) and a written *agent reliability* doctrine plus dated `agent-lessons/` entries (most recent 2026-09-24) [LIVE]. **eBay has published a design system with machine-readable component manifests (JSON per component) and an `evo-create-component-manifest` skill with a contract validator.** That is the most advanced design-system-as-agent-context artifact I found from any marketplace.

**8. Performance is a budget with a business number attached.** Performance Budgets derived from a CrUX competitive study; the 100ms→0.5% add-to-cart relationship is the internal justification; predictive prefetch, top-10 item prefetch, header-chunk image streaming and edge-cached autosuggest are all shipped because of it [LIVE].

---

## 5. What Thryftverse must build or change to match

Ordered by leverage. Each names the concrete capability.

**5.1 Capability: a two-tier token package with a generated core. (Architectural, highest leverage.)**
Stop hand-authoring primitives. Build `packages/design-tokens` generating `core → semantic → component` CSS custom properties (Style Dictionary or equivalent), consumed by both `web/` and `frontend/`. Non-negotiable outputs to mirror, adapted to Thryftverse's media/premium/utility canvas modes:
- `radius-none/small/medium/large/extra-large` = 0/4/8/16/24 and **nothing else**. Add semantic aliases: `radius-photo-small: 8px`, `radius-photo-large: 16px`, `radius-popover-container: 16px`, `radius-form-input: 8px`.
- **Exactly two elevation tokens**, each with a written scope in the token source: one for persistent chrome (top nav, sticky filter bar), one for transient overlays (sheet, popover, toast, lightbox). **Delete every other box-shadow in `web/`.** This is the single change that most directly satisfies AGENTS.md §4's "decorative chrome" prohibition.
- A **state-layer** triple: `hover 0.04 / press 0.08 / selected 0.12` on dark; invert to `0.08 / 0.12 / 0.16` on light. Every hover in the app becomes one of these three washes.
- Spacing 0/2/4/6/8/12/16/20/24/32/40/48 — **cap at 48** and route larger gaps through the grid.
- Typography as **composite shorthands** (weight+size+leading+family in one value): `typography-display-1/2/3`, `typography-title-1/2/3`, `typography-subtitle-1/2`, `typography-body(-bold)`, `typography-caption(-bold)`, `typography-signal-1/2`. **Two weights.** Unitless default body leading. Explicit letter-spacing tokens only where display needs optical tightening.
- Semantic naming: use `attention` and `confirmation`, not `error`/`success`. Add `background-education` and `background-on-image` (the latter is load-bearing for our media-dominant cards). Split `border-subtle` (dividers, non-interactive) from `border-medium`/`stroke-default` (interactive boundaries) from `border-strong` (selected).

**5.2 Capability: facet rail built from a published filtering pattern, not from taste.**
Implement the seven-type filter taxonomy and the three rules that a naive clone always misses: (a) **global → contextual → low-frequency ordering**; (b) **live result-count in the primary CTA** (`See 412 results`, `5,000+` at cap); (c) **reset only when ≥2 filters are active, otherwise a per-chip ×**. Applied filters must be `chips-combobox`-shaped: `<span>` text with an `id` + `<button aria-label="Remove" aria-describedby="<text-id>">` with an `aria-hidden` glyph, and **ENTER — never comma — to commit a typed custom value**. Chip labels 1–3 words, ≤37 chars, sentence case, no ending punctuation, container 56–296px, counter as `(2)` never "2 selected". And enforce the rule we are most likely to break: **chips refine the current view; they never navigate.** Keep Picks/Saved/Feed switches as tabs.

**5.3 Capability: pagination as first-class URL state, with infinite scroll only as enhancement.**
We have a `evo-pagination`-shaped capability to build: real `<a href>` links in an `<ol>` inside a labelled `<nav>` with an offscreen heading that carries the page index, `aria-current="page"` on the current item, and **bookends kept focusable with `aria-disabled="true"`** rather than truly disabled. Page param in the URL, bookmarkable, shareable. If we also want infinite scroll, it must layer *on top of* the paged URLs (progressive enhancement), and keyboard focus must survive the load.

**5.4 Capability: the a11y behaviour layer as a vendored dependency.**
Vendor or reimplement headless primitives — `active-descendant`, `roving-tabindex`, `expander/popover`, `dialog` (modal + non-modal + drawer + lightbox), `keyboard-trap`, `screenreader-trap`, `focusables`, `prevent-scroll-keys`, `floating-label` — wired to floating-ui for positioning. Then wire **three enforcement points**: (a) an ESLint/compiler-level a11y rule pass in CI (axe-core where possible, plus custom rules for the eBay-specific checklist items: `id="mainContent"` + `tabindex="-1"` + `role="main"`, single `h1`, every region an `h2`, no non-negative tabindex, no `role="application"`); (b) Storybook + `@storybook/addon-a11y`; (c) a visual-regression job. Adopt **OATMEAL's P1–P4 triage** for the manual backlog.

**5.5 Capability: the item page as a module stream over one structured-data contract.**
This is the architectural fork. Do **not** build `/item/[id]` as one component with conditional blocks. Build a **module registry** where each module declares its data requirement against one structured item payload, so desktop/mweb/RN all render the same modules from the same source. Order modules for our domain using eBay's proven sequence with the defects fixed: `media + title + price + buy box + seller trust` above the fold, then **item specifics BEFORE free-text description** (eBay's Oct-2025 test moved description *above* specifics — but eBay has 25 years of seller-written descriptions; we have structured catalog data, so specifics-first is the stronger play [INFER, clearly a judgement call]), then **sold comps / "similar sold"**, then seller card, then reviews, then ad/merch slots. Encode the buy box as a **fixed slot** whose contents are chosen by listing mode (buy-now / auction / offer / co-own pool), and keep the `_pgn`-style URL discipline for the SRP parallel.

**5.6 Capability: the four retention primitives + auction/offer state machine.**
Our Saved surface must separate **item (watchlist)**, **query (saved search)**, **seller (follow)**, and **feed/look**. Wire the two-directional offer mechanic explicitly: buyer→seller Best Offer (with counter/decline/accept as a state machine backed by the equivalent of `GetBestOffers`/`RespondToBestOffer`), and seller→watcher **offers to buyers** as a **bulk action from the listings table** — not buried in a per-item menu. Add a spendable balance primitive (eBay Balance: returns and sale proceeds become spendable) because it is a retention loop, not a payment detail. And apply the live-region rule: **never** announce watchlist count changes on repeated adds from search.

**5.7 Capability: seller hub as two deliberate densities over one table primitive.**
Build `DataTable` once, to the MIND Table spec: `thead`+`tbody`, per-cell `data-title` for stacked mobile rendering, **numeric columns right-aligned with tabular figures**, `role="group" aria-label tabindex="0"` on the scroll container so the page body never scrolls horizontally, **tri-state sort buttons + `aria-sort`**, and an `inert` loading state with `href`→`data-href` rename. Then ship **two densities on purpose**: an at-a-glance overview (bounded, ~200 rows, checkbox bulk-select, per-section filter dropdowns **with counts per value**) and full Listings/Orders pages with richer filters, sorts, exports and bulk actions. Name sections for the seller's job (`Orders (Sold)`, `Active Listings`), put **Active Listings above Orders**, and surface paid/unpaid breakdowns inline. Bulk actions must be reachable from the overview, not only the full page.

**5.8 Capability: search that is a system, not a query box.**
Three concrete things a naive clone omits: (a) **autosuggest served from the edge with a real TTL** — treat suggestion strings as cacheable content, and be prepared to trade personalisation for latency outside your primary market; (b) **prefetch the next likely page's CSS/JS and the top-N result items during idle**, and stream the first batch of result images ahead of the markup — this is where the 100ms→conversion claim actually comes from; (c) **"similar items" should be an embedding/visual-similarity service trained on sold inventory**, not category co-occurrence, and it should be exposed as a *pivot action on the result card*, not just a module on the item page. Also adopt the SRP card's multi-image affordance — but fix both defects eBay shipped: keep the dot indicator off the product's visually informative area, and **do not skip video** in the gallery sequence.

**5.9 Capability: component lifecycle + machine-readable manifests.**
Give every component in `web/` a declared state (experimental/beta/stable/legacy/deprecated) and a JSON manifest (name, variants, props, a11y contract, tokens used). eBay ships this and drives an `evo-create-component-manifest` pipeline plus a **contract validator** off it [LIVE]. This is what makes "inconsistent primitives" a CI failure rather than a code-review opinion.

**5.10 Capability: motion as a closed vocabulary.**
Adopt ≤10 duration tokens and ≤6 named easings with documented intent (`quick-enter` for things flying on, `quick-exit` for things flying off, `soft-enter/exit` for opacity, `standard` for on-screen movement, `bounce` reserved for celebratory micro-moments like a save confirmation). **No spring physics, no scroll-linked tokens, no per-screen bespoke durations.** Then enforce `prefers-reduced-motion` globally rather than per component.

**What NOT to copy:** the SRP's dot indicators over product imagery as shipped; the **yellow-450/yellow-550 deprecation** pattern (ship one value or none); the legacy `_variables.scss` weights (`500`/`700`) — they are marked for removal; and the broken `--color-state-focus-stroke` dark-mode gap (define a dark focus colour). Also do not copy the ad density: eBay's item page ends in "a continuous wall of ad modules", which is the clearest example in this teardown of a marketplace letting inventory monetisation degrade a content page.

---

## 6. Sources (full URLs, one per line)

https://playbook.ebay.com/articles/ebay-embraces-evolution
https://playbook.ebay.com/articles/ebay-design-2025-in-review
https://playbook.ebay.com/articles/fc-design-awards
https://playbook.ebay.com/articles
https://playbook.ebay.com/get-started
https://playbook.ebay.com/foundations
https://playbook.ebay.com/design-system
https://playbook.ebay.com/design-system/system-definitions
https://playbook.ebay.com/design-system/tokens/shadow-tokens
https://playbook.ebay.com/design-system/tokens/shape-tokens
https://playbook.ebay.com/design-system/components/status
https://playbook.ebay.com/design-system/components/filter-chip
https://playbook.ebay.com/design-system/patterns/filtering-patterns
https://playbook.ebay.com/tools-and-resources
https://registry.npmjs.org/@ebay/design-tokens/latest
https://registry.npmjs.org/@ebay/skin/latest
https://registry.npmjs.org/@evo-web/react/latest
https://registry.npmjs.org/@ebay/design-tokens/-/design-tokens-2.4.3.tgz
https://raw.githubusercontent.com/eBay/evo-web/main/package.json
https://raw.githubusercontent.com/eBay/evo-web/main/packages/skin/src/tokens/evo-core.scss
https://raw.githubusercontent.com/eBay/evo-web/main/packages/skin/src/tokens/evo-light.scss
https://raw.githubusercontent.com/eBay/evo-web/main/packages/skin/src/tokens/evo-dark.scss
https://raw.githubusercontent.com/eBay/evo-web/main/packages/skin/src/sass/variables/_variables.scss
https://api.github.com/repos/eBay/evo-web/git/trees/main?recursive=1
https://api.github.com/repos/eBay/evo-web/contents/packages/skin/src/tokens
https://api.github.com/repos/eBay/evo-web/contents/packages/skin/src/sass/variables
https://github.com/eBay/evo-web
https://opensource.ebay.com/evo-web/
https://opensource.ebay.com/evo-web/guides/theming
https://opensource.ebay.com/evo-web/guides/page-grid
https://opensource.ebay.com/evo-web/accessibility
https://opensource.ebay.com/evo-web/components/tokens/css
https://opensource.ebay.com/evo-web/evo-css-components
https://ebay.gitbook.io/mindpatterns/llms.txt
https://ebay.gitbook.io/mindpatterns/llms-full.txt
https://ebay.gitbook.io/mindpatterns/master.md
https://ebay.gitbook.io/mindpatterns/input/combobox.md
https://ebay.gitbook.io/mindpatterns/input/chips-combobox.md
https://ebay.gitbook.io/mindpatterns/navigation/pagination.md
https://ebay.gitbook.io/mindpatterns/disclosure/carousel.md
https://ebay.gitbook.io/mindpatterns/disclosure/tabs.md
https://ebay.gitbook.io/mindpatterns/structure/item-card.md
https://ebay.gitbook.io/mindpatterns/structure/table.md
https://ebay.gitbook.io/mindpatterns/techniques/live-region.md
https://ebay.gitbook.io/mindpatterns/appendix/aria-essentials.md
https://ebay.gitbook.io/oatmeal/master.md
https://api.github.com/repos/eBay/mindpatterns
http://ebay.github.io/mindpatterns/
https://github.com/makeup/makeup-js
https://web.dev/case-studies/shopping-for-speed-on-ebay
https://innovation.ebayinc.com/stories/
https://innovation.ebayinc.com/stories/how-ebay-modernized-the-most-important-page-on-our-platform/
https://innovation.ebayinc.com/stories/how-ebays-new-search-feature-was-inspired-by-window-shopping/
https://innovation.ebayinc.com/stories/how-ebay-made-its-new-accessibility-tool-and-made-it-available-to-all/
https://innovation.ebayinc.com/stories/introducing-an-accessibility-linter-for-marko-shortening-the-accessibility-testing-pipeline/
https://www.figma.com/community/plugin/1208180794570801545/Include%E2%80%94Accessibility-Annotations
https://pages.ebay.com/selling/all-selling-in-seller-hub.html
https://www.valueaddedresource.net/ebay-moves-ads-description-item-specifics-item-page/
https://www.valueaddedresource.net/ebay-image-scrolling-in-search-results/
https://arstechnica.com/information-technology/2026/01/ebay-bans-illicit-automated-shopping-amid-rapid-rise-of-ai-agents/
https://www.ebay.com/
https://www.ebay.com/help/buying/-/making-best-offer?id=4019
https://developer.ebay.com/develop/api/sell/negotiation_api
https://tech.ebayinc.com/engineering/speed-by-a-thousand-cuts/
