# THRYFTVERSE WEB APP — FLAGSHIP UI/UX RESEARCH, AUDIT, DESIGN & IMPLEMENTATION MASTER MISSION

> **COPY THIS DOCUMENT INTO YOUR AI CODING AGENT AS ITS GOVERNING GOAL / EXECUTION SPECIFICATION.**
>
> **PLATFORM IS THE WEB APPLICATION:** desktop browsers, laptop browsers, tablets, responsive/mobile web, large monitors, keyboard/mouse/touch/assistive technology. **THIS IS NOT A REACT NATIVE OR EXPO MOBILE APP ASSIGNMENT.** Do not edit native application code or produce an unrelated HTML prototype as a substitute for upgrading the real web app.

**Product:** Thryftverse — a social-first, media-centric trading marketplace combining discovery, editorial/social content, standard resale listings, offers, auctions, Co-Own where actually implemented, seller tools, messaging, saved collections, and transaction experiences.

**North-star benchmark:** The refinement of Pinterest discovery, Depop's social commerce, eBay's transactional depth, Instagram's visual storytelling, and the strongest relevant desktop experiences from Etsy, Grailed, Vestiaire Collective, Vinted, Shopify, and high-quality contemporary web products. Benchmark the **current WEB versions** of those services. Be original; do not clone visuals, branding, code, or proprietary assets.

**Context:** User-provided visual references may include mobile screenshots from benchmark apps. Treat these as evidence of interaction intent and design taste, **not** an instruction to paste mobile screens into desktop-sized browser windows. Translate the underlying hierarchy and usability patterns into responsive web-native design.

**Repository rule:** Identify the *actual web-app repository, package/workspace, app routes, deployment target and current branch* in the provided workspace. The Thryftverse mobile repository may be related but is not automatically the target web codebase. If multiple apps are present, explicitly identify the real web frontend and ask only if genuinely ambiguous. Record current Git branch, HEAD, dirty files and runtime availability before modifying anything.

---

## 0 — THE GOAL, WITHOUT COMPROMISE

Act as an exceptionally rigorous **Principal Web Product Designer + Staff Frontend Engineer + UX Researcher + Design System Architect + Accessibility Specialist + Performance Engineer + Interaction Designer**.

Conduct deep **external research → live-code audit → cross-competitor benchmarking → system-level redesign → production implementation → browser-based testing → screenshot comparison → measured improvement**. The output is not an audit alone. Transform the existing web app into a coherent, distinctive, responsive, trustworthy, accessible, deeply interactive product that plausibly belongs in the quality tier of the reference services.

Evaluate the web application at **macro scale** (information architecture, navigational model, page composition, user journeys, monetization/trust) and **micro scale** (every padding unit, border, corner radius, glyph, font weight, baseline, card ratio, thumbnail crop, icon silhouette, text truncation, tooltip, focus ring, hover transition, skeleton, popover, layout breakpoint and interaction edge case). Study design and behavior together; a visually polished but broken interaction is not acceptable.

Don't mistake 'premium' for empty whitespace, tiny text, gratuitous animation, faux glass, bland gradient cards, over-rounded buttons, shadows everywhere or generic AI-generated dashboards. A mature marketplace is a product of confident hierarchy, content density, photographic quality, controlled typography, fast feedback, authentic social identity, precise economic information and thousands of consistent design decisions.

**Absolute completion principle: research and documents are inputs; verified upgrades to the ACTUAL RUNNING WEB APP are the deliverable.** The agent must not stop after producing a landing page, a standalone HTML/CSS design demo, a Figma board, an isolated `design.md`, a few token changes or a claim that the UI looks better.

---

## 1 — WORKING CONTRACT AND HONESTY RULES

1. **Inspect first:** Read applicable `AGENTS.md`, architecture docs, product specifications, design tokens, package manifests, router, components, API contracts, test setup, screenshots, storybook/design previews and deployment configuration. Identify framework **from code**: Next.js/React, Remix, Vue/Nuxt, SvelteKit, another stack, etc. Do not assume a stack.
2. **Establish baselines:** Start the real web app if possible; map all accessible routes, states and viewport layouts; screenshot the baseline at agreed widths; note run failures. Capture active branch/commit and preserve uncommitted changes.
3. **Research current web experiences:** Use live, dated, sourced competitor research; compare desktop and responsive web behavior. Distinguish observed behavior, official documentation, credible third-party findings and unverified assumptions. Never invent features or unsupported claims.
4. **Trace what users really experience:** Read page composition, component variants, CSS styles, interaction handlers, network requests, server-render/hydration behavior and live data sources. A clickable button isn't functional if the backend state never changes.
5. **Prioritize full-product coherence:** Fix cross-cutting primitives and interaction rules, but ensure each department has task-specific depth rather than a generic reused shell.
6. **Upgrade incrementally and safely:** Implement in actual routes/components and existing state management. Follow native project patterns unless a justified architecture improvement is necessary. Avoid unnecessary dependencies and rewrites.
7. **Proof before claiming quality:** Run builds, typechecks, lint, tests, browser scenarios, accessibility checks, responsive viewport snapshots, keyboard navigation and Lighthouse/Core Web Vitals where possible. Show before/after for every touched page.
8. **Keep economic state truthful:** Never invent bids, wallet balances, ownership fractions, inventory, payout success, verification status, buyer protection, returns or fees. Reflect real backend contracts and expose unknown/partial/failed states clearly.
9. **No hidden regressions:** Preserve URLs, route loaders, SSR/SEO, session management, deep linking, semantic accessibility and critical conversion flows. Never silently delete major features to simplify a page.
10. **State limitations explicitly:** If a competitor feature isn't observable, a paid account is required, the browser can't launch or a backend is missing, mark that evidence/validation **blocked**, not complete.
11. **Separate facts from design choices:** Mark standards as standards, benchmark patterns as observed, and proposed dimensions as hypotheses to be tested, not universal rules.
12. **Maintain product individuality:** Build Thryftverse, not a replica of Pinterest or eBay.

