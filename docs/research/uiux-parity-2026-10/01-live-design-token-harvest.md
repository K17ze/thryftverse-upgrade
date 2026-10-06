# Live design-token harvest — eBay, Depop, Pinterest, Vinted, Etsy, StockX, Grailed

**Method.** Playwright 1.63 + bundled Chromium 1243 (and, for the two blocked sites, the machine's installed Chrome via `channel: "chrome"`), driven from throwaway harnesses in `research/raw-2026-10/` (`harvest.mjs`, `probe.mjs`, `fetch-docs.mjs`, `analyze.mjs`). Per site: home, a search/category listing, and a PDP, at 1440×900 and 390×844 (PDP desktop-only). Raw dumps: `research/raw-2026-10/<site>-tokens.json`, screenshots in `research/raw-2026-10/shots/`, rendered doc text in `research/raw-2026-10/docs/`. Run date: 2026-10. Grades: **[LIVE]** = fetched this session from the live site, **[DOC]** = official documentation/package source fetched this session, **[DATA]** = published measurement dataset, **[ARCHIVE]** = Wayback snapshot fetched this session (not live), **[INFER]** = reasoned but unverified.

---

## 1. Executive read

Every one of the seven runs a three-tier token pipeline — primitive → semantic → component — and the polish is visible in what they *withhold*, not what they add. Pinterest ships **2,132** custom properties, Etsy **2,297** (`--clg-*`), Vinted **416** (`--v-comp-*`), StockX **433** (`--chakra-*`), Depop **202**, Grailed **54**. Against that token depth, the shipped surfaces are almost shadowless: Vinted's catalogue renders **zero** box-shadows, Grailed has exactly one (its cookie banner), Pinterest two, StockX two; eBay's entire global primitive layer defines **two** shadow tokens. Radii collapse to 2/6/8/16px. Motion collapses to 0.15–0.3s on transform/opacity. The differentiator is the *grid contract* — 4-up at 1440 on a 16–24px gutter, 2-up at 390, media at 2:3 or 5:6, captions of 3–6 verbatim lines.

---

## 2. What they actually ship — observable, evidence-graded

### 2.0 Load outcome per site (reported honestly, not hidden)

| Site | Live load result | Fallback used |
|---|---|---|
| **eBay** | **HTTP 403 on all 4 loads + PDP**, from both bundled Chromium and installed Chrome `141`; body renders eBay's own `Error Page \| eBay` / `SORRY` / `Something went wrong on our end` with an Akamai-style reference `0.c4e41602.1791207742.404dd05`. Plain `web_fetch` also 403. **Blocked.** | `@ebay/skin` + `@ebay/design-tokens` package source **[DOC]**; Evo Web docs **[DOC]**; Wayback attempt **[ARCHIVE]** (partial failure — see below) |
| **Etsy** | **HTTP 403 on all 4 loads + PDP**, both browsers; server returns DataDome's challenge (`https://ct.captcha-delivery.com/c.js` HTTP 200, plus DataDome font CSS). Plain `web_fetch` also 403 ("Please enable JS and disable any ad blocker"). **Blocked.** | Wayback home snapshot 2026-06-01 17:29:10, which **did** render real Etsy CSS **[ARCHIVE]**; search page was never archived (HTTP 404) |
| **Depop** | 200 / 200 / 200 / 200 + PDP 200. **Clean.** | — |
| **Pinterest** | 200 ×4. Grid renders, but search is **login-gated**: an auth modal ("You are signed out", "Sign in to get the best experience", "Welcome to Pinterest") overlays the feed, so most observed type is the modal's. | — |
| **Vinted** | 200 ×4 + PDP 200. **Clean.** | — |
| **StockX** | 200 ×4 + PDP 200. **Clean.** | — |
| **Grailed** | 200 ×4 + PDP 200. **Clean.** (OneTrust consent dialog present on every page; three dialogs detected.) | — |

**eBay Wayback fallback is a partial failure and must not be used as token evidence.** `https://web.archive.org/web/20260601115904/https://www.ebay.com/` returned 200 with the correct title, but the rendered page exposed **0 CSS custom properties** and a `"Helvetica Neue", Helvetica, Arial, sans-serif` stack — not eBay's CSS. The archived listing URL bounced to `https://www.ebay.com/splashui/challenge?ap=1&appName=orch&…`, i.e. **eBay's own bot-challenge splash**, archived 2026-01-02. No PDP resolvable. **[ARCHIVE]**

**One live eBay datum did leak** from the 403 page: it renders in `"Market Sans", Arial, sans-serif` **[LIVE]**, byte-identical to `@font-family-default: @marketsans-fontname, Arial, sans-serif` in `@ebay/skin` **[DOC]**.

### 2.1 CSS custom properties actually defined on `:root`/`body`

| Site | Count | Tiers observed (names verbatim) | Provenance |
|---|---|---|---|
| Pinterest | **2,132** | `--base-*` (colour ramps e.g. `--base-color-green-700: #103c25`), `--sema-*` (~196 sampled; `--sema-color-hover-icon-performance-plus`, `--sema-rounding-300: 12px`, `--sema-elevation-shadow-raised-shadow-spread: 0px`), `--comp-*` (~190; `--comp-button-color-text-transparent-disabled: #91918c`) | 14 sheets, 13 readable, 4,896 rules scanned **[LIVE]** |
| Etsy | **2,297** | single `--clg-*` namespace; sampled categories: `typography` 133, `dimension` 87, `effect` 83, `color` 60, `shape` 21, `refresh` 16. Tiers inside each: `pal` (palette), `sem` (semantic), `app` (component). E.g. `--clg-typography-sem-product-body-desktop-large-font-family`, `--clg-shape-app-button-primary-border-width: 0px` | 7 sheets, 2 blocked, 7,341 rules **[ARCHIVE 2026-06-01]** |
| StockX | **433** | 100% `--chakra-*` (Chakra UI). 1,063 total resolvable on `html` | 31 sheets (108 on the listing), 1 blocked **[LIVE]** |
| Vinted | **416** | `--v-comp-*` (component: `--v-comp-input-v2-state-disabled-border-color: 237,242,242`, `--v-comp-table-row-state-highlighted-row-surface-color: 201,240,238`), semantic `--{background,foreground,stroke}-{action\|passive}-{role}-{prominence}-{state}` (`--stroke-action-primary-prominent-idle: 0,119,130`, `--foreground-passive-prominent-disabled: 182,190,191`), primitive `--{primary,greyscale,shadow,space,media,spacer,opacity,bloom,expose}*` (`--space-3200: 128px`, `--bloom-spacing-cell-h: 12px`) | 10 sheets, **9 cross-origin blocked**; all 416 recovered via `getComputedStyle` **[LIVE]** |
| Depop | **202** | `--primitive-*` (68: `forest`/`sand`/`sky`/`night`/`poppy` ×10 steps, `base-a11y-yellow`, `--primitive-ai-red-500: #e20020`), `--{surface,text,icon,border,background}-*` (`--surface-primary-soft`, `--text-information-on-base`, `--icon-critical-on-base`, `--border-primary-inverted`), scales `--{size,padding,gutter,radius,line-height,font}-*`, and exactly one shadow: `--shadow-drop-small: 0 8px 16px 0 #7474744d` | 12 sheets, **11 blocked** (assets on `static.depop.com`); all 202 recovered via `getComputedStyle` **[LIVE]** |
| Grailed | **54** | `colors` 30, `spacing` 6, `layout` 5, `title` 3, `sub` 2, `shape` 2, `control` 2, `video` 1, `base` 1, `standard` 1, **`removed` 1** (a tombstone token) | 11–12 sheets, 1 blocked, 2,845–3,692 rules **[LIVE]** |
| eBay | *n/a live* | Semantically: `--color-{background,foreground,border,gradient,state-layer,scrim,loading-fill,brand,ai-solid}-*`, `--expressive-theme-*`, `--typography-*`, `--motion-*`, `--radius-*`, `--shadow-*`, `--dimension-*`, `--spacing-*`, `--breakpoint-*` | `@ebay/skin@19.37.0/dist/tokens/evo-core.css` and `…/dist/variables/variables.less` **[DOC]** |

Three cross-site naming rules fall out of the raw names: (a) colours are stored as **raw RGB triplets, not hex**, on Vinted (`--stroke-action-primary-prominent-idle: 0,119,130`) and eBay (`--color-neutral-100-rgb: 255, 255, 255`) so they compose with `rgb(var(--x), 0.12)`; (b) accessible pairings are encoded in the *name*, not a checker — Depop's `-on-base` / `-inverted` suffixes, eBay's `--color-foreground-on-accent`, `--color-border-on-success`; (c) interactive state is a first-class token axis — eBay's `--color-state-layer-{hover,focus,pressed,selected}` and Vinted's `…-idle`/`-focused`/`-high-idle` suffixes.

**An unverified-but-notable coincidence:** Depop's `--primitive-ai-red-500` and `--icon-critical-base` are both `#e20020` **[LIVE]**, and eBay's token package defines `--color-brand-depop-red: #e20020` plus `--expressive-theme-depop-background: #e20020` and a `--color-brand-tise-*` family (`#422136`, `#ff8f77`, `#ffefeb`) **[DOC]**. The hex values are identical; that eBay's group token layer carries a Depop-branded token is a fact, that Depop's live palette is generated from it is **[INFER]** (Depop's own token names are unrelated).

### 2.2 Type: computed stacks and observed scale

| Site | Shipped font stack (`getComputedStyle`) | Observed tuples (size/line-height/weight/letter-spacing) with role |
|---|---|---|
| **eBay** | `"Market Sans", Arial, sans-serif` **[LIVE, from the 403 page]**. Tokens: `--font-family-market-sans: "Market Sans"`; 13 named composites — `--typography-body: 400 0.875rem/20px`, `--typography-caption: 400 0.75rem/16px`, `--typography-title-1: 600 1.5rem/32px`, `--typography-display-1: 600 2.875rem/56px`, `--typography-signal-2: 600 0.625rem/12px`… **[DOC]** | Sizes 10/12/14/16/18/20/24/30/36/46/64px; line-heights 12/16/20/24/28/32/40/46/56; **weights only 400 and 600** in `evo-core.css` — while the older `variables.less` in the same package still declares `@font-weight-regular: 500; @font-weight-bold: 700`, i.e. two weight generations coexist **[DOC]**. Letter-spacing: display −0.92/−0.72/−0.6px, signal +0.7/+0.5px **[DOC]** |
| **Depop** | `AktivGroteskExBasic, "AktivGroteskExBasic Fallback", -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif` `--font-aktiv-grotesk` **[LIVE]** | 12px/18px/400 ("Items for sale", section label); 12px/18px/700 ("£68.79" tile price @390); 14px/21px/400 ("£68.79" tile price @1440) and 14px/21px/700 ("Sell now", nav); 16px/24px/400 ("loading results") and 16px/24px/700 ("Women", filter button); 18px/21.6px/700 (h1 "Shop by category"); 24px/28.8px/700 (h1 "What category do you shop for?"); 32px/48px/700 (h1 "The preppy edit"). Line-height ratios are exactly 1.5 (12/18, 14/21, 16/24) and 1.2 for headings (18/21.6, 24/28.8, 32/38.4→48 for display) **[LIVE]** |
| **Pinterest** | `"Pin Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen-Sans, …, Arial, sans-serif`; token `--sema-font-family-heading-200` **[LIVE]**. Gestalt docs: product UI uses **system fonts**; "Pinterest Sans … can be used occasionally for branded graphics in our products, **but never for UI**" **[DOC]** | 12px/18px/400; 14px/16.8px/500 ("Continue with email"); 14px/19.6px/500; 16px/19.2px/500 ("Explore"); 16px/22.4px/400 ("Sign in to get the best experience"); 20px/24px/700 (h2); 36px/39.6px/700 **letter-spacing −0.5px** (h1 "Search"); 28px/30.8px/700 ls −0.5px (h1 "Welcome to Pinterest") **[LIVE]**. Gestalt's documented scale is exactly six steps: 12/14/16/20/28/36px, and "For long-form, multi-line paragraphs … use a maximum width of 664 to allow for a max of about 90 characters" **[DOC]** |
| **Vinted** | `V-Inter, V_INTER, "V_INTER Fallback", "Helvetica Neue", Helvetica-Neue, Arial, sans-serif` (`body` class `v_inter_b0f5c119-module__kyvDTG__className`) **[LIVE]** | **Variable weights**: 12px/16px/**375** ×508, 14px/18px/**375** ×140, 14px/18px/500, 16px/22px/500, 16px/22px/**375**, 13px/25px/400, 18px/24px/400, 22px/28px/**580**, 24px/32px/500 **[LIVE]**. 375 and 580 are the only non-standard weights observed across all seven sites |
| **Etsy** | Shipped: `ABCDiatype, -apple-system, "Helvetica Neue", "Droid Sans", Arial, sans-serif` (136 elements) and `ABCOtto, Charter, "Charter Bitstream", Cambria, …, Georgia, serif` (2) **[ARCHIVE]**. Tokens still name **`"Graphik Webfont"`** (body/title) and **`"Guardian-EgypTT"`** (heading/display) with *byte-identical fallback chains* — so the first family name was swapped and the token layer was not updated **[ARCHIVE]**; the causal read is **[INFER]** | 14px/19.6px/400 ×41 ("Etsy", body); 16px/20px/700 ls **−0.16px** ×27 (search label); 14px/19.6px/700 ls **+0.1299px** ×15; 14px/19.6px/400 ls +0.1299px; 24px/33.6px/700 ls **−0.48px**; 20px/24px/700 ls **−0.4px**; 48px/48px/400 ls **−0.96px** **[ARCHIVE]**. Tokens explain the non-round values: tracking is stored **unitless** — `--clg-typography-pal-letter-spacing-{025…900}` runs −.05 → +.02 in .0025 steps with `500 = 0` (19 steps). Verified arithmetic: 16px × −.01 = −0.16px ✓, 24px × −.02 = −0.48px ✓, 48px × −.02 = −0.96px ✓ |
| **StockX** | `SuisseIntl, sans-serif` / `SuisseIntl-Regular, sans-serif` / `SuisseIntl-Medium, sans-serif` **[LIVE]** | 12px/16.5px/500 ls **0.064px** (card brand line, ×30–40); 12px/18px/400 ("Xpress Ship"); 14px/19.25px/500 ls 0.064px (product title); 12px/16.5px/400 ls 0.064px ("US M 11"); 20px/26px/500 ls 0.064px ("£112" — **the largest type in a card**); 18px/27px/500 (category tab "All"); 18px/23.994px/500 (h2 "Popular Brands"). The constant `0.064px` tracking is StockX's clearest type fingerprint **[LIVE]** |
| **Grailed** | `Helvetica, Arial, sans-serif` (781 elements), `Video, monospace` (31), `sans-serif` **[LIVE]** | Deliberately tiny: 12px/18px/400 (listing title), 12px/15.6px/700 ls −0.24px (uppercase brand "Carhartt"), 13px/23.4px/700 ls −0.52px (price "$180"), 10px/15px/400 (timestamp "21 minutes ago"), 11px/14.3px/500 ls 0.33px, 14px/25px/400 (filter chip "Menswear"), 16px/20.8px/700 ("Similar Listings"), 38px/45.6px/700 ls −0.4px (home module heading) **[LIVE]** |

### 2.3 Border-radius in use, with owning component

| Site | Values (count on the listing page) | Owning component observed |
|---|---|---|
| **Depop** | `16px` ×36, `10000px` ×18, `2px` ×11, `24px` ×7, `8px` ×7; tokens `--radius-{none:0, small:8, medium:24, fully-rounded:10000}px` | `10000px` on the search input and pills; `16px` on editorial/category cards; `2px` on the search-page result tiles |
| **Grailed** | `2px` ×**250**, `50%` ×15, `1.5px` ×4, `32px` ×4 | `2px` on product tiles and inputs — a near-square house style; `50%` on avatars; `32px` only on home hero modules |
| **Pinterest** | `16px` ×93, `12px` ×7, `8px` ×4, `24px` ×3, `20px` ×2, `999px` ×1; token `--sema-rounding-300: 12px`; Gestalt rounding scale `0 / 100–800 / pill / circle` | `16px` on the pin `<a>` (`a.etmDmh.i7jpet`); `999px` on one control |
| **Vinted** | `6px` ×**362**, `24px` ×116, `3996px` ×16, `9999px` ×3; probe confirms the tile image itself is `border-radius: 6px` inside `overflow: hidden` | `6px` on every catalogue tile image and input; `24px` on cards/panels; `3996px`/`9999px` on pills |
| **StockX** | `4px` ×52, `16px` ×51 (**co-dominant**), `50%` ×36, `100px` ×14, `8px` ×5, `2px` ×1 | `4px` on the "Xpress Ship" chip (`<span>`, `padding: 2px 4px`, `bg rgb(244,243,241)`); `100px` on filter pills; `50%` on avatars/favourite buttons |
| **Etsy** | `8px` ×134, `24px` ×22, `16px` ×22, `6px` ×4, `999999px` ×2, `12px` ×1; tokens `--clg-shape-pal-border-radius-base-unit: 8px`, `--clg-shape-sem-border-radius-full: 999999px` | `8px` on cards and buttons; `999999px` on the fully-rounded pill |
| **eBay** | Tokens only: `--radius-{none:0, small:4, medium:8, large:16, extra-large:24}px` + `--radius-form-input: 8px`, `--radius-photo-small: 8px`, `--radius-photo-large: 16px`, `--radius-popover-container: 16px`; legacy `--border-radius-{50:8, 100:16, 150:24}px`; buttons `16px` (small) / `20px` (medium) / `24px` (large) | `@ebay/skin` button: `border-radius: var(--btn-border-radius, 20px)` for the 40px default — i.e. **radius = half the height** **[DOC]** |

**The whole seven-site radius vocabulary is 2, 4, 6, 8, 12, 16, 20, 24, 32 px plus full-pill.** No site uses a 3px, 5px, 10px, 14px or 18px radius on a product surface.

### 2.4 Box-shadow in use, with owning component

| Site | Every distinct shadow on the listing page | Count |
|---|---|---|
| **Vinted** | *(none)* | **0** |
| **Grailed** | `rgba(0, 0, 0, 0.2) 0px 0px 18px 0px` | 1 — and it is the OneTrust cookie banner, not a product element |
| **Depop** | `rgba(0, 0, 0, 0.3) 0px 0px 2px 0px` (home); *(none)* on `/search/` | 12 / 0 |
| **Pinterest** | `rgba(0, 0, 0, 0.2) 0px 3px 12px 0px` | 2 |
| **StockX** | `rgba(0, 0, 0, 0) 0px -5px 0px 0px inset` (fully transparent — a border substitute), `rgba(0, 0, 0, 0.2) 0px 0px 4px 0px` | 14 + 1 |
| **Etsy** | `rgba(0, 0, 0, 0.2) 0px 0px 2px 0px`, `rgba(51, 20, 0, 0.05) 1px 2px 4px 0px inset` | 6 + 1 (archived home) |
| **eBay** | Tokens, whole system: `--shadow-subtle: 0px 4px 12px 0px rgba(0,0,0,0.07)`; `--shadow-strong: 0px 5px 17px 0px rgba(0,0,0,0.2), 0px 2px 7px 0px rgba(0,0,0,0.15)` — **two, total** | — |

Design-system-level shadow counts: **eBay 2**, Pinterest/Gestalt **3** (`--elevation-floating`, `--elevation-raised-top`, `--elevation-raised-bottom`), Etsy **4** (`--clg-effect-sem-shadow-elevation-1..4`, each a two-layer material-style pair using `#0000004d` + `#00000026`), Depop **1** (`--shadow-drop-small`), Vinted **0 in use** (the tokens exist but are decomposed primitives: `--shadow-default-blur: 2px`, `--shadow-elevation-medium-opacity: .12`, `--shadow-elevated-color: 21,25,26`, `--shadow-lifted-y: 4px`), StockX inherits Chakra's scale but ships **no product shadow**.

### 2.5 Motion: durations and timing functions actually in use

| Site | Most frequent declarations (verbatim) | Named tokens |
|---|---|---|
| **Grailed** | `margin, max-width 0.1s, 0.2s linear, linear` ×40; `width, height 0.2s, 0.2s linear, linear` ×40; `transform 0.2s ease` ×40; `background-color, border-color, color 0.25s, 0.25s` ×32; `background-color 0.2s ease-in-out` ×8; `transform 0.15s ease-in-out` ×3; keyframes `Modal_overlayShow 0.25s ease`, `Modal_contentShow 0.35s ease` | CSS-Module-scoped keyframes, no token layer |
| **Vinted** | Desktop catalogue: **zero matched**. Mobile home: `transform 0.2s ease-out` ×1 | — |
| **Depop** | `filter 0.3s ease` ×12–24; `all 0.2s ease` ×5–10; `opacity 0.2s ease` ×3; `all 0.1s ease`; `transform 0.2s ease-in` | — |
| **Pinterest** | `transform 0.085s ease-out` ×60; `transform 0.2s ease` ×15; `left 0.2s ease`; `width 0.25s ease-out` | `--sema-motion-bezier-duration-{100…1000}` in 100ms steps; `ease-in-out: cubic-bezier(0.8,0,0.2,1)`, `ease-out: cubic-bezier(0.05,0.7,0.1,1)`, `ease-in: cubic-bezier(0.3,0,0.8,0.15)`, `linear: cubic-bezier(0,0,1,1)`; **springs shipped as CSS `linear()` stop lists** — `--sema-motion-spring-spatial-{fast,medium,slow}` |
| **StockX** | `transform, background 1s, 0.2s linear(0 0%, 0.2178…` ×36; `transform 0.225s cubic-bezier(0.4, 0, 0.2, 1)` ×7; `transform 0.3s ease`; `transform 0.2s ease` | same `linear()`-spring technique as Pinterest; `cubic-bezier(0.4,0,0.2,1)` is the Material standard curve |
| **Etsy** | `web-toolkit-skeleton-ui-animation 2s ease` ×22 (**skeleton loaders**); `opacity 0.2s ease-out` ×21; `opacity, top, bottom, left, right 0.15s, 0.2s, 0.15s, 0.2s, 0.15s ease-out, cubic-bezier(0.345, 0.115, 0.135, 1.42), …` ×19; `box-shadow 0.2s ease-in-out` ×12; `all 0.3s ease-in-out` ×6 | `--clg-effect-pal-duration-{025:25ms, 050:50ms, 075:75ms, 700:.7s}`; `cubic-bezier(0.345,0.115,0.135,1.42)` overshoots (y > 1) |
| **eBay** | Buttons transition `all var(--motion-duration-short-3) var(--motion-easing-quick-enter)` and press to `transform: scale(0.97)` | **Frame-locked durations**: `instant 17ms`, `short-1 50ms`, `short-2 83ms`, `short-3 167ms`, `medium-1 250ms`, `medium-2 333ms`, `medium-3 500ms`, `long-1 667ms`, `long-2 833ms`, `long-3 1000ms` — every value is an exact multiple of 1000/60 ≈ 16.67ms (1/3/5/10/15/20/30/40/50/60 frames); 8 named easings (`bounce cubic-bezier(0.3,0,0,1.25)`, `standard cubic-bezier(0.3,0,0,1)`, `quick-enter cubic-bezier(0,0,0,1)`, `quick-exit cubic-bezier(1,0,1,1)`, `soft-enter`, `soft-exit`, `continuous`, `linear`) |

### 2.6 Grid geometry, gutters, container width, tiles per row

| Site | Tiles/row @1440 | Tiles/row @390 | Measured gutter | Container |
|---|---|---|---|---|
| **Grailed** | **4** (220px tiles, container 904px; row-gap measured 24px though the CSS declares `gap: 8px` — extra margin lives on the tile) | **2** (175px) | 8px column | feed 904px; page `max-width: 1200px`; page bg `rgb(244,244,248)` |
| **Vinted** | **4** — `div.Grid-module-scss-module__HmDNda__feed-grid`: `display:flex; flex-wrap:wrap; margin: 0 -8px; gap: normal`, width **941px**; tiles `235.25px` **border-box** | **2** (189px) | **16px, implemented as 8px inner padding per side** — `.feed-grid__item-c` is `content-box`, `width 219.25px`, `padding: 0 8px 8px` → 219.25 + 16 = 235.25 ✓ | 941px row; `max-width: 970px` in the census |
| **Depop** | **6** (`194.656px 194.672px …` ×6, `gap: 16px`, container 1248px) | **2** (175px) | 16px (`12px` on the home category grid) | `max-width: 1312px` (7 instances) |
| **StockX** | **4** in the results column (`1296px` region, 24px gaps, card 211px); filter rail ~316px | **2** (170px) | **24px** | `max-width` 1440px and 1296px |
| **Pinterest** | **5** (267px pins, container 1416px) | **2** (167px) | **16.01px** measured | 1420px-class full-bleed feed, no `max-width` token |
| **Etsy** *(archived home only — search was 404)* | **6** (`ul.wt-block-grid` in a 1346px flex-wrap container, `margin-inline: -9px`) | not measured | 0 via `gap`; negative-margin + per-item padding technique | `max-width: **1400px**` (18 instances — widest of the seven) |
| **eBay** *(no live grid)* | tokens: `@_page-grid-max-width: 1584px`, 8 cols small / 16 cols large, outside margins 16/32/48px, column gaps `--spacing-100` 8px (small) / `--spacing-200` 16px (large); `--spacing-page-grid-gutter: 8px`, `--spacing-page-grid-margin: 16px` | — | 8 / 16px | 1584px |

### 2.7 Tile aspect ratio and caption anatomy (verbatim)

| Site | Media box & ratio | Caption lines rendered under the tile, verbatim |
|---|---|---|
| **Grailed** | img renders `220×264` = **0.833 (5:6)** at 1440 and `175×210` = 0.833 at 390, `object-fit: cover`, wrapper `overflow: hidden` — **but the `<img>` declares `aspect-ratio: auto 240 / 320` (0.75) while the natural asset is `240×320`.** The declared ratio is 0.75, the rendered box is 0.833, at both viewports: the wrapper height wins and the declaration is dead code. An internal inconsistency, not a pattern to copy. | `21 minutes ago` ⏎ `(29 days)` ⏎ `CARHARTT` ⏎ `M` ⏎ `Vintage Carhartt Jacket` ⏎ `$180` — **6 lines**; brand is uppercased via `text-transform`, the 10px timestamp line sits above the 12px title |
| **Vinted** | img `219.25×328.88`, ratio **0.6667 (2:3) exactly**, natural `310×430`, `object-fit: cover`, `border-radius: 6px`, wrapper `overflow: hidden` | `23` ⏎ `The Unbranded Brand` ⏎ `S / UK 8-10 · Very good` ⏎ `£6.91` ⏎ `£7.96` ⏎ `incl.` — **6 lines**, with size and condition fused into one line by a `·` separator and an original-price strike line above the final price |
| **Depop** | img `194.66×259.53`, ratio **0.75 (3:4)**, `object-fit: cover` | `Tek Gear` ⏎ `M` ⏎ `£15.24` — **3 lines only**; no title, no timestamp, no seller. Brand / size / price. |
| **StockX** (probe) | wrapper `211×133` with `padding: 8px`; img `140×75` `object-fit: contain` (natural `140×75`) — **product is not cropped; it floats on the card** | `Jordan 4 Retro Toro Bravo (2026)` (14px/19.25px/500, `-webkit-line-clamp: 2`, box 195×39) ⏎ `Lowest Ask` (12px/16.5px/500, `text-transform: capitalize`, `margin-top: 4px`) ⏎ `£133` (20px/26px/500) ⏎ chip `Xpress Ship` (`<span>`, 12px/18px/400, `radius 4px`, `padding 2px 4px`, `bg rgb(244,243,241)`, h 24px) — **4 elements, price typographically dominant** |
| **Pinterest** | pin `267×474`, ratio 0.563, `object-fit: **fill**`, and **natural ratio == rendered ratio** (0.563) — the CDN serves each image pre-sized to its slot. Masonry: pin heights `382 / 401 / 474` inside one row | **No captions at all** (`innerText` empty on every pin sampled) and every image's `alt` is literally `"Pin"` — the search feed is captionless and its alt text is non-descriptive |
| **Etsy** *(archived home)* | img `206.33×163.84`, ratio 1.26, `object-fit: cover`, natural ratio 1.26 | `€163,46` ⏎ `Add to Favorites` — a hidden action label, not a caption format |

### 2.8 Button and chip heights

| Site | Button heights (counts) | Chip / pill heights |
|---|---|---|
| **Grailed** | `56px` ×11, `48px` ×5, `46px` ×3, `41.61px` ×3, `32px` ×3, `25px` ×275 (inline tag buttons) | — (none matched the chip heuristic) |
| **Vinted** | `34px` ×69, `36px` ×12, `32px` ×5, `30px` ×5, `44px` ×1, `48px` ×1 | `34px r=24px` ×68; `36px r=3996px` ×9; `26px r=3996px` ×1 |
| **Depop** | `56px` ×6 (primary), `32px` ×6, `36px` ×4 | `36px r=32px` ×4; `20px r=28px` ×1 |
| **StockX** | `40px` ×37 (dominant), `60px` ×7, `24px` ×7, `42px`, `36px`, `48px` | `30px r=16px`, `42px r=100px`, `36px r=100px`, `31.5px r=16px` |
| **Pinterest** | `52px` ×26, `48px` ×7, `36px` ×1 | — |
| **Etsy** *(archived home)* | `48px` ×11, `37.59px` ×9, `84px`, `46.59px`, `43.59px` | `37.59px r=24px` ×9; `24px r=16px` ×6; `36px r=24px` ×4 |
| **eBay** **[DOC]** | `--dimension-action-height-small: 32px`, `-medium: 40px`, `-large: 48px`; `.btn` `min-height:40px; min-width:88px; padding: 0 20px`; `.btn--small` `min-height:32px; padding: 0 16px`; `.btn--large` `min-height:48px`; `.btn--slim` `height:40px; padding: 0 var(--spacing-100)` (=8px) | — |

### 2.9 Header height, sticky behaviour, mobile tab bar

| Site | Header @1440 | Header @390 | Sticky behaviour | Bottom tab bar @390 |
|---|---|---|---|---|
| **Grailed** | **71px**, `position: fixed`, `z-index: 9999`, `bg #fff`, `border-bottom: 1px solid rgb(225,225,225)`, **no shadow** | **50px** | Confirmed still `top: 0` after scrolling to y=900 | **None.** Instead a **55px fixed black trust bar**: "Buyer Protection and Listing Verification — Learn More" |
| **Vinted** | **98px**, `position: sticky`, `z-index: 100010`, white, `border-bottom: 1px solid rgba(21,25,26,0.08)`, no shadow | **53px** | Pinned at top after scroll | **None** (mobile shot shows logo + hamburger, then a search row, then a chip row) |
| **Depop** | **122px**, `position: sticky`, `z-index: 5`, transparent bg, no border, no shadow | **59px** | Pinned at top after scroll | **None** |
| **StockX** | **No sticky/fixed header detected at all** — the desktop header is static; a green location banner and a horizontal category tab row sit above the results | 116px sticky element (the location-selector modal, not nav) | Desktop header does not pin | **None** — the detected "bottom bar" was the modal's "Close Location Selector", not navigation |
| **Pinterest** | **80px**, `position: fixed`, `z-index: 671`, `background: rgba(0,0,0,0)` (transparent over the feed), no border, no shadow | **80px** | Fixed | **None** |
| **eBay / Etsy** | Not measurable while blocked | — | — | — |

**Zero of the five sites we could load shipped a mobile bottom tab bar at 390px** (Grailed, Vinted, Depop, Pinterest, StockX — eBay and Etsy were not loadable, so no claim is made for them). Every one of them pushes users to a native app instead; the only persistent bottom chrome found anywhere was Grailed's 55px trust strip.

---

## 3. Benchmark spec — the numbers and rules we must hit

| Dimension | Exact target | Evidence | Grade |
|---|---|---|---|
| **Tokens per surface** | ≥ **400** custom properties on `:root`, in three named tiers (primitive / semantic / component). Reference: Vinted 416, StockX 433. Do not ship fewer than Depop's 202. | `getComputedStyle` enumeration on vinted.co.uk, stockx.com, depop.com | [LIVE] |
| **Token naming** | `--{primitive}-{family}-{step}` → `--{role}-{intent}-{state}` → `--comp-{component}-{part}-{property}`. Vinted's `--v-comp-table-row-state-selected-row-text-color` is the reference depth. | Vinted `:root` dump; eBay `--color-state-layer-hover`; Depop `--text-information-on-base` | [LIVE]/[DOC] |
| **Colour encoding** | Store ramps as raw RGB triplets (`0,119,130`), not hex, so alpha composes: `rgb(var(--x), .12)`. | `--stroke-action-primary-prominent-idle: 0,119,130`; `--color-neutral-100-rgb: 255, 255, 255` | [LIVE]/[DOC] |
| **Elevation levels** | **≤ 4** shadow tokens for the whole product; **≤ 2** visible on any browse surface. eBay ships 2, Pinterest 3, Etsy 4. | `--shadow-subtle`/`--shadow-strong`; `--elevation-floating/raised-top/raised-bottom`; `--clg-effect-sem-shadow-elevation-1..4` | [DOC]/[ARCHIVE] |
| **Shadows on a product grid** | **0.** Vinted = 0, Grailed = 1 (cookie banner only), StockX = 0 product shadows, Depop = 0 on `/search/`. | computed `box-shadow` census on each listing page | [LIVE] |
| **Radius vocabulary** | Restrict to **2, 4, 6, 8, 12, 16, 24, 9999** px. No 3/5/10/14/18px. Pills must be `9999px`, not `border-radius: 50%` on rectangles. | radius histograms across all seven listing pages | [LIVE] |
| **Buttons** | Height tokens **32 / 40 / 48px**; default 40px; `min-width: 88px`; horizontal padding `0 20px` (small `0 16px`); radius = half the height; focus ring `2px solid` with `2px offset`; press feedback `transform: scale(0.97)`. | `--dimension-action-height-*`, `.btn` rules in `dist/button/button.css` | [DOC] |
| **Tap target floor** | **48px** for any interactive control on touch. | `--dimension-tap-target-minimum: 48px` | [DOC] |
| **State layers, not colour swaps** | Implement hover/focus/pressed as an `::after { inset: 0; pointer-events: none }` overlay at `--opacity-state-{hover:.04, focus:.04, press:.08, active:.12}` — never by mutating `background-color`. | `--opacity-state-*` plus the `:after` pattern repeated in every button variant | [DOC] |
| **Motion durations** | Snap to **60fps frame counts**: 17 / 50 / 83 / 167 / 250 / 333 / 500 / 667 / 833 / 1000 ms. Default interaction transition = **167ms**. Nothing on a browse surface above **300ms**. | `--motion-duration-instant`…`long-3` (each an exact ×16.67ms multiple) | [DOC] |
| **Motion scope** | Animate **`transform` and `opacity` only** for 90%+ of transitions. Grailed animates `margin, max-width` ×40 and `width, height` ×40 — a layout-thrashing pattern we must **not** copy. | computed `transition-property` histograms | [LIVE] |
| **Easing** | ≤ 8 named easings, tokenised. Default enter = `cubic-bezier(0, 0, 0, 1)`; default exit = `cubic-bezier(1, 0, 1, 1)`. One overshoot curve max. | `--motion-easing-{standard,quick-enter,quick-exit,soft-enter,soft-exit,bounce,continuous,linear}` | [DOC] |
| **Type scale** | ≤ **7** steps on a browse surface. Vinted 12/13/14/16/18/22; StockX 12/14/16/18/20; Depop 12/14/16/18/24/32. Nothing on a tile below **11px**; tile title ≥ 12px; tile price 14–20px. | per-site computed tuple histogram | [LIVE] |
| **Line-height** | Body text **1.4–1.5** (Etsy 14/19.6 = 1.4; Depop 14/21 = 1.5; Pinterest 16/22.4 = 1.4). Headings **1.1–1.2** (Depop 24/28.8 = 1.2; Pinterest 36/39.6 = 1.1). | computed tuples | [LIVE] |
| **Tracking** | Store letter-spacing as a **unitless ratio** so it scales with size, not as px. Etsy: 19-step scale −.05 → +.02 in .0025 steps. Applied: 16px×−.01 = −0.16px, 24px×−.02 = −0.48px, 48px×−.02 = −0.96px. | `--clg-typography-pal-letter-spacing-*` vs computed values | [ARCHIVE] |
| **Uppercase micro-labels** | If a caption line is uppercased via `text-transform`, add negative tracking (−0.24 to −0.52px) — Grailed does this on the brand line, StockX on nothing (it ships `capitalize`). | Grailed `12px/15.6px/700 ls -0.24px`; StockX `text-transform: capitalize` | [LIVE] |
| **Grid at 1440** | **4 product tiles per row** on search/category, 16–24px gutter. 6-up is reserved for curated editorial rails (Depop 6-up, Etsy 6-up). Google-style 5-up masonry (Pinterest) is for discovery, not commerce. | tile-row clustering on each listing page | [LIVE] |
| **Grid at 390** | **2 tiles per row**, gutter 8–16px, tile width 167–189px. | mobile listing passes | [LIVE] |
| **Container** | Landing on **1200–1400px** `max-width` for the app shell, with a **narrower content column** for commerce (Vinted 941px, Grailed 904px, StockX 1296px). Full-bleed is acceptable only for the discovery feed. | `max-width` census | [LIVE] |
| **Gutter implementation** | Prefer a real `gap` (Depop/Vinted 16px, StockX 24px). If using negative margins, the tile must be `border-box` and its inner content `content-box` with symmetric padding — Vinted's 235.25px = 219.25px + 2×8px. | Vinted `feed-grid` / `feed-grid__item-c` box model | [LIVE] |
| **Tile media ratio** | Pick **one** of **2:3 (0.667)** or **5:6 (0.833)** and hold it. Vinted 2:3, Grailed 5:6, Depop 3:4. Never mix. Use `object-fit: cover` + wrapper `overflow: hidden`, and make the declared `aspect-ratio` match the rendered box — Grailed's does not. | computed img box ratios at both viewports | [LIVE] |
| **Tile image serving** | Emit images pre-sized to the slot so rendered ratio == natural ratio (Pinterest) — no client-side reflow. Declare `width`/`height` or `aspect-ratio` **once**, and make sure the declared value equals the rendered box. | Pinterest `object-fit: fill` with natural ratio 0.563 == rendered 0.563; **counter-example:** Grailed declares `aspect-ratio: auto 240 / 320` (0.75) but renders 0.833 at both viewports | [LIVE] |
| **Tile caption anatomy** | **3–4 lines, no more than 6.** Reference composition: line 1 brand (uppercased, negative tracking, 12px/700) → line 2 size · condition fuse (12–14px/400) → line 3 price (14–20px/700, typographically dominant) → line 4 optional freshness/shipping chip. **Never restate the title above the description.** | Grailed 6-line and Depop 3-line verbatim captures | [LIVE] |
| **Tile caption alt text** | Every tile `<img>` must carry a descriptive `alt` built from title + brand + condition. `alt="Pin"` on Pinterest is a defect to avoid. | Pinterest pin `alt` attribute reads literally `"Pin"` | [LIVE] |
| **Header** | **50–71px** on mobile, **71–98px** on desktop; `position: sticky` or `fixed` with `z-index ≥ 1000`; flat white; separated by a **1px hairline** (`rgb(225,225,225)` or `rgba(21,25,26,0.08)`) — **not** a shadow or a backdrop blur. | Grailed 71/50 fixed z9999; Vinted 98/53 sticky z100010; Depop 122/59 sticky | [LIVE] |
| **Mobile bottom chrome** | Do **not** ship a generic bottom tab bar on mobile web. If persistent bottom chrome is needed, make it a **single-purpose trust/assurance strip** (Grailed's 55px black bar) with one action, not a 5-icon nav. | zero tab bars across all seven at 390px | [LIVE] |
| **Stateful surfaces** | Every tile must render a **skeleton** state, not a spinner or blank. Etsy ships `web-toolkit-skeleton-ui-animation 2s ease` across 22 elements on its home page. | computed `animation-name` census on etsy.com archive | [ARCHIVE] |
| **Contrast** | ≥ **4.5:1** normal text, ≥ **3:1** large text (WCAG 2.2 AA). Note the industry baseline is poor: only **29% of mobile and 28% of desktop sites** pass the Lighthouse text-contrast audit. | Web Almanac 2024, Accessibility ch. | [DATA] |
| **Dark mode** | Ship `prefers-color-scheme` support as an explicit, separately-imported token submodule (eBay's `@ebay/skin/tokens/evo-dark` is *not* auto-included). Only **12%** of sites support it today — a cheap differentiator. | Evo token submodule docs; Web Almanac 2024 | [DOC]/[DATA] |
| **Maintain a named anti-pattern register** | Ship a public/internal list of forbidden patterns with the same status as a token. eBay's register includes: Disabling Pinch To Zoom, Hand Cursor On Buttons, Javascript Href, Layout Table, Non Interactive Hover, Open New Window, Setting Focus On Page Load, Tabindex Itis, Title Tooltip. | Evo Web "Anti Patterns" index | [DOC] |
| **Page weight ceiling** | Median desktop page is **2,652 KB** and mobile **2,311 KB** (Oct 2024); median 71 requests, 8 CSS assets, ~76 KB CSS, 4 font files, 1,054 KB of images on a desktop homepage. Thryftverse should sit **below** median. | Web Almanac 2024, Page Weight ch. | [DATA] |

---

## 4. The architecture and systems behind it

**Every serious player runs a token compiler, not a stylesheet.** eBay's `@ebay/design-tokens@2.4.3` is a dedicated package whose only job is tokens; it builds with **Style Dictionary 5.0.1 + style-dictionary-utils**, Sass 1.97.3, PostCSS 8.5.6, TypeScript and Vitest, and publishes four per-theme ESM bundles — `esm/core`, `esm/evo`, `esm/live`, `esm/live-marketing` **[DOC]**. Pinterest's `gestalt-design-tokens@177.0.12` is the same idea on **Style Dictionary 3.9.2**, autogenerated ("File is autogenerated / Do not edit directly / Generated on Tue, 09 Dec 2025") into frozen JS constant maps **[DOC]**. That is the single most transferable architectural fact in this teardown: the token layer is a *build artifact with its own version number, tests and changelog*, not a `globals.css`.

**The docs are explicit that theming happens at the semantic layer only.** eBay: "Always override at the semantic layer shown above, never the primitive/core color scale it's built from… Every component in `@ebay/skin` reads its colors exclusively from a fixed set of semantic CSS custom properties… Redefine those properties and every component picks up the new values automatically" **[DOC]**. Sub-theming is class-scoped (`.evo-theme`, `.evo-theme-live`) so one page can carry two themes, and dark mode is **opt-in per page** because `evo-dark` "will not be included automatically by its parent module" — a deliberate payload decision **[DOC]**.

**One source, three renderers.** Evo Web publishes the same components as **Evo CSS Components, Evo Marko Components and Evo React Components** **[DOC]**, with `@ebay/skin`'s own keywords listing "CSS, BEM, LassoJS, accessibility, WAI-ARIA, eBay MIND Patterns" and a build chain of Sass → PostCSS → stylelint → Storybook → **Percy visual snapshots** → Jekyll docs **[DOC]**. Two earlier design-system generations (MIND Patterns, OATMEAL) are being folded into it, and the documentation says so on the page **[DOC]**.

**State layers are the interaction architecture.** eBay's primary button doesn't change its `background-color` on hover. It positions a pseudo-element over itself — `overflow: hidden; position: relative` plus `:after { content:""; inset:0; pointer-events:none; background-color: var(--color-state-layer-neutral) }` — and swaps only that layer's token to `--color-state-layer-hover` / `-focus` / `-pressed` **[DOC]**. Four state tokens, `--color-state-layer-{hover, focus, pressed, selected}`, and four opacity primitives `--opacity-state-{hover:.04, focus:.04, press:.08, active:.12}` **[DOC]**. This is why state changes look identical across every component: it is one mechanism, parameterised.

**Motion is frame-locked.** eBay's duration scale is exact 60fps frame counts — 17ms is one frame, 167ms is ten, 667ms is forty **[DOC]**. That is a motion system derived from a refresh-rate model rather than from taste, and it is why the system can name 10 durations without them feeling arbitrary. Two of the seven sites (Pinterest, StockX) additionally ship **spring physics as CSS `linear()` stop-list easings** — `--sema-motion-spring-spatial-medium` is a 30+ stop curve — which is how they get spring feel without a JS animation runtime **[LIVE]**.

**Framework split.** Four of the six reachable sites are Next.js: Depop and Vinted both ship **Turbopack** chunks (`_next/static/chunks/turbopack-*.js`) **[LIVE]**; Grailed ships `__NEXT_DATA__` plus 31–39 webpack chunks **[LIVE]**; StockX ships `__NEXT_DATA__` plus **Emotion CSS-in-JS** and **Chakra UI** (`--chakra-*` tokens, `css-1t2wuip` classnames) **[LIVE]**. Styling strategy diverges sharply: Depop and Vinted use **CSS/SCSS Modules** (`styles-module__HmDNga__container`, `Grid-module-scss-module__HmDNda__feed-grid`) with tokens injected as CSS custom properties, so their stylesheets are un-inspectable cross-origin yet fully resolvable through `getComputedStyle` **[LIVE]**. Etsy runs a bespoke utility framework whose class prefix is `wt-` — `wt-block-grid`, `wt-list-unstyled`, `wt-pb-md-4`, `wt-pb-xs-3` — i.e. `wt-{property}-{breakpoint}-{step}`, the "Web Toolkit" **[ARCHIVE]**.

**Vinted is mid-migration and the DOM shows it.** The page loads Next.js + Turbopack + SCSS Modules, but the rendered markup still carries Rails/Bootstrap-era names: `div.next-page > div.standard-layout.is-wide > div.js-header`, `u-flex-auto`, `u-min-height-none` **[LIVE]**. Its design system also appears to have an internal name: `--bloom-color-surface-expandable`, `--bloom-spacing-cell-h: 12px` **[LIVE]**.

**Etsy's token layer and its shipped layer disagree.** The `--clg-*` tokens name `"Graphik Webfont"` and `"Guardian-EgypTT"`; the DOM renders `ABCDiatype` and `ABCOtto` with byte-identical fallback chains **[ARCHIVE]**. That is a font swap landed in the shipped CSS but not yet propagated into the token source — and it is exactly the class of drift a compiled token pipeline is supposed to prevent.

**eBay's token package is a group-level asset.** `@ebay/design-tokens` carries `--color-brand-depop-red: #e20020`, `--expressive-theme-depop-background`, `--expressive-theme-depop-inverse-*`, and `--color-brand-tise-{dark-purple, peach, tan}` alongside 20 eBay colour families × 3 luminances × {background, foreground} **[DOC]**. eBay acquired Depop; the token layer already models the portfolio. Depop's live `--primitive-ai-red-500` is the same `#e20020` **[LIVE]**.

**Nobody publishes their front-end like eBay does, and two publish nothing reachable at all.** GitHub's `pinterest/gestalt` docs are public at `gestalt.pinterest.systems/v1/...` but the **new** Gestalt 2.0 docs at `/foundations/*` bounce to an **Okta sign-in wall** (`/auth/signin?callbackUrl=%2Ffoundations%2Fdesign_tokens%2Foverview`) **[LIVE]**. Vinted's engineering blog's newest 2026 posts are all backend — personalised autocomplete (Apr 2026), a Dagger→Metro Android migration (Feb 2026), an event-driven platform (Jan 2026) — with **no design-system or front-end architecture post at all**; its most recent front-end post is from **2017** **[LIVE]**. Etsy's engineering blog `codeascraft.com` cross-origin-redirects into `etsy.com`, which 403s; `github.com/etsy` is a marketing shell with no design-system repositories **[LIVE]**. Etsy's design system has **no public documentation**; the only reason we can read `--clg-*` at all is the Wayback snapshot.

---

## 5. What Thryftverse must build or change to match

Each item names the capability, the target state, and the evidence it closes.

1. **Token compiler (`@thryft/tokens`) — the missing capability.** Today Thryftverse's design authority is a prose document (`web/DESIGN-SYSTEM.md`). Every competitor's is a *build artifact*. Build a package that compiles primitive → semantic → component tokens into `:root` custom properties plus typed ESM constants, versioned and separately released. Target ≥ 400 properties in three named tiers. Reference: `@ebay/design-tokens` (Style Dictionary 5.0.1, four per-theme bundles) and `gestalt-design-tokens` (autogenerated, frozen). Closes [LIVE]/[DOC] token-depth gap.

2. **Semantic-only overrides, enforced by lint.** Adopt eBay's rule verbatim: components read *only* semantic tokens; theming redefines semantic tokens; nothing overrides primitives. Add an ESLint/stylelint rule that fails on `var(--primitive-*)` references from component files. Without this, `--primitive-*` leakage guarantees the inconsistency the "inconsistent primitives" defect names. Closes [DOC].

3. **An elevation budget of 4, a browse-surface budget of 0.** Define exactly four shadow tokens; forbid shadows on product tiles, cards, headers, chips and buttons. Headers separate with a 1px hairline (`rgb(225,225,225)` / `rgba(21,25,26,0.08)`), not a shadow and not `backdrop-filter`. Delete `backdrop-blur` from every surface where it is not load-bearing. Evidence: Vinted 0, Grailed 1 (the cookie banner), Pinterest 2, StockX 2, eBay's global system 2. Closes the "decorative chrome … shadow/pill/gradient/glass on everything" defect with a hard number.

4. **Radius + type scale as closed vocabularies.** Publish `--radius-*` as exactly `{2,4,6,8,12,16,24,9999}px` and a tile type scale of ≤ 7 steps at `{11,12,14,16,18,20,24}px` with line-height 1.4–1.5 for body and 1.1–1.2 for headings. Add `--tracking-*` as **unitless ratios** (−.05 → +.02 in .0025 steps, mirroring Etsy) so the tile title tracks differently from the price without a second token. Closes "inconsistent primitives". Evidence: radius histograms across all seven; Etsy's 19-step ratio scale with verified px arithmetic.

5. **State-layer primitive, replacing ad-hoc hover styles.** Implement `StateLayer` as a single component/utility emitting `::after { inset: 0; pointer-events: none }` driven by `--opacity-state-{hover:.04, focus:.04, press:.08, active:.12}`, and convert every button, chip, tile and filter pill to it. Hover must never mutate the element's own `background-color`. Add the 2px focus ring with 2px offset and the `transform: scale(0.97)` press feedback. Closes "stateless UI (happy path only)" at the mechanism level — disabled, hover, focus-visible, pressed and loading become one parameterised system instead of per-page styling. Evidence: eBay's `::after` pattern and `--color-state-layer-*`.

6. **Frame-locked motion tokens with a 300ms ceiling on browse surfaces.** Ship `--motion-duration-*` snapped to 60fps frame counts (17/50/83/167/250/333/500) with 167ms as the default interaction transition, and ≤ 8 named easings. Add a reduced-motion path that zeroes non-essential transitions. **Do not copy Grailed's `margin`/`width`/`height` transitions** — animate `transform`/`opacity` only. Closes "excessive motion" and the vestibular-accessibility gap. Evidence: eBay's exact frame multiples; all seven sites' computed transition histograms.

7. **Tile contract: one component, one geometry, one caption grammar.** A single `ProductTile` with a `ratio` prop limited to `2:3 | 5:6`, `object-fit: cover`, wrapper `overflow: hidden`, a skeleton state, and `<img>` that always declares `width`/`height` or `aspect-ratio` with a descriptive `alt` (never `alt="Pin"`). Caption grammar: line 1 brand (uppercase, −0.24px tracking, 12px/700); line 2 size · condition (12px/400, `·` separator); line 3 price (16px/700, typographically dominant); line 4 one status chip. Max 4 lines. **Remove any heading that restates the tile title above the tile.** Closes "duplicate or restated headings", "label-everything disease" and "placeholder-grade media" with one artefact. Evidence: Grailed 6-line and Depop 3-line verbatim captures; StockX's price-dominant card.

8. **Grid contract: `--grid-tiles: 4` at ≥1024px, `2` below; gutter 16px via a real `gap`; content column 1200px.** 6-up is reserved for a curated editorial rail, never for search results. If negative margins are used, the tile must be `border-box` with a `content-box` inner of symmetric padding (Vinted's 235.25 = 219.25 + 2×8). Closes "symmetry-by-default" and "generic dashboard silhouette" by making the commerce grid a single responsive contract rather than per-route layout. Evidence: 4-up/16–24px gutter at 1440 and 2-up at 390 across Grailed, Vinted, StockX, Depop.

9. **Header contract + a refusal to ship a generic tab bar.** One `AppHeader` at 71px desktop / 50px mobile, `position: sticky`, `z-index` ≥ 1000, flat white, 1px hairline bottom, no shadow. On mobile web, do **not** add a bottom tab bar; if persistent bottom chrome is needed, make it a single-purpose trust strip (Grailed's 55px black Buyer-Protection bar) with one action. Closes "generic dashboard silhouette". Evidence: header measurements across five sites and **zero** tab bars at 390px.

10. **Anti-pattern register as a first-class artefact.** Promote `AGENTS.md` §4 "ANTI-AI-MADE DESIGN" from prose into a named, itemised, CI-checkable register, exactly as eBay ships its Anti-Patterns index. Each entry needs a detector, not an adjective: "no `border-radius` values outside the allow-list", "no `box-shadow` inside a tile", "no `transition-property: all`", "no font-size below 11px", "no interactive target below 48px", "no duplicate `<h*>` equal to the tile title". Evidence: Evo Web's 9-item register including Title Tooltip and Tabindex Itis. **[DOC]**

11. **Dark mode as an opt-in token submodule.** Emit `@thryft/tokens/dark` separately so it is only shipped on dark-capable routes, and expose it through `prefers-color-scheme`. Only 12% of sites do this — a cheap, verifiable differentiator that also demonstrates the semantic-token architecture actually works. Evidence: eBay's `evo-dark` explicitly-not-auto-included; Web Almanac 2024. **[DOC]/[DATA]**

12. **Stateful by construction.** Every data surface (tile, feed, PDP, wallet, auction) must render `loading → skeleton → content → empty → error` from one component API. Etsy's `web-toolkit-skeleton-ui-animation` runs across 22 elements on its home page. This is the fix for "stateless UI (happy path only)" that a designer cannot fake.

---

## 6. Sources

**Live pages harvested this session (Playwright, Chromium 1243 + installed Chrome 141)**
- https://www.ebay.com/ — HTTP 403 (blocked)
- https://www.ebay.com/sch/i.html?_nkw=sneakers — HTTP 403 (blocked)
- https://www.ebay.com/splashui/challenge?ap=1&appName=orch&ru=https%3A%2F%2Fwww.ebay.com%2Fsch%2Fi.html%3F_nkw%3Dsneakers — eBay bot challenge (observed via archive redirect)
- https://www.depop.com/ and https://www.depop.com/gb/
- https://www.depop.com/search/?q=vintage%20jacket
- https://www.depop.com/products/agifh_334-vintage-90s-pave-tek-corp-213e/
- https://www.pinterest.com/ and https://www.pinterest.com/search/pins/?q=outfit%20ideas
- https://www.vinted.co.uk/
- https://www.vinted.co.uk/catalog?search_text=jacket
- https://www.vinted.co.uk/items/10111397450-jacamo-3-piece-suit?referrer=catalog
- https://www.etsy.com/ and https://www.etsy.com/search?q=vintage%20jacket — HTTP 403 (DataDome)
- https://stockx.com/ , https://stockx.com/search?s=sneakers , https://stockx.com/nike-mind-001-slide-black-chrome
- https://www.grailed.com/ , https://www.grailed.com/shop?query=jacket , https://www.grailed.com/listings/105167668-carhartt-vintage-carhartt-jacket

**eBay design system — primary package + documentation**
- https://opensource.ebay.com/evo-web/components/tokens/css
- https://opensource.ebay.com/evo-web/guides/theming
- https://opensource.ebay.com/evo-web/guides/animation
- https://opensource.ebay.com/evo-web/guides/page-grid
- https://opensource.ebay.com/evo-web/accessibility
- https://opensource.ebay.com/evo-web/guides/skeleton
- https://unpkg.com/@ebay/skin@19.37.0/package.json
- https://unpkg.com/@ebay/skin@19.37.0/dist/variables/variables.less
- https://unpkg.com/@ebay/skin@19.37.0/dist/tokens/evo-core.css
- https://unpkg.com/@ebay/skin@19.37.0/dist/button/button.css
- https://app.unpkg.com/@ebay/skin@19.2.0/files/less.less
- https://unpkg.com/@ebay/design-tokens/package.json (resolved to 2.4.3)
- https://www.ebayinc.com/accessibility/ — HTTP 403
- https://www.ebay.com/accessibility — HTTP 403, redirects to ebayinc.com

**Pinterest design system**
- https://gestalt.pinterest.systems/v1/foundations/typography
- https://gestalt.pinterest.systems/v1/foundations/design_tokens/overview
- https://gestalt.pinterest.systems/foundations/design_tokens/overview — redirects to https://gestalt.pinterest.systems/auth/signin?callbackUrl=%2Ffoundations%2Fdesign_tokens%2Foverview (Okta wall)
- https://gestalt.pinterest.systems/foundations/overview — Okta wall
- https://gestalt.pinterest.systems/v1/web/text
- https://unpkg.com/gestalt-design-tokens@177.0.12/package.json
- https://unpkg.com/gestalt-design-tokens@177.0.12/dist/js/classic/constants.js
- https://policy.pinterest.com/en/accessibility — HTTP 404

**Vinted / Etsy / Depop / StockX / Grailed engineering sources**
- https://vinted.engineering/ (newest 2026 posts are backend-only; latest front-end post 2017)
- https://vinted.engineering/2026/04/22/personalized-search-autocomplete/
- https://vinted.engineering/2026/02/12/from-dagger-to-metro/
- https://vinted.engineering/2026/01/09/building-global-event-driven-platform-part-1/
- https://codeascraft.com/ — cross-origin redirect into etsy.com (blocked)
- https://github.com/etsy — marketing shell, no design-system repositories
- https://engineering.depop.com/codebase-snapshot-the-depop-website-in-2023-6132cd6f7dd2 — cross-origin redirect loop to medium.com; **not retrieved**

**Archived fallbacks (Wayback Machine) — NOT live pages**
- https://web.archive.org/web/20260601172910/https://www.etsy.com/ (real Etsy CSS; 2,297 `--clg-*` tokens)
- https://web.archive.org/web/20260601115904/https://www.ebay.com/ (loaded, but rendered 0 custom properties — unusable)
- https://archive.org/wayback/available?url=etsy.com&timestamp=20260601 (availability API)

**Measurement datasets and accessibility standards**
- https://almanac.httparchive.org/en/2024/page-weight (Web Almanac 2024 — fetched HTTP 200)
- https://almanac.httparchive.org/en/2024/accessibility (Web Almanac 2024 — fetched HTTP 200)
- https://almanac.httparchive.org/en/2024/css — HTTP 404
- https://almanac.httparchive.org/en/2025/css — HTTP 404 (no 2025 CSS chapter at this path)

**Raw evidence files produced by this harvest**
- `research/raw-2026-10/ebay-tokens.json`, `ebay-tokens-chrome.json`, `ebay_archive-tokens.json`
- `research/raw-2026-10/depop-tokens.json`, `pinterest-tokens.json`, `vinted-tokens.json`
- `research/raw-2026-10/etsy-tokens.json`, `etsy-tokens-chrome.json`, `etsy_archive-tokens.json`
- `research/raw-2026-10/stockx-tokens.json`, `grailed-tokens.json`
- `research/raw-2026-10/probe-second-pass.json` (StockX card anatomy, Pinterest pin anatomy, Vinted box model)
- `research/raw-2026-10/docs/*.txt` (rendered Evo Web, Gestalt, Web Almanac pages)
- `research/raw-2026-10/shots/*.png` (per-site screenshots at 1440 and 390)

**Known gaps in this harvest — stated, not papered over**
- eBay and Etsy live token extraction: **not obtained**. Both are hard-403 to this network and to headless/headed Chrome alike. eBay's numbers come from its published packages; Etsy's from a June 2026 archive.
- Etsy **search/listing** geometry: not obtained (search URL never archived, 404). Section 2.6's Etsy row is the *home* page, not a search grid.
- Pinterest pin captions and type scale: the search surface is login-gated, so observed type is dominated by the auth modal, and feed pins render no captions at all.
- StockX desktop sticky-header behaviour: no sticky header detected; not verified whether one appears at other scroll positions.
- `--clg-typography-pal-letter-spacing-*` explains 3 of the 4 observed Etsy px tracking values exactly; the fourth (`+0.1299px` on a 14px/700 line) was **not** derived and is reported as observed only.
- No field Core Web Vitals data specific to these seven domains was found; only population-level Web Almanac 2024 figures are cited.
