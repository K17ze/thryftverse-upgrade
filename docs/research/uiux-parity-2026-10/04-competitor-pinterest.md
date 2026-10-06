# Pinterest — deep UI/UX + discovery-architecture teardown

Benchmark date: 2026-10-06. Scope: discovery/feed, Pin detail + visual search, search, personalization stack, shopping/collage surfaces, Gestalt internals, 2025–2026 AI work.

Evidence grades: **[LIVE]** fetched this session · **[DOC]** official documentation/source · **[DATA]** measurement dataset · **[INFER]** reasoned, unverified. Sources are numbered `[n]` and listed in §6.

---

## 1. Executive read

The sharpest thing: Pinterest does not *design* discovery, it **solves** it. The masonry grid is a bounded DAG search that minimises whitespace above multi-column modules (1000-iteration cap, 5-item batches) [15][18]; feed order is a slate-optimisation problem — DPP since 2021, sliding-spectrum decomposition now — and deleting that layer costs **>2% time-spent-per-impression inside one week**, while saves *rise* on day 1 and turn negative by week 2 [43]. Search relevance is a distilled LLM plus a 5-level human relevance guideline [44][42]. Gestalt applies the same discipline to pixels: three token layers, an exhaustive numeric spacing/radius/motion scale, three-layer elevation composites — never a lone drop shadow [20]–[30]. Our gap is not visual polish; it is that our feed has no objective, no solver, and no diversity constraint. **Diversity is specified as a constraint, not an engagement maximum.**

---

## 2. What they actually ship — observable, evidence-graded

### 2.1 The masonry/feed grid system

**Component contract.** Gestalt's `Masonry` is a deterministic, virtualizable grid, documented as *"also known as Grid, Image List"* [1].