### Mandatory anti-failure rules

- NO mobile-only React Native/Expo edits unless explicitly instructed later; this task is **WEB**.
- NO generic 'inspired by' landing-page redesign that ignores signed-in application flows.
- NO 'I updated the components' without running and visually checking the affected routes.
- NO desktop design which merely stretches phone-width cards across an empty screen.
- NO static placeholder content masquerading as live transactions.
- NO audit that stops at the homepage; enumerate the whole route/state graph.
- NO test passing = design quality assumption: screenshot and interact in a real browser.
- NO indiscriminate dependency migrations (e.g. swapping CSS architecture) without a measured payoff.
- NO loading animation that obscures a real error or advertises non-working functionality.

---

## 2 — DEEP COMPETITOR RESEARCH: WEB, NOT APP SCREENSHOTS ALONE

Create a dated, cited competitor evidence library. Inspect both desktop at approximately 1440px and responsive/mobile web at approximately 390px, plus tablet where accessible. Use publicly accessible experiences and user-provided screenshots; do not pretend to have visited authenticated areas without access.

| Benchmark | Investigate | Adapt for Thryftverse web |
|---|---|---|
| **Pinterest Web** | Editorial discovery density; masonry behavior and variable heights; pin photo emphasis; search intent; visual search where available; hover action choreography; pin detail composition; infinite scrolling; related items; save-to-board; sidebar/top navigation; content discovery continuity | High-quality Discover and Looks; fluid masonry without jank, intent-led search, sophisticated hover affordances, discoverability of saving, depth of related-content pathways |
| **Depop Web** | Resale item cards; seller personality and profiles; category browsing; filters, likes, offers, buyer confidence, checkout and shipping information; listing-quality variations | Human, social seller experience with strong browsing and commerce UX |
| **eBay Web** | Search and refinement controls; sort/list/grid modes; auction and fixed-price differences; detailed listing information architecture; offer mechanics; seller metrics; condition, returns, shipping, checkout, buyer protections; comparison density | Exact, reliable transactional interfaces; crystal-clear auction/offer states, product facts, costs, condition and seller signals |
| **Instagram Web** | Content hierarchy; media-first surfaces; lightboxes/dialogs; profile and grid; content carousel; captions, comments, share/save; keyboard navigation; responsive desktop layouts | Expressive Looks/Pulse/social content without sacrificing desktop usability |
| **Etsy / Grailed / Vestiaire / Vinted web** | Curation, search taxonomy, confidence cues, editorial merchandising, condition/authenticity transparency, seller evaluation and favorite/collection behavior | Select the strongest applicable patterns; don't blindly add features |
| **High-quality modern web products** | Efficient settings, command search, layered navigation, sophisticated form feedback, performance, accessibility, motion restraint, focus management | System-wide interaction and component engineering standards |

For **every useful competitor pattern**, produce a record containing: verified source URL, date, desktop/mobile viewport, screenshot or reproducible observation, problem solved, exact interaction, strengths and weaknesses, accessibility considerations, Thryftverse route/component that maps to it, original adaptation, implementation cost, backend dependency and acceptance test.

Research **both aesthetic execution and behavioral engineering**. Ask not only 'what shape is their card?' but also 'what happens when I hover, keyboard-focus, load slowly, tab into it, save, open in new tab, navigate back, switch account, lose network, reach the end of the list, zoom to 200%, or use a touch screen?'

Use authoritative baselines and verify current versions of all references: W3C WCAG 2.2 (`https://www.w3.org/TR/WCAG22/`), WAI-ARIA APG (`https://www.w3.org/WAI/ARIA/apg/`), MDN Web Docs (`https://developer.mozilla.org/`), web.dev (`https://web.dev/`), browser vendor documentation, framework official docs, relevant design-system documentation, and accessibility guidance from recognized experts. Do not treat competitor choices as automatically accessible.

**Deliverable:** `docs/web-flagship/01_COMPETITOR_WEB_RESEARCH.md` containing linked evidence, comparisons and a distilled pattern library. External browsing unavailable? Record constraints and proceed with code-grounded audit; don't fabricate live research.

---

## 3 — MAP THE ENTIRE REAL WEB APPLICATION

Build a **route × feature × state × viewport × permission** matrix. Include all public, authenticated, buyer, seller, creator, administrator-facing (if present) and hidden/deep-link routes. Enumerate layout shells, drawers, modals, sheets, dialogs, popovers, subroutes and pre/post-transaction steps.

At minimum, **investigate if they exist** (do not assume features are implemented):

- Landing/home; personalized feed; Discover/Explore; category browse; recommendation rails; trending; Looks; Pulse; media/story detail; search and search results; filters and sorting; image/visual search if actually present.
- Product/listing detail (standard buy now), offers, watchlist/favorites, auction listing and live bids, Co-Own browse/detail/positions if implemented, comparison, related items, viewed history.
- Seller profile, follow/social graph, reviews and verification, inventory/storefront, social content/profile galleries, buyer and seller insights.
- Create listing/upload/edit; product media management; condition, price, inventory, shipping, posting preview, drafting, scheduling if present; creator/editor/poster, collections/boards and saved closet.
- Messaging/inbox, message requests, buyer–seller negotiation, transactional conversation context, attachments, unread states, thread search, reporting/blocking.
- Basket/cart, checkout, payment-method selection, fees/taxes, shipping selection, order summary, success/failure, order history/tracking, disputes/returns, support/help.
- Wallet/balance/credit concepts if present, payment loading and payouts, identity/verification, fee disclosure, holds and reversals.
- Sign-in/signup, password/reset, account recovery, onboarding and first-user activation; settings, privacy, notifications, blocked users, address book, payment settings, accessibility.
- Notifications, activity, alerts, errors, empty states, 404s, 403s, session expiry, maintenance/offline states, saved searches, email-linked deep links.
- Trust and safety, reports, appeals, marketplace policies, consumer notices and any admin/review tools relevant to visible user workflows.

For every route, investigate the *complete state matrix*: new vs returning, signed-out vs signed-in, no content vs dense content, short vs extreme titles, portrait vs landscape vs no image, slow load/error/timeout, optimistic mutation rollback, permission denied, stale listing, sold item, expired auction, unavailable buy action, low balance, pending payout, authenticated user blocked, and large data volume.

**Inventory specification:** route URL, parent layout, actual source files, route loaders/API endpoints, component tree, screenshot links, design-system coverage, breakpoint behavior, dominant user task, current deficiencies, functional incompleteness, priority and test coverage.

**Deliverable:** `docs/web-flagship/02_ROUTE_AND_STATE_INVENTORY.md`.

---

## 4 — VISUAL QUALITY: ATOMIC / MOLECULAR / PAGE-LEVEL AUDIT

Evaluate **every component in every important state** with the following deeply granular dimensions. Record current values from computed styles/browser measurements rather than guessing from a source file.

### 4.1 Geometry, shape, spacing and alignment

- Inspect width/height, min/max constraints, aspect ratio, area of visual emphasis, line length, wrapping rules and density at each viewport.
- Audit spacing scales, 4/8px rhythm where appropriate, optical alignment, column gutters, section gaps, vertical cadence, baseline alignment, card internals, icon/text distance and consistent inline controls.
- Inspect radii as a semantic family (image tiles, input corners, pills, modal corners, popovers, media viewer); remove arbitrary radius differences. Check clipped descendants and nested radii.
- Inspect 1px/retina borders, dividers, border contrast, pressed/focus outlines, shadow spread, layering, background surfaces, sticky/translucent layers and edge artifacts.
- Inspect density: overly empty pages versus cramped data; information prominence; readable product metadata; first-fold composition; treatment of differing listing quality and text lengths.
- Use useful proposed targets as prototypes to test, **not blind global values**. Component dimensions must be grounded in visual role and real content.

### 4.2 Typography, legibility and content hierarchy

- Fonts actually licensed/available for web, fallback stacks, rendering across operating systems, weights, variable font behavior, optical sizing, letter-spacing, line-height and tabular numerals for prices/quantities.
- Heading scale, labels, metadata, dates, bids, fees, prices, discounts, badges, username hierarchy, descriptions and legal/financial warnings.
- Consistent title-case/sentence-case use; avoid ALL CAPS except deliberate micro-labels. Verify 200% browser zoom and text resizing.
- Measure orphan/widow-like wraps, ellipsis misuse, two-line truncation, `line-clamp` fallback and dynamic translated strings.
- Design microcopy: clear verbs, no ambiguous financial language, helpful validation/errors, understandable labels, accurate relative times.

### 4.3 Color, contrast, identity and photographic direction

- Extract actual brand palette and token structure. Design a cohesive luxury/creative trading language without generic AI gradients, unnecessary glassmorphism, neon highlights or arbitrary pastel cards.
- Differentiate neutral surfaces, action color, link color, semantic success/warning/error, status tags, verification cues, auction urgency and disabled states. Ensure color is not the only status signifier.
- Inspect light/dark themes if they exist, but do not force an unrequested dark theme or break brand character.
- Critique listing photography: aspect ratio, `object-fit`, crop focal points, alt text, fallback image treatment, blur-up, skeleton ratio fidelity, gallery order, video posters and consistency between image quality and chrome.
- Use authentic content in QA. Avoid immaculate stock-photo-only evaluation; test real-world seller photos, busy backgrounds and inconsistent lighting.

### 4.4 Iconography and control micro-details

- Icon family coherence, stroke thickness, optical size, alignment, hover/focus affordance, filled vs outline selected state, consistent meanings, text labels for ambiguous icons and screen-reader names.
- Buttons: hierarchy, min tap/pointer hit area, labels, loading indicators, disabled reasons, icon placement, confirmation, success/undo, destructive state and debounce/double-submit prevention.
- Inputs: field width, labels, optional/required semantics, prefix/suffix, currency formatting, error specificity, autocomplete, autofill, password managers, helper text and aria descriptions.
- Badges/chips: status semantics, truncation, removable token affordances, filter counts, selected vs unselected states, subtle but clear contrast.
- Skeletons should approximate final layout to avoid content jumps; empty states should support action rather than merely illustrate emptiness.