- Defaults: `columnWidth: 236`, `align: 'center'`, `minCols: 3`, `layout: 'basic'`, `virtualize: false`, `virtualBufferFactor: 0.7` [1][15].
- Six layouts: `basic` (left-aligned fixed columns), `basicCentered`, `flexible` (columns grow to fill), `serverRenderedFlexible` (same but the initial measurement is *not* stored, so SSR HTML is trusted — Gestalt PR #2084), `uniformRow`, `uniformRowFlexible` [1][15].
- Column math [17]: basic → `max(floor((width + gutter) / (columnWidth + gutter)), minCols)`; flexible → `max(floor((width − colguess·gutter) / idealColumnWidth), minCols)` with `colguess = floor(width / idealColumnWidth)`. Constants: `DEFAULT_LAYOUT_DEFAULT_COLUMN_WIDTH = 236`, `DEFAULT_LAYOUT_DEFAULT_GUTTER = 14`, `FULL_WIDTH_LAYOUT_DEFAULT_IDEAL_COLUMN_WIDTH = 240`, `FULL_WIDTH_DEFAULT_GUTTER = 0`. The source comment for the flexible branch is *"This is kind of crazy!" - you* [17] — an authored voice, not generated prose.
- Grid-size taxonomy maps column count → `sm` ≤2, `md` 3–4, `_lg1` 5–6 (experimental, replacing `lg`), `lg` 5–8, `xl` 9+ [18].
- Multi-column modules: an item can span N columns via `_getColumnSpanConfig`, statically or per grid size; span is clamped to the column count; **only the second item may be flexible-width** (`_getResponsiveModuleConfigForSecondItem`), with min/max limits [15][18].
- **Placement is a solver, not a loop.** `multiColumnLayout` builds a DAG over candidate orderings, scores edges by adjacent-column height delta, and picks the lowest-score path; `DAG_ITERATIONS_HARD_LIMIT = 1000`, `MULTI_COL_ITEMS_MEASURE_BATCH_SIZE = 5`, plus an optional `whitespaceThreshold` early bailout and `_logTwoColWhitespace` instrumentation to log the whitespace actually shown above a two-column module [18]. Comment: *"FUTURE OPTIMIZATION — do we want a min threshold for an acceptably low score?"* [18].
- **Virtualization**: renders only items intersecting the viewport ± `virtualBufferFactor` × container height (0.7), overridable per side; requires `scrollContainer` [1][15]. Infinite scroll is `loadItems({ from: items.length })` driven by a `FetchItems` sentinel using container height, scroll height and scroll top [15].
- **Two caches.** `MeasurementStore` is a `WeakMap` keyed by item identity (heights); a parallel position store caches `{top,left,width,height}`. Both are reset when the container width changes, and both may be passed in from outside *specifically so a grid does not re-measure after navigating away and back* [1][15][19].
- Position is applied with `transform: translateX(...) translateY(...)` (Webkit prefix included), mirrored for `document.dir === 'rtl'`; unmeasured items are rendered hidden (`visibility: hidden`, absolute) in a measurement pass of `minCols` items (or one more than the multi-column batch size when a spanning module is pending); resize is debounced at `RESIZE_DEBOUNCE = 300`; the container height ratchets via `maxHeight` to avoid scrollbar thrash [15].
- Semantics: grid wrapper `role="list"`, each item `role="listitem"` [15].
- `renderItem` receives `isMeasuring`, so tiles can render a cheap variant during the measuring pass [1].

**Tokens that make it look authored** [20]–[30]: spacing 0/1/2/4/6/8/12/16/20/24/28/32/36/40/44/48/52/56/60/64 px with a full negative mirror [26]; radii 0/4/8/12/16/20/24/28/32 + `pill` 999 + `circle` 50% [27]; motion durations 0/50/100/150/200/300/400/500/600/700/900 ms and six named easings including `lateral (0.8,0,0.2,1)`, `bounce (0,0.35,0,1.25)`, `exit (0.3,0,0.8,0.15)` [20]; twelve semantic motion roles binding duration+easing (`position.enter` 300/bounce, `position.exit` 300/exit, `position.fadeout` 200/lateral, `scale.on` 150/linear, `swipe` 400/lateral, `colorchange` 300/linear, `opacity.instant` 0) [25]; elevation as **three-layer composites** — `surface` (0 1px 2px .1 + 0 0 1px .08), `floating` (0 4px 16px .1 + 0 1px 4px .08), `raised.default/top/bottom` each a 0.5px-spread hairline plus a soft and a tight shadow, with top/bottom variants that flip sign for sticky hedges [28].

### 2.2 Pin detail (closeup) and visual search

- **Collage is the closeup's save primitive.** Help docs: *"In addition to saving Pins to boards, you can save just the objects you love as cutouts and put them together to create an interactive collage"*; collages made with product Pins are shoppable; cutouts can come from camera-roll images combined with Pin cutouts [53]. Shuffles is named in the Q2 2026 earnings release's MAU definition as excluded from MAU unless its users otherwise qualify [47].
- **2025 visual search rebuilt around objects, not images.** Pinterest generates descriptive terms on an image Pin to explain why it appeals; an **animated glow highlights selectable parts of the image** so a specific object can be shopped or searched; a **refinement bar** narrows results (e.g. style "y2k", an "occasion" filter); and users can **long-press any Pin in the home feed to trigger "Search image"**. Pinterest states the stack runs on **Visual Language Models and multimodal embedding models** enabling image+word queries. Initially women's fashion in the US/Canada/UK, expanding later [50][51]. Dana Cho, VP of Design: *"We're not simply delivering search results—we're curating a personalized journey of discovery that empowers individuals to find their unique style, and shop it too"* [50][51].
- **"Related" is the engagement engine, not a footer.** Related Pins powered **over 40% of user engagement** and the paper is explicitly a three-year longitudinal study of complexity growth, feedback loops and legacy-heuristic removal [37].
- Live DOM/CSS of a Pin page could **not** be obtained: `https://www.pinterest.com/` returned a 200 with an effectively empty document body (bot-wall/JS-only), and help-centre slugs for visual search/Lens 404'd [59][60]. The closeup's internal DOM, ad slots and module order are therefore **[INFER]**/gap, not observed.

### 2.3 Search — guided search, related, shopping results

- **Guided search is a first-class component, with a measured placement rule.** Gestalt `SearchGuide` — classified as *"Search filters, Pivots, Vanilla guides"* — *"appends and refines a search query. They appear under SearchField after user submits a search input."* Documented best practice: place guides at the start of the screen and scroll horizontally to reveal more, with an explicit warning — **"off-screen guides have significantly lower engagement"** — and a prohibition: **"Don't truncate search queries to fit within a viewport."** Do not use SearchGuide to start a new search, or for related content (use Tag/Tabs) [2].
- `SearchField` is a free-form field with `size md|lg`, optional visible label, an independently labelled clear button, `onClear`, and `errorMessage` [3].
- **Relevance is supervised, not just engagement-derived.** Pinterest uses a **5-level relevance guideline** from "irrelevant" to "highly relevant", builds a cross-encoder LLM teacher on human-annotated data, and **distils into a real-time servable student** using only pre-computed features: query interest + shopping interest + SearchSAGE query embeddings; PinSAGE embeddings, visual embeddings, SearchSAGE Pin embeddings; and query↔Pin interaction features (BM25, text-match, historical engagement). Pin text representations include BLIP-generated synthetic captions, historically high-engagement query tokens, user-curated board titles, and link titles/descriptions [44][42].
- Published outcomes: **+2.18% nDCG@20** in human relevance evaluation and **>1.5% global search-fulfilment improvement** (US +1.7%, France +2.4%, Mexico +2.5%, Japan +2.4%) from English-annotated training via multilingual distillation; teacher 5-scale accuracy Llama-3-8B 49.0% vs multilingual BERT-base 40.9% vs a SearchSAGE-embedding-only baseline 36.6%; feature ablation 56.6% (full text feature set) vs 48.9% (titles + descriptions only) [45] — **grade [DOC-2°]**: these figures come from ZenML's LLMOps Database summary of the Pinterest post; the Pinterest post's own experiment sections were not fully fetched, so treat them as second-hand-verified.
- Filters, shopping results module composition and result-count behaviour on the live web surface: **gap** (no live DOM).

### 2.4 Shopping, boards, collages

- **Auto-collages (announced 2025-06-11, Pinterest Ad Labs).** Advertisers' product catalogues become *thousands of shoppable collages within minutes*; early testing reportedly showed users **saving auto-collages at 2× the rate of regular product Pins**. Four generation modes: outfit ideas, user-engagement emulation, similar-products grid, and "user saves" personalisation; built on *"tens of millions of user-created collages"*; Macy's was an early tester. The same announcement upgraded Pinterest Trends with saving/board-curation/shopping signals and claims trends last *"nearly twice as long"* as elsewhere [52] — **[DOC-2°]** (trade press reporting a Pinterest announcement; the underlying figures are Pinterest's, not independently measured).
- Collages are a **Gen Z primary content type** per the same reporting [52]; Pinterest's own help docs frame collages as the object-level save/remix primitive [53]. **Shuffles** is named in the Q2 2026 earnings release as excluded from MAU unless its users otherwise qualify [47]; that Shuffles is Pinterest's separate collage-making app is **[INFER]** (not verified this session).
- Q2 2026 scale (quarter ended 2026-06-30, reported 2026-08-04): revenue **$1,179.7M (+18% YoY, +17% cc)**; **640M global MAU (+11%)**, the **11th consecutive quarter of double-digit user growth** (CEO Bill Ready); net loss $46.7M; Adjusted EBITDA $311.3M (26% margin); revenue US&Canada $880M / Europe $213M / RoW $87M; MAU US&Canada 106M / Europe 157M / RoW 377M; **ARPU global $1.86, US&Canada $8.30, Europe $1.35, RoW $0.23**; Q3 2026 guidance $1,190–1,210M. MAU is defined as an authenticated user who visits the site, opens the app, or interacts via an extension (e.g. the Save button) at least once in a 30-day period [47].
- Creator monetization 2025–2026 **programme-by-programme status: gap** — not verified this session (see §6 note).

### 2.5 Gestalt internals — as far as the public surface allows

- **Three token layers on disk**: `tokens/classic`, `tokens/vr-theme`, `tokens/vr-theme-web-mapping`; under `vr-theme/` the layers are `base/` (primitive), `sema/` (semantic), `comp/` (component), with colour split further into `{light,dark}/{default,hover,pressed}.json` plus `sema/text/{font,typography}.json`, `sema/elevation/{light,dark}.json`, and `comp-web-color-{light,dark}.json` [32][36].
- Token naming follows **Style Dictionary Category/Type/Item**; the changelog states component tokens moved from `component-category-property-variant` to `category-type-item-subitem-state`, e.g. `button-background-color-primary-active` → `color-background-button-primary-active`, shipped as a **MAJOR** version [31]. Renames are MAJOR bumps; the semantic layer was reconciled to Figma values in 134.0.0 (`color-text-icon-*` → `color-icon-*` in 136.0.0) [31].
- Documented consumption: the *CSS token name* is the kebab-case path (`color-background-brand`, light `#e60023`, originating from primitive `color-red-pushpin-450`); JS constants are SCREAMING_SNAKE (`TOKEN_COLOR_BORDER_FOCUS` imported from `gestalt-design-tokens`) [10][12]. Semantic tokens are described as **alias tokens that "point to Gestalt's base color tokens"** [10].
- **Primitive ramps are human-named**, not `gray-500`: `red.pushpin`, `pink.flaminglow`, `blue.skycicle`, `teal.spabattical`, `green.matchacado`, `purple.mysticool`, `orange.firetini`, `yellow.caramellow`, `white.mochimalist.0`, `gray.roboflow.50–800`, `black.cosmicore.900`, each a 10-step 0–900 ramp [24]. The docs formalise baseline vs extended vs reserved palettes, with a live baseline of Pushpin 450 `#E60023`, Cosmicore 900 `#111111`, Skycicle 500 `#0074E8`, Roboflow 500 `#767676`, Roboflow 200 `#E9E9E9`, Mochimalist 0 `#FFFFFF` [11]. A **second, warmer primitive palette is in flight** (`vr-theme` grayscale 0 `#FFFFFF`, 25 `#FFFEF7`, 50 `#F5F4ED`, 100 `#E8E7E1` … 500 `#000000`; red 100–500) — two palettes live in one repo, i.e. a migration state, not a storybook [23].
- **Type roles bundle six properties each** (family, weight, size, line-height, decoration, letter-spacing; body roles add `paragraphSpacing` = font size): `heading.XXS/XS/SM/MD/LG` = 14/16/20/28/36 px at weights 500/500/500/700/700 with a −0.05 tracking token on MD/LG; `UI.XS–LG` = 12/14/16/20 all weight 500; `body.XS–LG` = 12/14/16/20 weight 400 with `emphasis` 700 and `link` underlined variants; `compact.XS` = 12/400 [29][30]. Line-height ships **per script family**: `default`, `ck`, `ja`, `th`, `vi`, `tall` [32].
- **Layout primitives**: `Box` is the foundation (`as` accepts 14 semantic elements; `display: 'visuallyHidden'`; `borderStyle` `sm` 1px / `lg` 2px / `shadow` / `raisedTopShadow` / `raisedBottomShadow`; 12-column layout via `column` 0–12; 28 semantic `color` values including `wash`, `elevationAccent/Floating/Raised`, `shopping`, `education`; responsive variants at `sm/md/lg/xl/xxl/xxxl`; `dangerouslySetInlineStyle` as the only escape hatch) [5]. `Flex` adds `gap: number | {row, column}` and auto-wraps children in `Flex.Item` [6]. `SearchGuide`, `SearchField`, `Image`, `Badge`, `BannerSlim/Callout/Overlay/Upsell`, `ActivationCard`, `AvatarGroup` etc. are the public surface [7].
- **Image is the "workhorse"** and its contract is strict: `alt`, `naturalWidth`, `naturalHeight` are **required**; `color` is the loading placeholder; `srcSet`/`sizes` supported (mutually exclusive with `fit`); `loading` defaults to `auto`; `fetchPriority`, `decoding`, `elementTiming` (LCP attribution), and `role="presentation"` for decorative media [4].
- **Motion is documented as principles, not decoration**: Helpful ("used sparingly… every animation should serve a purpose"), Focused ("perhaps even unnoticed because they feel natural and expected"), Accessible ("respecting a user's device motion settings and disabling any animations when 'use reduced motion' is turned on"), Soft, Bouncy, Physical [9].
- **Accessibility standard is stated**: *"Pinterest's goal as a company is to meet WCAG 2.2 AA standards, and Gestalt's goal is no different."* Shipped hooks: `useFocusVisible`, `useReducedMotion`. Guidance: never colour-only signalling; design every state (focus/hover/focus+hover/active/selected/disabled); keep disabled elements disabled and attach tooltips to an adjacent active element; label every field; logical heading hierarchy; descriptive link text; account for 200% zoom; large touch targets; whitespace. Disabled buttons leave the tab order, which the docs treat as the reason not to hang content off them [12].
- **Release reality check** [33][34][31]: `gestalt@latest` = **177.0.12** (Apache-2.0, 1,368 files, ~11.1 MB unpacked, peers `react ^19`); the newest GitHub release is **v177.0.13 (2026-01-07)**, and 177.0.9 → 177.0.13 are all *docs-only* patches (Oct 28 2025 – Jan 7 2026). The published `gestalt-design-tokens@177.0.12` tarball's `CHANGELOG.md` is headed *"This file is updated manually"* and its latest entry is **145.2.0** — the changelog lags the package version [31][32]. The relaunched docs site brands itself **"Gestalt 2.0"** with "legacy" v1 docs retained [14]; its asset folder is named `..._production_launch_03232026`, suggesting a 2026-03-23 launch **[INFER]** [14]. Foundation pages on the new site (`/foundations/motion/principles`, `/foundations/elevation`, `/foundations/design_tokens`) redirect to an **Okta sign-in**; the `/v1/...` mirrors are public [9][10][11]. **Reading:** the public React library is in maintenance while the docs/2.0 work continues internally — the design system's authority lives behind the company wall, and the open artifacts are the tokens package and the source.

### 2.6 Personalization stack as published (and how old it is)

| System | Published fact | Year | Grade |
|---|---|---|---|
| Related Pins | powers **>40% of user engagement**; 3-year longitudinal study of complexity, feedback loops, legacy heuristics [37] | 2017 | [DOC] |
| Pixie | random-walk recommender on a **3B-node / 17B-edge** graph; up to **+50% engagement** vs the prior Hadoop system; graph pruning **+58%**; one server **1,200 rec requests/s at 60 ms**; Pixie-backed systems **>80% of engagement** [38] | 2017 | [DOC] |
| PinSage | GraphSAGE-style GCN + random walks; trained on **7.5B examples** over **3B nodes / 18B edges**; MapReduce inference [39] | 2018 | [DOC] |
| PinnerSage | per-user **multi-modal** embeddings: Ward hierarchical clustering of a user's actions, summarised by **medoid pins** for interpretability; beats single-embedding baselines offline and in A/B tests [40] | 2020 | [DOC] |
| End-to-end diversity | diversification from retrieval → ranking across **Search, Related Products, New-User Homefeed**; skin-tone representation in beauty/fashion; retrieval moved from a **Strong-OR** operator to **bucketised retrieval**; ranking moved from greedy re-rankers to **multi-objective optimisation using determinantal point processes** [41] | 2023 | [DOC] |
| Home-feed slate optimisation | cascaded retrieval → pre-ranking → ranking → re-ranking; **DPP V1 shipped 2021** with kernel `L = f₀(Λ) g_ψ(S) f₀(Λᵀ)` whose item similarity comes from *"learned embedding such as GraphSAGE and categorical taxonomy"*; **V2 = Sliding Spectrum Decomposition**, which decomposes a sliding window of the similarity matrix and penalises over-exposed spectra: `Uᵢ(t) = f(rᵢ) − β Σₖ wₖ(t)·(uₖ⁽ᵗ⁾[i])²`, with `wₖ(t) ∝ Eₖ(t)/(ε+λₖ⁽ᵗ⁾)`, chosen partly for lower complexity than Cholesky-based DPP; diversity signals widened beyond product-type labels to visual and text embeddings, **co-engagement patterns and neighbourhood similarity** [43] | 2026-04 | [LIVE] |
| Search relevance | 5-level guideline + LLM teacher → servable student; SearchSAGE/PinSAGE/visual embeddings [44][42][45] | 2024–2025 | [DOC]/[DOC-2°] |

**The load-bearing numbers.** Removing the feed-level diversity component raised immediate actions (saves) on day 1 and *"quickly turn[ed] negative by the second week"*, with reduced session time; removing DPP specifically *"reduced user's time spent impression by over 2% after the first week"* [43]. Pinterest's own framing: *"visually repetitive content is less engaging and is likely to reduce the user's session length"* and, when users engage with less diverse content, *"engagement signals will also be affected, reinforcing the system to generate less diverse content"* [43].

**What is *not* published**: current graph sizes (2017–2018 figures are the last public ones), the 2026 embedding dimensionality, model sizes in serving, and any quality-vs-engagement trade-off curve beyond the diversification paper. Do not quote 3B nodes as today's number.

### 2.7 Gaps in the public surface (recorded deliberately)

- No **Pinterest-published accessibility conformance statement** was reachable (`policy.pinterest.com/en/accessibility` 404; help-centre accessibility slug 404). The only standard statement found is Gestalt's *company goal* of WCAG 2.2 AA [12].
- A third-party automated scan reports pinterest.com at **100/100, "0 issues"** against WCAG 2.1 AA [56] — I regard this as a **false negative** (homepage-only, likely bot-walled) and cite it only as a caution: automated scans are not evidence of accessibility.
- **Core Web Vitals / page-weight numbers for pinterest.com: not obtained.** `httparchive.org/reports/core-web-vitals` 404s and the per-site CrUX view is not fetchable as text [61]. Any LCP/INP/CLS figure for Pinterest in this report would be invented, so there is none.
- Pinterest's own **web-performance regression-detection series** (part 1 of 3) is linked from SpeedCurve's newsletter but returned **HTTP 403** to this session [57][58] — the existence of a multi-part regression-detection practice at Pinterest is confirmed; its numbers are not.
- Creator monetization programme status for 2025–2026 was not verified.

---

## 3. Benchmark spec — the numbers and rules we must hit

| # | Dimension | Exact target | Evidence | Grade |
|---|---|---|---|---|
| 1 | Grid item target width | **236px** preferred column width; **240px** ideal when fluid, with gutter 0 | Gestalt `Masonry` defaults; `getColumnCount.ts` [1][17] | [LIVE] |
| 2 | Grid gutter | **14px** default for fixed layouts; 0 for fluid | `getColumnCount.ts`; `multiColumnLayout.ts` defaults [17][18] | [LIVE] |
| 3 | Minimum columns | **3**, regardless of width | `Masonry.defaultProps.minCols` [1][15] | [LIVE] |
| 4 | Column → breakpoint taxonomy | ≤2 `sm` · 3–4 `md` · 5–6 `_lg1` · 5–8 `lg` · 9+ `xl` | `columnCountToGridSize` [18] | [LIVE] |
| 5 | Multi-column modules | one item may span N columns via a per-grid-size map; **span clamped to column count**; flexible-width allowed **only at index 1** with min/max bounds | `multiColumnLayout.ts` [18] | [LIVE] |
| 6 | Module placement algorithm | bounded DAG search scoring adjacent-column height deltas; **≤1000 iterations**; batch **5** unmeasured items; optional whitespace-threshold early bailout | `multiColumnLayout.ts` [18] | [LIVE] |
| 7 | Virtualization | mount only items inside viewport ± **0.7 ×** container height, overridable per side; requires an explicit scroll container | `Masonry.tsx` [1][15] | [LIVE] |
| 8 | Measurement caching | **WeakMap keyed by item identity**, split into height store + position store; both reset on container-width change; stores are injectable so back-navigation never re-measures | `MeasurementStore.ts`; `Masonry.tsx` [19][15] | [LIVE] |
| 9 | Resize discipline | resize debounce **300ms**; measurement commits deferred to rAF; container height ratchets to avoid scrollbar thrash | `Masonry.tsx` [15] | [LIVE] |
| 10 | Grid semantics | wrapper `role="list"`, items `role="listitem"`; cheap render path signalled by `isMeasuring` | `Masonry.tsx` [15] | [LIVE] |
| 11 | Spacing scale | named numeric scale 0→1600: 0,1,2,4,6,8,12,16,20,24,28,32,36,40,44,48,52,56,60,64 px **plus a full negative mirror** | `sema/space.json` [26] | [LIVE] |
| 12 | Radius scale | 0/4/8/12/16/20/24/28/32 px + `pill` 999 + `circle` 50% | `sema/rounding.json` [27] | [LIVE] |
| 13 | Motion durations | 0/50/100/150/200/300/400/500/600/700/900 ms | `base/motion.json` [20] | [LIVE] |
| 14 | Easing set | 6 named curves; at minimum `lateral (0.8,0,0.2,1)`, `bounce (0,0.35,0,1.25)`, `exit (0.3,0,0.8,0.15)`, `linear` | `base/motion.json` [20] | [LIVE] |
| 15 | Semantic motion roles | **12 named roles binding duration + easing** (e.g. `enter` 300/bounce, `exit` 300/exit, `fadeout` 200/lateral, `scale.on` 150/linear, `swipe` 400/lateral, `opacity.instant` 0) | `sema/motion.json` [25] | [LIVE] |
| 16 | Elevation | 3 semantic levels (`surface`, `floating`, `raised`); `raised` has default/top/bottom; each is a **3-layer composite** including a 0.5px-spread hairline; separate dark values | `sema/elevation/light.json` [28] | [LIVE] |
| 17 | Type roles | `heading` 14/16/20/28/36 (w500→700, a −0.05 tracking token on the two largest) · `UI` 12/14/16/20 (all w500) · `body` 12/14/16/20 (w400 / emphasis 700) · `compact` 12; **each role bundles family+weight+size+line-height+decoration+tracking** | `sema/text/typography.json`, `sema/text/font.json` [29][30] | [LIVE] |
| 18 | Type variants | every body role has `default` / `link` (underlined) / `emphasis`; `paragraphSpacing` = font size | `typography.json` [29] | [LIVE] |
| 19 | Script line-heights | per-family line-height token files: `default`, `ck`, `ja`, `th`, `vi`, `tall` | token package tree [32] | [LIVE] |
| 20 | Primitive naming | colour ramps carry **human names** (`pushpin`, `mochimalist`, `roboflow`, `cosmicore`, `caramellow`, `skycicle`), 10 steps 0–900 | `classic/base-color.json` [24] | [LIVE] |
| 21 | Brand primitive | `#E60023` as `red.pushpin.450`, documented as the baseline brand colour | `classic/base-color.json`; colour palette doc [24][11] | [LIVE] |
| 22 | Token layers | `base` → `sema` → `comp`, **Category/Type/Item** names; renames ship as MAJOR; CSS name = kebab path, JS = `TOKEN_*` constant | repo tree; tokens CHANGELOG; design-tokens doc; accessibility doc [32][31][10][12] | [LIVE] |
| 23 | Media contract | image components require `alt` + `naturalWidth` + `naturalHeight`; explicit loading placeholder colour; `srcSet`/`sizes`; `elementTiming` for LCP attribution; `role="presentation"` for decorative | Gestalt `Image` docs [4] | [LIVE] |
| 24 | Refinement placement | scrollable refinement rail **directly under the search field, first position**; assume **off-screen guides have significantly lower engagement**; never truncate the query to fit | Gestalt `SearchGuide` docs [2] | [LIVE] |
| 25 | Accessibility standard | **WCAG 2.2 AA** as the stated company goal; focus-visible and reduced-motion as first-class hooks; never colour-only; design every state; disabled controls stay disabled | Gestalt accessibility docs [12] | [LIVE] |
| 26 | Continuation from detail surfaces | a similarity module on every detail surface is non-optional: Related Pins drove **>40% of engagement** | arXiv:1702.07969 [37] | [DOC] |
| 27 | Slate diversity guard | a diversity term must exist in the feed API; its removal must be detectable as **>2% loss in time-spent-per-impression within one week**, with day-1 saves rising (the trap) | Pinterest Eng., Apr 2026 [43] | [LIVE] |
| 28 | Relevance quality target | **5-level human relevance guideline**; report **nDCG@20** on a held-out human-judged set and a fulfilment-rate metric; Pinterest's shipped deltas: +2.18% nDCG@20, >1.5% fulfilment | Pinterest Eng. Apr 2025; arXiv:2410.17152; ZenML summary [44][42][45] | [DOC]/[DOC-2°] |
| 29 | Cold-start/personalization | represent a user with **multiple clusters + representative items**, not one vector | PinnerSage (KDD 2020) [40] | [DOC] |
| 30 | Scale facts to cite (not to copy) | 640M MAU, +11% YoY, 11 consecutive double-digit quarters; ARPU US&Canada $8.30 vs RoW $0.23 | Q2 2026 Exhibit 99.1 [47] | [LIVE] |
| 31 | Web-performance practice | a **regression-detection** practice with performance budgets exists publicly at Pinterest; per-site CWV numbers are **not** established here | SpeedCurve newsletter linking Pinterest Eng. part 1/3 (403) [57][58] | [DOC]/gap |

---

## 4. The architecture and systems behind it

**1. The grid is a constraint solver with a hard budget.** Everything about Gestalt's masonry is engineered around the cost of *measurement*: a measuring pass of `minCols` hidden items, two WeakMap caches, a 300ms resize debounce, rAF-deferred commits, a ratcheting container height, and a DAG search capped at 1000 iterations with a 5-item batch and an optional "good enough" whitespace bailout [15][18]. The lesson for us: the expensive part of a masonry feed is never layout maths — it's re-measurement and reflow. Cache by **content identity**, not by index.

**2. Discovery is a multi-stage system, and the last stage is compositional.** Retrieval → pre-ranking → ranking → **multi-objective optimisation**, where the final layer answers *"what is the best composition of a feed"* rather than *"how relevant is this Pin"* [43]. Pinterest ran DPP (2021) with GraphSAGE embeddings in the kernel, then moved to Sliding Spectrum Decomposition for lower complexity and positional adaptivity, and widened diversity signals to visual/text embeddings, co-engagement patterns, and neighbourhood similarity [43]. Note the continuity: **PinSage-era embeddings (2018) are still the substrate of the 2026 slate optimiser** — the models got recycled, the objective got smarter.

**3. Diversity is a constraint with a known failure signature.** Day-1 saves rise; by week 2 they invert, session time drops, and the *signals themselves* degrade, which reinforces the loop [43]. Anything we build that maximises immediate engagement on a visual feed will look successful for 7 days and then decay — so the guard must be a **2-week holdout**, not a 1-day A/B.

**4. Relevance is taught, not inferred.** Pinterest's teacher/student split separates *judgement* (an 8B cross-encoder fine-tuned on human 5-level labels, used in batch on billions of logged pairs) from *serving* (a feed-forward student consuming pre-computed SearchSAGE/PinSAGE/visual embeddings plus BM25, text-match and historical-engagement features) [44][42][45]. Two details matter for us: (a) making visual content legible to the language model needed **generated captions** (BLIP) — i.e. image understanding was bootstrapped into text rather than solved natively; (b) Pinterest's own future work names **VLMs as the fix for that indirection**, which is exactly the stack the 2025 visual-search launch uses [44][50]. That is the roadmap: captions → native multimodal embeddings → object-level selection.

**5. The save primitive is object-level.** Collages turn a Pin into a set of **cutouts** that can be recombined and remain shoppable, and Pinterest industrialised it in 2025 by generating shoppable collages from advertiser catalogues on top of "tens of millions" of user-made collages [52][53]. Pin-level saving is the 2010s primitive; object-level saving with commercial attribution is the current one.

**6. The design system is a compiler, not a style guide.** `base` (codenamed primitive ramps) → `sema` (semantic aliases) → `comp` (component tokens), with Style Dictionary Category/Type/Item naming, MAJOR-on-rename semantics, three output targets (CSS vars, JS constants, iOS Swift/Android XML), and per-script typography variants [10][31][32]. Component APIs then consume tokens rather than values: `Box` alone exposes 28 semantic colours, 6 responsive breakpoints, a 12-column layout, semantic element selection, `visuallyHidden`, and directional raised borders [5]. Escape hatches are named honestly (`dangerouslySetInlineStyle`) [5].

**7. Motion and elevation are specified as roles with companions.** Twelve semantic motion roles bind a duration to a curve so no engineer picks 250ms/ease-in-out [25]; elevation is always a **three-layer composite** — a 0.5px hairline plus a soft and a tight shadow — with `raisedTop`/`raisedBottom` for sticky edges, and a separate dark file [28]. This is precisely the mechanism that prevents "shadow on everything": there are only three semantic levels and one of them is a hairline.

**8. Accessibility and inclusivity are engineered into the ranking, not just the CSS.** Representation diversification shipped end-to-end (retrieval + ranking) across Search, Related Products and New-User Homefeed, with bucketised retrieval and DPP-based ranking [41]; Gestalt states a WCAG 2.2 AA goal and ships `useFocusVisible`/`useReducedMotion` as primitives [12]. Inclusivity is treated as a **systems property**.

**9. Operational surface: docs, tokens and library version independently.** `gestalt@177.0.12` (npm, Dec 2025) ↔ `v177.0.13` tag (Jan 2026, docs-only) ↔ "Gestalt 2.0" docs with Okta-gated foundations [33][34][14]. The public evidence trail thins exactly where the internal system is most active — a reminder that competitors' public design systems are a lagging indicator.

---

## 5. What Thryftverse must build or change to match

Ordered by leverage. Each item names the capability, the concrete target state, and the acceptance test. Statements marked `[repo]` were **read from this workspace this session**, not assumed — the files inspected are listed in §6.

### Tier 1 — feed engineering (the largest observable gap)

**1. `MasonryLayoutSolver` — replace order-preserving band segmentation with bounded DAG placement.**
Today `web/src/components/feed/masonry/MasonryBand.tsx` splits a band into `cols` and `feature` segments and relies on `gridAutoFlow: 'dense'` when `columns >= 4`, with companions chosen positionally (`units.slice(i+1, i+1+need)` or spliced from the buffer) [repo]. Target: a solver that, for a full-width module (`unit.span > 1`), searches candidate orderings of the following batch and minimises the whitespace above the module, with `DAG_ITERATIONS_HARD_LIMIT = 1000`, batch `5`, an optional `whitespaceThreshold` bailout, and instrumentation logging the whitespace actually shown (`_logTwoColWhitespace` equivalent). DOM/keyboard order must remain the served order (dense flow only relocates paint).
*Acceptance:* on a fixture feed with a 4-of-6-column module, measured whitespace above the module ≤ 1 row height; solver never exceeds 1000 iterations (assert in a unit test); no visual-order/keyboard-order divergence.

**2. `FeedMeasurementStore` + `FeedPositionStore` — module-level WeakMap caches keyed by listing/unit identity, injectable and reset on width change.**
Today heights live in a per-`Band` `useRef(new Map())` and are lost on unmount, so returning from a PDP re-measures the grid [repo]. Target: a shared store (`WeakMap<unit, height>` + `WeakMap<unit, Position>`) created per feed surface, passed into every band, cleared only when the resolved column count changes, and reused across back-navigation.
*Acceptance:* back → forward from `/item/[id]` to `/explore` performs **zero** additional height measurements (instrument `clientHeight` reads); column-count change clears both stores; no stale-position rendering after a resize.

**3. `useMasonryLayout()` — one hook owning the whole grid contract.**
Today `columnsForWidth` hardcodes `768/1024/1280/1536 → 2/3/4/5/6` with an SSR snapshot of `4` [repo], while gutter comes from `--density-row-gap` and `content-visibility` is applied per cell. Target: a single hook returning `{ columns, columnWidth, gutter, isFlexible, virtualBuffer, spanFor(unit) }` with Gestalt-parity defaults in one place — **236px target column, 240px ideal fluid, 14px gutter, minCols 3** [1][17] — and the grid-size taxonomy (`sm ≤2 · md 3–4 · lg 5–6 · xl 9+`) available for per-size span maps.
*Acceptance:* every feed surface resolves geometry through this hook (grep: no inline `gridTemplateColumns` outside it); a Storybook-style matrix at 390/768/1024/1280/1536/1920 shows the same rendered column count as `columnsForWidth`.

**4. `VirtualizedMasonryFeed` — viewport-bounded mounting behind a flag, on top of the existing `content-visibility` work.**
`content-visibility: auto` + `contain-intrinsic-size` [repo] is a legitimate cheap win, but it still builds the whole feed's DOM. Target: mount only items intersecting the viewport ± **0.7 × container height** (per-side overrides allowed), keep the existing 4-unit priority budget as the LCP rail, and keep `content-visibility` for the long tail.
*Acceptance:* a 300-unit fixture feed mounts ≤ 60 items at 1440×900; scroll to unit 250 and back shows no layout shift (CLS contribution 0 in the harness); keyboard tab order still walks document order.

**5. `FeedItemSemantics` — `role="list"`/`role="listitem"` plus an `isMeasuring` render path.**
Gestalt passes `isMeasuring` to `renderItem` so the measuring pass is cheap and semantically inert [1][15]. Today `MasonryCell` measures real tiles inside a `ResizeObserver` [repo]. Target: measuring cells render `visualOnly` (already supported by `ProductTile`) with `aria-hidden` and no interaction surface.
*Acceptance:* measurement pass produces no focusable elements; list/listitem roles verified by an axe run with zero violations.

### Tier 2 — token and design-system parity

**6. `tokens/{base,sema,comp}` three-layer pipeline compiled by Style Dictionary, with Category/Type/Item names.**
Today tokens are hand-authored CSS vars plus `frontend/src/theme/designTokens.ts`; there is no compiler and no rename protocol [repo, DESIGN-SYSTEM.md]. Target: `base` = codenamed primitives only; `sema` = semantic aliases; `comp` = component tokens renamed to `category-type-item-state` (e.g. `color-background-button-primary-active`); renames ship as MAJOR; outputs are CSS custom properties (kebab path) and `TOKEN_*` JS constants.
*Acceptance:* a CI check fails on any hex/px literal in `web/src/components/**` (the `stylelint-plugin-gestalt` equivalent); `--color-background-brand` resolves through `base` → `sema` (documented trace in the token file); one deliberate rename exercises the MAJOR path.

**7. Human-named primitive ramps.**
Pinterest's ramps are `pushpin`, `mochimalist`, `roboflow`, `cosmicore` [24] — naming is an anti-genericness mechanism *and* a refactor guard, because a rename is visible in every diff. Target: Thryftverse's `base` layer uses its own vocabulary (not `gray-500`), 10-step 0–900 per hue, with `#E60023`-equivalent brand value pinned to exactly one primitive.
*Acceptance:* no numeric-only ramp names in `tokens/base/**`; brand colour appears in exactly one primitive token.

**8. Semantic motion-role tokens + `useReducedMotion`.**
DESIGN-SYSTEM.md specifies press physics (90–120ms in to scale 0.975, 140–180ms out, sheet settle 180–260ms) but no easing curves and no named roles [DESIGN-SYSTEM.md §Interaction physics]. Target: named roles with duration+easing — `press.in` 150/linear-scale, `sheet.enter` 300/bounce, `sheet.exit` 300/exit, `fade.in` 300/lateral, `fade.out` 200/lateral, `swipe` 400/lateral, `color.change` 300/linear, `opacity.instant` 0 — plus `useReducedMotion()` returning instant state.
*Acceptance:* no bare `transition: … 250ms ease-in-out` anywhere (lint rule); every animated surface has a reduced-motion path (test with `prefers-reduced-motion: reduce`).

**9. Three-layer elevation composites, including sticky-edge variants.**
Today: `shadow-subtle`, `shadow-floating`, `shadow-modal`, "deliberate only" [DESIGN-SYSTEM.md]. Target: port the composite structure — a 0.5px-spread hairline + soft + tight layer — for `elevation.surface`, `elevation.floating`, and `elevation.raised.{default,top,bottom}`, with dark equivalents, so the sticky header and bottom tab bar get the directional variant instead of a generic blur.
*Acceptance:* no single-blur shadow values remain in tokens; `bg-header` and `MobileTabBar` use `elevation.raised.top/bottom`; contrast of the hairline against both canvases ≥ 3:1 at the edge.

**10. Type-role compression with `default|link|emphasis` variants and per-script line-heights.**
Today Thryftverse ships ~19 type roles each carrying size/line-height/tracking/weight [DESIGN-SYSTEM.md]. Target: four families (`heading`, `UI`, `body`, `compact`), each role bundling all six properties, body roles gaining `link` (underlined) and `emphasis` (700) variants with `paragraphSpacing = fontSize`, and a **line-height variant file per script family** for the 13 supported locales (Gestalt's `ck/ja/th/vi/tall` precedent [32]) — Devanagari, Bengali, Arabic and CJK need taller default leading.
*Acceptance:* the number of distinct type roles drops by ≥ 30%; toggling locale to `hi`/`bn`/`ar` changes only line-height tokens; `text-*` classes resolve from tokens.

### Tier 3 — discovery product surface

**11. `GuidedSearchRail` — query-appending refinement chips under the field (a gap, not a duplicate).**
Verified current state: `search/client/SearchAutocompleteDropdown.tsx` + `layout/SearchSuggestions.tsx` cover the *typing* state, `search/ActiveFilterChips.tsx` covers applied filters, and `search/RefinementRail.tsx` (428 lines) is a **desktop facet column** (collapsible Category/Brand/Size/Colour/Condition/Show/Price groups with real counts, `MAX_VISIBLE = 6`). What does not exist is Pinterest's post-submit **query-appending guide row** [repo; 2]. Target: a `GuidedSearchRail` that renders server-ranked guides which *refine the submitted query* (never start an unrelated search), sits immediately under the field at first position, scrolls horizontally rather than wrapping, and never truncates the guide text to fit the viewport [2].
*Acceptance:* guide click always preserves the original query as a prefix; no chip text truncated (assert `scrollWidth === clientWidth` per chip); emit `guides_offscreen_impressions` so the documented off-screen penalty is measured on our own data rather than assumed.

**12. Extend the existing `/search/visual` into an object-level, entry-pointed session.**
Verified current state: `/search/visual` already ships an idle dropzone, a query column (preview, frame/replace/remove, detected attribute chips), a single-region picker with a keyboard path, camera capture, a removable-detected-attribute refinement bar, save-to-board on tiles, live `POST /visual-search` with the serve's own `facetCounts`, and honest fixture-vs-live copy (`honestMatchNote` / `liveMatchNote`) [repo]. The four real gaps against Pinterest are: (a) **no entry point from content** — Pinterest exposes "Search image" by long-pressing any Pin in the feed [50][51], while ours is only reachable by navigating to `/search/visual`; (b) **single region, no multi-object selection** — Pinterest's animated highlight exposes multiple selectable parts of one image [51]; (c) **no session persistence** — go to a result and come back and the photo/region/refinements are gone [repo]; (d) the matcher is a colour-histogram + keyword heuristic, so "search by object" is not yet an object model [repo].
*Acceptance:* long-press/long-click on any tile or Pin opens visual search seeded with that image; ≥ 2 objects can be selected from one photo and each produces a distinct result set (≥ 1 slot change per selection); back from results restores source image + regions + refinements; the first result set has a published latency budget per surface.

**13. `SlateOptimizer` — diversity-aware re-ranking in the feed API, with a 2-week guard.**
Thryftverse's feed is served as a plain ordered list. Target: a re-ranking stage before pagination that applies a soft-spacing / spectrum penalty (DPP-style or SSD-style; SSD if the corpus embedding matrix is already in the serving path, since it avoids Cholesky and is position-adaptive [43]), tracks per-slate exposure over a rolling window, and logs exposure so ranking can be audited. Diversity dimensions for us: category, seller, price band, colour, media type (still/video), and **listing-vs-look-vs-moodboard mixture**.
*Acceptance:* removing the diversity term produces > 2% regression in time-spent-per-impression within one week **and** a day-1 save increase — if that signature does not appear in the holdout, our diversity term is not doing anything [43]; near-duplicate listing detection (same item re-posted, same seller, same image hash) blocks adjacent placement.

**14. `SearchRelevanceEval` — the 5-level guideline + offline nDCG@20 harness, before any ranking work.**
We do not need an 8B teacher; we need the *measurement instrument* first: a written 5-level relevance guideline (1 irrelevant → 5 highly relevant) [44], a human-judged gold set per top category, and a script that reports nDCG@20 and fulfilment rate on every ranking change. Pinterest's +2.18% nDCG@20 / >1.5% fulfilment deltas are only meaningful because this instrument existed first [45].
*Acceptance:* guideline published in `docs/`; ≥ 500 judged query–listing pairs across ≥ 5 categories; `pnpm eval:search` prints nDCG@20 with a regression threshold wired into CI.

**15. Replace taxonomy-only "similar" with neighbour-driven `RelatedContinuation`.**
Verified current state: the PDP's similar CTA resolves through `pdp/useSimilarBrowseHref.ts` to the listing's **own category page** via the shared browse taxonomy (falling back to `/explore`) [repo] — i.e. "similar" means "same category", and `pdp/PdpRails.tsx` (220 lines) provides the rail. Target: keep the taxonomy route as the *fallback*, and make the primary rail embedding/co-engagement driven (image-embedding neighbours first, session co-engagement second, taxonomy third), on every detail surface — `/item/[id]`, `/look/[id]`, `/moodboards/[id]`, `/collections/[id]` — because Related Pins alone carried >40% of Pinterest's engagement [37], and DESIGN-SYSTEM.md's own **Pinterest gate** already fails a surface on *"dead ends without save/similar continuation"*.
*Acceptance:* each continuation slot carries a provenance tag (`embedding` / `co-engagement` / `taxonomy`) in telemetry; a fixture test proves the rail returns non-category items when the embedding index has them; CTR per module is logged; no detail route terminates without a next action.

**16. Add cutouts to the existing `MoodboardCanvas`, with commercial attribution.**
Verified current state: `moodboard/MoodboardCanvas.tsx` (344 lines) already renders items at normalized `{x, y, scale, rotation}` with array order as the layer stack, deep-links each item to its listing, and supports pointer-drag editing with a selected-item toolbar [repo] — so a moodboard **is already** a composition of listing references rather than a flattened raster. What is missing versus Pinterest's collage primitive is the **cutout**: Pinterest saves *"just the objects you love as cutouts"* and collages built from product Pins stay shoppable [53]. Target: `CutoutRef { listingId, mask, transform }` items on the existing canvas (subject mask + source listing), a "shop this board" total when ≥ 2 cutouts are in stock, and an honest unavailable state when a source listing is deleted. Pinterest industrialised the same primitive into advertiser auto-collages that were saved at ~2× the rate of plain product Pins [52] — for us the equivalent generator runs over **seller catalogues**, which the repo already models.
*Acceptance:* a saved moodboard round-trips masks + listing IDs (not a raster); tapping a cutout opens its source listing; a board with ≥ 2 in-stock cutouts exposes a shoppable total; deleting a listing renders an honest unavailable cutout, never a broken image.

### Tier 4 — measurement and guardrails

**17. `VisualCompletionMetrics` bound to the existing Visually Complete definitions.**
DESIGN-SYSTEM.md already defines a Visually Complete condition per surface and a report line ("time to first meaningful media, time to interactive ready, time to visually complete, layout-shift count, image decode/failure rate") [DESIGN-SYSTEM.md]. Target: make it mechanical — `elementTiming` on the first above-fold tile image (Gestalt's Image exposes exactly this for LCP attribution [4]), LCP/INP/CLS at p75 per surface from field data, image decode/failure rate, and a **performance budget per surface** with regression detection on schedule (Pinterest's regression-detection practice is public [57]).
*Acceptance:* every key surface reports the five numbers; a deliberate 200KB image regression fails the budget check; masonry decode causes zero layout shift (asserted, not eyeballed).

**18. `MasonrySkeletonParity` — skeletons that share the grid's geometry source.**
DESIGN-SYSTEM.md lists *"skeleton/final geometry mismatch"* as a Pinterest-gate failure and `MasonrySkeleton` exists [repo]. Target: the skeleton consumes the same `useMasonryLayout()` output (item #3) and the same aspect ratio source as `ProductTile`'s `aspectRatio` reserve, so column count, gutter and card heights match to the pixel.
*Acceptance:* automated parity check — skeleton and populated grid produce identical column count and per-cell bounding boxes at 390/768/1280; CLS contribution of the swap = 0.

### Explicitly **do not** copy
- Pinterest's **scale facts** (3B-node graph, 1,200 rps @ 60 ms) [38] are irrelevant to our size; copy the *pattern* (cache by identity, bound the solver, batch measurements).
- **DPP with GraphSAGE** as a first move: it needs a mature embedding index; SSD-style soft spacing over our existing taxonomy gets most of the benefit at a fraction of the cost [43].
- **LLM relevance distillation**: our catalogue is thousands of items, not billions. The instrument (#14) and the 5-level guideline are the transferable parts.
- **Standalone AI shopping apps / auto-collage generation for advertisers** [52]: distributor-side monetization tooling that presumes catalogue depth and ad demand we do not have.

---

## 6. Sources

Gestalt — components and docs
1. https://gestalt.pinterest.systems/web/masonry (serves the legacy mirror at /v1/web/masonry)
2. https://gestalt.pinterest.systems/v1/web/searchguide
3. https://gestalt.pinterest.systems/v1/web/searchfield
4. https://gestalt.pinterest.systems/v1/web/image
5. https://gestalt.pinterest.systems/v1/web/box
6. https://gestalt.pinterest.systems/v1/web/flex
7. https://gestalt.pinterest.systems/v1/web/overview
8. https://gestalt.pinterest.systems/v1/foundations/overview
9. https://gestalt.pinterest.systems/v1/foundations/motion/principles
10. https://gestalt.pinterest.systems/v1/foundations/design_tokens/overview
11. https://gestalt.pinterest.systems/v1/foundations/color/palette
12. https://gestalt.pinterest.systems/v1/foundations/accessibility
13. https://gestalt.pinterest.systems/v1/foundations/screen_sizes (tables render client-side; breakpoint values not obtained)
14. https://gestalt.pinterest.systems/
15. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt/src/Masonry.tsx
16. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt/src/Masonry/getLayoutAlgorithm.ts
17. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt/src/Masonry/getColumnCount.ts
18. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt/src/Masonry/multiColumnLayout.ts
19. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt/src/Masonry/MeasurementStore.ts

Gestalt — design tokens
20. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/base/motion.json
21. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/base/space.json
22. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/base/rounding.json
23. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/base/color/default.json
24. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/classic/base-color.json
25. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/motion.json
26. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/space.json
27. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/rounding.json
28. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/elevation/light.json
29. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/text/typography.json
30. https://raw.githubusercontent.com/pinterest/gestalt/master/packages/gestalt-design-tokens/tokens/vr-theme/sema/text/font.json
31. https://cdn.jsdelivr.net/npm/gestalt-design-tokens@177.0.12/CHANGELOG.md
32. https://data.jsdelivr.com/v1/packages/npm/gestalt-design-tokens@177.0.12
33. https://registry.npmjs.org/gestalt/latest
34. https://github.com/pinterest/gestalt/releases.atom
35. https://api.github.com/repos/pinterest/gestalt/contents/packages
36. https://api.github.com/repos/pinterest/gestalt/contents/packages/gestalt-design-tokens

Pinterest — recommender and search research
37. https://arxiv.org/abs/1702.07969 (Related Pins at Pinterest, 2017)
38. https://arxiv.org/abs/1711.07601 (Pixie, 2017)
39. https://arxiv.org/abs/1806.01973 (PinSage / GCN for web-scale recommenders, KDD 2018)
40. https://arxiv.org/abs/2007.03634 (PinnerSage, KDD 2020)
41. https://arxiv.org/abs/2305.15534 (End-to-end diversification, FAccT 2023)
42. https://arxiv.org/abs/2410.17152 (Improving Pinterest Search Relevance Using LLMs, CIKM 2024 workshop)
43. https://medium.com/pinterest-engineering/evolution-of-multi-objective-optimization-at-pinterest-home-feed-06657e33cd10 (2026-04-07; also links the SSD paper arXiv:2107.05204, not fetched here)
44. https://medium.com/pinterest-engineering/improving-pinterest-search-relevance-using-large-language-models-4cd938d4e892 (2025-04-04)
45. https://www.zenml.io/llmops-database/large-language-models-for-search-relevance-via-knowledge-distillation (secondary summary of [44]; source of the accuracy/ablation/fulfilment figures)

Pinterest — product, visual search, commerce, financials
46. https://newsroom.pinterest.com/ (index reachable; used only as a pointer)
47. https://content-archive.fast-edgar.com/20260804/A2V2K22C422282W2222G2CZ2LTAIV2227282/q2-26xpressrelease.htm (Exhibit 99.1, Pinterest Q2 2026 results)
48. https://investor.pinterestinc.com/financials/quarterly-results/default.aspx
49. https://investor.pinterestinc.com/news-and-events/press-releases/default.aspx
50. https://pinterest.design/article/designing-a-new-era-of-visual-search (2026-05-20, Steven Eggert; Dana Cho quote)
51. https://smallbiztrends.com/pinterest-launches-visual-search-tools-for-personalized-shopping/ (2025-05-30; trade press describing Pinterest's 2025 visual-search launch and repeating the Dana Cho quote)
52. https://ppc.land/pinterest-launches-ai-auto-collages-and-enhanced-trend-forecasting-tools/ (2025-07-04; trade press on the 2025-06-11 auto-collage / Trends announcement)
53. https://help.pinterest.com/en/article/create-a-collage
54. https://www.socialmediatoday.com/news/content-diversification-is-key-to-engagement-on-pinterest/816906/ (2026-04-07; corroborates [43]'s framing and quotes)
55. https://www.pinterestcareers.com/media/554n4aaq/introducing-multi-modal-search-at-pinterest-a-new-user-experience.pdf (identified; PDF returned `unsupported content type`, not read)

Pinterest — web performance, accessibility, blocked/absent
56. https://web-accessibility-checker.com/en/report/pinterest.com (third-party automated scan, 2026-02-20; reported 100/100 — treated as a false negative)
57. https://www.speedcurve.com/newsletter/45-new-deceptive-code-ad-blocker-domination-regression-detection-at-pinterest/ (2024-06-26; links Pinterest's regression-detection series)
58. https://medium.com/pinterest-engineering/web-performance-regression-detection-part-1-of-3-86dcc6d5fce9 (HTTP 403 this session)
59. https://www.pinterest.com/ (HTTP 200, effectively empty document — no live DOM/CSS obtainable)
60. https://help.pinterest.com/en (index renders empty to a text fetch; visual-search/Lens slugs 404)
61. https://httparchive.org/reports/core-web-vitals (HTTP 404 — per-site CWV numbers not obtained; no Pinterest CWV figure is claimed in this report)
62. https://policy.pinterest.com/en/accessibility (HTTP 404 — no Pinterest-published conformance statement located)

Thryftverse files read this session (cited inline as `[repo]`; local paths, not URLs)
63. web/DESIGN-SYSTEM.md (v2.0 design contract)
64. web/src/components/feed/MasonryGrid.tsx
65. web/src/components/feed/masonry/MasonryBand.tsx
66. web/src/components/feed/masonry/useMasonryColumns.ts
67. web/src/components/cards/ProductTile.tsx
68. web/src/components/visualsearch/VisualSearchClient.tsx, VisualSearchDropzone.tsx, VisualSearchQueryPanel.tsx, VisualSearchRefinementBar.tsx, VisualSearchCamera.tsx, VisualSearchRegionPicker.tsx, VisualSearchResults.tsx, VisualSearchResultsGrid.tsx, VisualSearchFilterPanel.tsx, visualSearchTypes.ts, visualSearchEngine.ts, engine/{colorFeatures,attributeDetector,visualFilters,imageDecode}.ts
69. web/src/components/search/{RefinementRail,ActiveFilterChips,SearchLanding,SearchRecovery}.tsx and web/src/components/search/client/SearchAutocompleteDropdown.tsx
70. web/src/components/layout/SearchSuggestions.tsx and web/src/components/layout/useSuggestionOptions.ts
71. web/src/components/moodboard/MoodboardCanvas.tsx
72. web/src/components/pdp/PdpRails.tsx and web/src/components/pdp/useSimilarBrowseHref.ts