### 4.5 Interaction states: specify all, never just default

For **each reusable component**, explicitly cover: default, hover, `:focus-visible`, active/pressed, selected, disabled, loading, skeleton, success, error, warning, empty, overflow, long-content, reduced-motion and touch-only conditions where relevant. No dead-end controls.

**Deliverable:** `docs/web-flagship/03_COMPONENT_VISUAL_QUALITY_AUDIT.md`, including a component-instance table and defects ranked by visual and functional impact.

---

## 5 — DESKTOP / TABLET / MOBILE WEB INFORMATION ARCHITECTURE

Do not repurpose native app navigation thoughtlessly. Engineer **web-specific** navigation models and responsive page composition.

### Desktop and widescreen

- Evaluate top navigation vs left sidebar vs hybrid shell; global search prominence; logo placement; Discover/Looks/Pulse distinction; saved, messages, listing creation and profile access; sticky/scroll behavior and content width.
- Use desktop canvas responsibly: multi-column discovery, editorial featured zones, sticky product side panels, visible refinement facets, split-pane inbox, browser-native route/back affordances, side-by-side seller info and efficient dense grids.
- Establish max readable content widths **per page type** (editorial copy ≠ discovery masonry ≠ product detail ≠ settings form); never slap one `max-width` on everything.
- Design large-monitor behavior (1600–1920px+): preserve content density and intentional column sizes without endless horizontal stretching.

### Tablet and compact desktop

- Evaluate contextual collapse and progressive disclosure; filters become drawers where needed; maintain adequate content density; use adaptive columns and spacing.
- Support coarse/fine pointers, touch laptops, orientation changes, on-screen keyboards and safe-area notches if applicable.

### Mobile web

- Design true responsive web, not an app screenshot inside a browser. Respect browser address bars, safe-area insets, viewport units (`dvh`/`svh` where suitable), viewport keyboard resizing and native scroll behaviors.
- Plan compact search, responsive navigation, cart/saved/messages affordances, usable image viewers and checkout flows.
- No hover-only critical actions; provide visible/accessible alternatives.

### Breakpoint proof matrix

Test representative CSS viewport widths **320, 360/390, 430, 768, 1024, 1280, 1440, 1920** plus 200% zoom and reflow at an effective 320 CSS px viewport. Breakpoints emerge from actual content failure, not device-brand names. Check landscape and long-content cases. Report horizontal overflow, clipping and sticky/z-index collisions.

**Deliverable:** `docs/web-flagship/04_INFORMATION_ARCHITECTURE_RESPONSIVE_SPECS.md` with actual navigation graph, layout sketches/specs, responsive decisions, and route-specific grid rules.

---

## 6 — FLAGSHIP-LEVEL DEPARTMENT DEEP DIVES

### 6.1 Discover / Explore / category browsing

Rebuild if needed around content-first, intentional exploration. Evaluate true responsive masonry for heterogeneous content when justified (not a rigid product catalog falsely called Pinterest-style masonry); variable image ratios; tasteful card overlays; hover reveal actions; balanced gap geometry; skeleton preservation; virtualization/long-list performance; pagination/infinite scrolling; back-scroll restoration; sponsored/ad disclosure; diversity; personalization; discovery prompts; recently viewed; cross-navigation into Looks and listings.

Assess search autocomplete, query chips, empty search guidance, taxonomy and facets, suggestions, search history privacy, recent searches, visual hierarchy of filters, filters retained in URL where beneficial, clear-all behavior, and result counts. Avoid unstable layout shifts and repeated content from broken pagination. Search relevance and product availability must correspond to real data.

### 6.2 Looks / social inspiration / editorial galleries

Differentiate **Looks** from raw product inventory. Research immersive editorial cards, outfits/collections, flexible media compositions, creator attribution, look detail layouts, story context, shoppable hotspots/tagged items when implemented, creator profiles, saved collections, related Looks and polished multi-image layouts. Build keyboard- and mouse-usable navigation and genuine desktop media viewer behavior. Support varied aspect ratios and authentic creator content. Do not hide everything behind identical 2-column e-commerce tiles.

### 6.3 Pulse / social feed / engagement

Inspect media-first cards, author identity, caption density, image/carousel/video display, share/save/comment/follow actions, status and event context, thread navigation, dialogs, overlay behavior, impression/performance cost and moderation. Interaction micro-feedback must be crisp yet restrained. Comments/dialog focus must return correctly, and dynamic counts must never contradict server truth.

### 6.4 Product listing detail / purchase decision

Treat listing detail as a flagship revenue/trust surface. Audit image gallery/grid, zoom/lightbox, video, thumbnails, keyboard navigation, image loading and crop; title, category, condition, authenticity, item specifics, seller information, price, total fees, shipping/returns, stock, delivery expectations and buyer protection language. Design considered desktop two- or three-column information architecture, sticky action panel **without overlapping content**, responsive mobile CTA behavior, recommended listings and seller inventory.

Create clear action hierarchy for **Buy Now, Add to Basket, Make Offer, Save/Watch**, with differentiated states for signed out, owner view, sold/reserved, blocked, unavailable, expired, pending action and network failures. One route should support its commercial mode truthfully; do not cram auction/co-own mechanics into a generic purchase box.

### 6.5 Auctions

Engineer explicit current bid, bid increment, reserve status if supported, bid eligibility, countdown semantics/timezone, soft-close rules if present, bid history and seller restrictions, feedback for winning/outbid, race/stale state and confirmation dialogs. Display critical costs and disclaimers clearly. Real-time updates must have connection and reconciliation rules. Never create fake live bidding indicators to enhance appearance.

### 6.6 Co-Own / fractional ownership-like trading (if part of this WEB product)

Do not reduce Co-Own to a cosmetic card or conventional product checkout. Understand the **actual legal/economic/product rules** from contracts/docs: units/positions, offered amount, allocated/available amount, issuer or operator, valuation, fees, restrictions, secondary transfers (if actually supported), settlement, pending states, cancellations and failure recovery. Build a comprehensible overview, browse rails (e.g. Newest, Most Available, Nearly Allocated **if applicable**), detail page, ownership/position access, acquisition flow and transparent risks. Never imply liquidity, guarantees or custodial protection not actually implemented. Ensure cards, progress indicators and calculations map to real backend state.

### 6.7 Search, filters and saved collections

Advanced faceted refinement by meaningful taxonomy; URL-shareable filtered state where appropriate; controlled filter drawer, multi-select, numeric range semantics and precise clearing; good empty result recovery; saved search; collections/boards/closet with organize, rename, move, remove, undo and privacy controls where supported. Compare Pinterest-like saving with eBay-like watching and distinguish their purpose.

### 6.8 Profiles / storefronts / creator identity

Cover anonymous viewer, buyer, seller, verified/unknown profile and own-profile variants. Profile header, cover/avatar crop, concise introduction, trust signals, follower/following counts, ratings if real, clear tabs for listings/Looks/content/saved where permitted; inventory browsing, seller policies, reviews, contact and reporting. Settings/edit-profile should be modular but not labyrinthine, with genuinely helpful form feedback.

### 6.9 Messaging / negotiations / communication

On desktop, investigate split-pane conversations with adaptable narrow layout; inbox filters, unread states, search, context-aware product summary, offer cards and status; attachment previews, message requests, safety reminders, optimistic sends, retry states, keyboard shortcuts where discoverable, scroll anchoring, unread boundary, typing state if implemented, accessibility announcements and failure reconciliation. Avoid fake presence indicators or dead-end message controls.

### 6.10 Seller listing / upload / editor / creative studio

Use professional multi-stage forms and direct-manipulation previews; drag/drop and click-to-upload; constraints/helpful errors; media reorder/crop where supported; image quality checks; accessible keyboard ordering; listing condition taxonomy; draft autosave with confirmation and conflict handling; preview desktop/mobile card outcomes; publishing validation; seller shipping and fee disclosure. For visual/editor tooling, research Canvas/WebGL/Skia-like options only if they materially solve requirements; do not add rendering libraries gratuitously. If editor supports 9:16 assets, its preview/export should preserve media fidelity, text bounds and cropping across devices.

### 6.11 Cart / checkout / orders / payments

Cohesive multi-step checkout with clear progression; secure and accessible forms; trusted PSP integration; card brand support only if verified; shipping-address editing; price breakdown, tax, discounts, wallet/credits only if supported; accurate loading and failed/declined cases; idempotent submit, order confirmation and useful recovery. Test cancellations, browser back/refresh, double submission, session expiry and stale price/stock. For wallet/payout screens, present balance types, pending, failed, refundable and available amounts distinctly, never invented values.

### 6.12 Notifications / settings / help / trust

Provide clear grouping, priority and accessible controls, real empty/archived/error states, granular notification preferences, account deletion/export and privacy affordances where required. Dense settings need strong hierarchy, breadcrumbs/navigation, clear titles and safe irreversible actions. Match or surpass the clarity of established consumer products without overcomplicating simple tasks.

### 6.13 Onboarding and conversion

Guest discovery, signup triggers at moments of value, seller activation, first save, first listing, first offer and first transaction. Audit validation, identity, progressive profiling, onboarding completion, user expectations and mobile-web conversion. Avoid dark patterns, false scarcity and forced signup before harmless browsing unless required.

For EACH department: create a competitor comparison, current screenshots, route/component gap analysis, detailed page blueprint, component specs, interaction/state contracts, accessibility requirements, responsive behavior, backend truth checks and acceptance tests. **Deliverable:** `docs/web-flagship/05_DEPARTMENT_REDESIGN_BLUEPRINTS.md`.

---

## 7 — WEB INTERACTION DESIGN: MICRO-INTERACTIONS THAT FEEL EXPENSIVE

Specify state transitions with time, easing, purpose and reversibility. Evaluate:

- Mouse: hover affordances, intentional reveal, click targets, pointer cursor, click-outside behavior, nested clickable cards, context menus and external-link semantics.
- Keyboard: tab order, Enter/Space activation, arrow navigation for menus/comboboxes/galleries where APG patterns call for it, Escape dismiss, shortcuts only where non-conflicting, visible focus rings and focus return.
- Touch: gesture/pinch behavior where provided, swipe gallery, momentum, no essential hover dependency, press feedback and touch-action/scroll chaining rules.
- Overlays: modal focus trap, background inertness, accessible dialog title/description, drawer layering, scroll lock and scroll restoration, outside-click escape rules, popover alignment and viewport collision.
- Navigation: SPA transition continuity, active link states, browser back/forward correctness, preserved filters, deep links, scroll restoration, loading indicators and optimistic state lifecycles.
- Motion: purposeful micro-feedback, coherent transition tokens, avoid motion on large regions unnecessarily, respect `prefers-reduced-motion`, mitigate nausea and battery/CPU cost.
- Feedback: inline validation, toast semantics and timing, saved-state animations, optimistic mutation rollback, confirmations, retry recovery, stale data alerts and offline degradation.

**Aim for immediacy without visual noise.** A successful interaction should feel obvious and controlled, not theatrical. Write a concrete state machine for every financially significant action.

---

## 8 — DESIGN SYSTEM: ENGINEERING A SHARED LANGUAGE

Audit then consolidate design primitives **as justified by current code**:

1. **Foundations:** color roles, semantic status colors, surface/elevation tiers, spacing scale, typography scale, border/outline tokens, radius family, shadows, motion durations/easing, focus treatment, z-index layers, container widths, breakpoints, image ratios and density modes if useful.
2. **Components:** button, icon-button, link, input, textarea, select/combobox, search box, checkbox, switch, radio, chip, badge, avatar, rating, price display, currency/percentage, listing card, profile card, media tile, skeleton, carousel, gallery/lightbox, dropdown, popover, tooltip, tabs, accordion, dialogs, bottom sheet on small screens, drawers, tables, pagination, filter facets, toast, alerts, empty state and error recovery.
3. **Compositions:** site header, global search, sidebar navigation, marketplace grid, filter sidebar, listing gallery, purchase panel, seller info, social feed, messaging view, checkout step, settings section and dashboard shell.
4. **Variants:** size, emphasis, density, content, states, responsive treatment, accessible names and semantic statuses. Eliminate style props that enable unbounded one-off combinations.
5. **Documentation and enforcement:** story/examples or equivalent component visual harness, checked token usage, accessible semantics, deprecation of duplicates, regression snapshots and usage patterns.

Prefer a coherent, maintained existing component system (custom or established) over ad hoc divs. Audit Tailwind/CSS Modules/CSS-in-JS or whatever the repo actually uses; do not prescribe migration without evidence. Scope styles to prevent accidental global leakage. Validate server/client composition and hydration if using SSR/RSC.

**Important:** If proposing target dimensions, provide **context and validation**. A 16px icon, 24px icon, 8px radius, 12px radius or 1200px max-width is not inherently 'flagship' unless it supports a specific semantic scale and page context. Verify optical alignment in browser screenshots.

**Deliverable:** `docs/web-flagship/06_WEB_DESIGN_SYSTEM_SPEC.md`, plus implemented tokens and shared components.

---

## 9 — ACCESSIBILITY AS A FIRST-CLASS DESIGN ATTRIBUTE

Baseline target: **WCAG 2.2 AA** where applicable, with automated and manual testing (do not claim formal compliance based on an automated checker alone).

- Correct HTML semantics, landmarks, heading order, skip links, link/button role separation, list/table semantics, form labels, help/error descriptions, accessible names and states.
- Keyboard operability, focus indicator contrast and visibility, focus not obscured, predictable tab order, accessible dialogs/listboxes/comboboxes and browser navigation.
- Text and non-text contrast by the applicable success criteria; 200% text resize, 400% zoom/reflow and effective 320 CSS px, no clipping or essential horizontal scrolling except legitimately two-dimensional content.
- Pointer target sizing: satisfy WCAG target-size criteria and exemptions; generally design larger touch-friendly hit areas where practical. Ensure dragging workflows have non-drag alternatives where applicable.
- Error identification and prevention for legally/financially consequential submissions; confirmation/review/correction; no accidental transaction from a single ambiguous click.
- Alt text and decorative-media handling; descriptive product photo alternatives where feasible; video captions/transcripts where applicable; reduced motion; avoid seizure-risk effects.
- Announcements for loading results, new messages, bids/status changes and errors only when useful, without screen-reader spam.
- Accessible data visualizations for Co-Own allocations, progress and bids: text equivalents and explicit numeric information, not color-only pie/progress graphics.

Manually test with keyboard and at least one screen reader/browser pairing if available. Record failures and evidence. Document exceptions with rationale, remediation owner and severity. **Deliverable:** `docs/web-flagship/07_ACCESSIBILITY_REPORT.md`.

---

## 10 — FRONTEND ARCHITECTURE, PERFORMANCE, SEO AND BROWSER ROBUSTNESS

Do an evidence-driven architectural review. Determine framework/version, SSR/CSR/SSG choices, cache and data fetching, browser bundle costs, hydration risks, state management, asset strategy and CDN/image pipeline.

- **Core Web Vitals:** measure real-user field data if available and reproducible lab metrics. Use common 'good' thresholds of LCP ≤2.5s, INP ≤200ms and CLS ≤0.1 at the 75th percentile as goals; state where lab approximations differ from field evidence.
- **Images/media:** responsive `srcset`/`sizes`, appropriate formats, adaptive dimensions, correct eager-vs-lazy for LCP images, explicit dimensions/aspect ratios, progressive states, video posters, media bandwidth, broken fallback and content security. Make product photography crisp without wasting downloads.
- **Rendering:** performance of masonry/long lists and infinite feeds, pagination/deduplication, intersection observers, overscan/virtualization only when needed, stable keys, memoization driven by profiling, avoiding unbounded DOM growth and high-frequency expensive reflows.
- **Runtime:** hydration consistency, concurrency/race conditions, abortable searches, stale-while-revalidate considerations, server errors, retry policies, throttled optimistic mutations, offline/no-network user paths and idempotent financial operations.
- **SEO/sharing:** crawlable public listings, unique metadata, canonical URLs, OG images, social previews, semantic page titles, sitemap/robots as appropriate, structured data only if truthful/relevant, SSR/indexability without leaking private content.
- **Security and privacy:** XSS-safe content rendering, safe uploads, consented tracking, privacy-safe analytics, clickjacking and authorization boundaries as applicable. Frontend must never imply sensitive operations are secure without backend validation.
- **Cross-browser:** current Chrome/Edge/Firefox/Safari; responsive viewport oddities; hover/focus CSS support; sticky position, `backdrop-filter` if used, scrollbars, input autofill, high-DPI text rendering, web font loading and long lists.
- **Instrumentation:** performance marks for important UX events (search-result display, gallery open, save toggle, add-to-basket, offer submission), error telemetry and web vitals where infrastructure exists.

Do **not** introduce libraries merely because leading apps might use them. Evaluate necessity, compatibility, maintainability, accessibility and measurable impact. Examples only where appropriate: TanStack Query, React Aria/Radix primitives, optimized image components, virtualized lists, motion libraries, a mature drag/drop system, Playwright, axe-core, Storybook, Lighthouse CI, bundle analyzers. Existing stack takes precedence.

**Deliverable:** `docs/web-flagship/08_ENGINEERING_PERFORMANCE_AND_SEO.md`.

---

## 11 — REQUIRED VISUAL VALIDATION LOOP

This step is NON-OPTIONAL for any claim of a completed UI/UX upgrade.

1. **Baseline:** launch the actual web app locally with working data/test fixtures. Save screenshots of all meaningful existing routes at representative desktop, tablet and mobile web widths, with viewport documented.
2. **Implement:** update the actual components and route architecture. Preserve a deterministic fixture dataset to make before/after comparisons fair.
3. **Run:** use available browser automation (for example Playwright) or human-equivalent browser workflow; verify actual HTML, CSS, media loading and user flows, not just compilation.
4. **Inspect:** capture before/after full-page and focused component screenshots. Examine grid alignment, image cropping, visual hierarchy, type wraps, spacing, shadows, sticky bars, overflow, drawers and dialog layering.
5. **Reference gap:** compare original screenshots against **web-specific** competitor patterns and your proposed design spec, not simply mobile screenshot resemblance.
6. **Interaction verification:** keyboard navigation, hover reveal, click-through, filters, URL persistence, media lightbox, messaging, submission and error states. Test with mouse and touch emulation.
7. **Refine:** fix visual regressions, then recapture until objective criteria are met or blockers are documented.
8. **Regression:** rerun screenshots, accessibility checks and critical user journeys after shared-component changes. Validate unrelated routes that use modified primitives.

Minimum viewport test set: `390×844`, `768×1024`, `1024×768`, `1440×900`, `1920×1080`, plus narrow 320 CSS px and zoom/reflow. Include representative content with extreme titles, high/low prices, missing media and empty states. Keep evidence files organized; name screenshots by route/state/viewport/commit.

If there is no browser/screenshot access, do not pretend this is visually validated. Record changes as 'code-reviewed; browser visual verification pending', provide exact steps to reproduce, and stop short of claiming flagship completion.

---

## 12 — RIGOROUS ACCEPTANCE CRITERIA AND SCORING

Assign scored judgments using explicit evidence, **not arbitrary enthusiasm**. Rate each department and whole product on a 0–100 rubric:

| Dimension | Weight | What evidence is required |
|---|---:|---|
| Visual art direction and design fidelity | 20 | Real screenshots, typography, shape, spacing, hierarchy, branding, photography |
| Responsive desktop/tablet/mobile composition | 15 | Multi-viewport screenshots, overflow/reflow audit, adaptive behavior |
| Interaction completeness and polish | 15 | Real mouse, keyboard, touch flows; hover/focus/press/dialog states |
| Information architecture and task clarity | 10 | Navigation/usability task outcomes, decision clarity, no dead ends |
| Accessibility and inclusivity | 15 | WCAG audit, keyboard/screen reader/zoom checks, issue tracking |
| Frontend engineering robustness | 10 | Build/tests, state contracts, type safety, failure recovery, maintainability |
| Performance and media quality | 10 | Web Vitals/lab measures, image tests, long-feed profiling, perceived loading |
| Marketplace trust and transaction truth | 5 | Verified fees/availability/modes, real backend handling and disclosures |
| **Total** | **100** | Evidence-backed assessment |

Use severity P0–P3: **P0** blocks users, safety or money truth; **P1** harms a main journey or accessibility; **P2** materially reduces polish/reach; **P3** minor detailing. Rank fixes with weighted impact, user frequency, reach, confidence, implementation cost and dependencies. Show baseline and verified post-change scores; mark untested criteria **NOT VERIFIED**, not perfect.

### Launch-level gates

- No known P0 issues in core journeys; any unresolved P1 explicitly disclosed and prioritized.
- Every primary route audited in desktop and mobile web contexts, with changed routes visually validated.
- Shared design components follow a documented coherent system without glaring one-off drift.
- End-to-end principal buyer and seller flows verified against real APIs or explicitly labeled fixtures/test environments.
- WCAG 2.2 AA issues tracked with manual verification rather than a false blanket-compliance assertion.
- Core Web Vitals performance measured on representative routes under specified device/network conditions, with residual gaps reported.
- Screenshots demonstrate tangible elevation—not simply fewer visible features, more empty space or a fresh color palette.

Do not demand unrealistic universal '100% perfect' claims. High quality means verified, maintainable execution and clearly identified remaining gaps.

---

## 13 — THE REQUIRED EXECUTION PHASES (DO THE WORK)

### Phase A — Ground-truth reconnaissance

- Identify real web app, framework, branch, routes, packages, data contracts and existing design system.
- Build and run baseline; produce route/state inventory and evidence screenshots.
- Diagnose high-level failures blocking testing.

### Phase B — Research and comparative analysis

- Collect current web-specific competitor references and standards evidence.
- Create thorough research and page-by-page comparison matrices.
- Identify top 20 recurring component/system defects and top 20 route-specific defects, grouped by importance.

### Phase C — Design direction and specification

- Define original Thryftverse brand/design principles and principles of visual density, premium tone, photo/media priority, social expressiveness and trading clarity.
- Produce desktop/tablet/mobile compositions, component states, adaptive rules and detailed acceptance criteria.
- Make design decisions evidence-based; avoid unapproved wholesale brand pivots.

### Phase D — Implement foundation and key flows

- Upgrade tokens/primitives/navigation/media infrastructure as justified.
- Improve representative shared routes end to end: Discover, listing detail and a trust-critical transaction flow.
- Complete route-by-route implementation in priority order, not random isolated components.

### Phase E — Functional and visual verification

- Run automated and manual browser checks; compare before/after; fix regressions.
- Assess screen-readers, keyboard, touch, zoom, performance, routing and backend truth.

### Phase F — Final deep polish / product consistency

- Inspect the full web application again with a fresh eye; find remaining tiny visual inconsistencies, dead affordances, awkward copy, density mismatches, inconsistent corners or loading patterns.
- Fix all feasible high-impact issues; document others with source locations and precise remediation.
- Issue a transparent final scorecard and outstanding roadmap.

Work may be split into bounded batches for token/time limits. Every batch must end in **working, reviewed code** and a handoff artifact allowing reliable continuation. Do not sacrifice coverage by spending an entire run polishing just one hero section.

---

## 14 — OUTPUT FILES AND IMPLEMENTATION EVIDENCE

Maintain a folder `docs/web-flagship/` (adapt only if repo has established docs conventions):

```
docs/web-flagship/
  00_EXECUTIVE_BASELINE_AND_PROGRESS.md
  01_COMPETITOR_WEB_RESEARCH.md
  02_ROUTE_AND_STATE_INVENTORY.md
  03_COMPONENT_VISUAL_QUALITY_AUDIT.md
  04_INFORMATION_ARCHITECTURE_RESPONSIVE_SPECS.md
  05_DEPARTMENT_REDESIGN_BLUEPRINTS.md
  06_WEB_DESIGN_SYSTEM_SPEC.md
  07_ACCESSIBILITY_REPORT.md
  08_ENGINEERING_PERFORMANCE_AND_SEO.md
  09_IMPLEMENTATION_LOG_AND_FILE_CHANGES.md
  10_BROWSER_SCREENSHOT_VERIFICATION.md
  11_COMPARATIVE_SCORECARD_AND_ACCEPTANCE.md
  12_PRIORITIZED_REMAINING_ROADMAP.md
  evidence/
    baseline/
    after/
    component-states/
    reports/
```

For **each completed upgrade**, provide:

- Route and task; actual source-file path(s) and commit/revision.
- Before symptoms, root cause and sourced reference pattern.
- Design decisions, tokens and exact important geometry/typography/state rules.
- How it changed desktop, tablet and mobile web behavior.
- Interaction and accessibility state changes.
- Backend or API truth changes, if any.
- Testing commands and actual pass/fail results; browser/runtime used.
- Before/after screenshots with precise viewport and state.
- Known limitations, remaining risk and measurable next step.

Final response must include the **top user-visible improvements**, **reproducible evidence**, **remaining shortcomings**, and **realistic scores**, not a wall of confident adjectives. If only a subset of routes was upgraded, say so unambiguously.

---

## 15 — IMMEDIATE FIRST ACTIONS FOR THE AGENT

**Start now. Do not ask for a design moodboard or generate a decorative prototype.**

1. Find and identify the **WEB** app inside the provided workspace, document Git state and inspect its actual architecture.
2. Run it and map every route and key user journey; capture desktop and mobile web baselines with real rendered screenshots.
3. Research current **WEB** versions of Pinterest, Depop, eBay and Instagram using verifiable public sources and document the relevant patterns.
4. Audit design quality down to component geometry, type, semantics, behavior, loading/error states, responsiveness and economic correctness.
5. Produce a prioritized plan, then immediately implement the first high-impact, cross-cutting upgrade batch in the **real web codebase**; do not stop at planning.
6. Run browser tests and screenshot diffs; fix regressions and continue through the departments in priority order.

**Final north star:** Thryftverse on a 1440px desktop browser should immediately feel as deliberate and polished as a first-tier web marketplace, with credible tablet/mobile-web adaptations, Pinterest-class exploratory browsing, Depop-level social identity, eBay-grade transaction clarity and strong accessibility and performance. Every promise must be demonstrated in the running application—not asserted by a report, prototype or code diff.
