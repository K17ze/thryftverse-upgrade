# THRYFTVERSE — AUTONOMOUS FLAGSHIP UI/UX RESEARCH, REDESIGN & ENGINEERING MISSION

**Mission type:** Evidence-driven competitor research + exhaustive native mobile UI/UX audit + design-system engineering + real code changes + device-based visual and functional verification.

**Project:** Thryftverse — a social-first, media-rich, trust-centered, multi-mode trading marketplace (standard sale, offers, auctions, Co-Own), with Discover, Looks, Pulse, profiles, creative publishing, messaging, saved collections, transaction and seller experiences.

**Repository:** `https://github.com/K17ze/thryftverse-upgrade`

**Target branch:** `feat/product-detail-contract-media-device-closure` unless the actual checked-out branch / user-provided revision supersedes it. Inspect branch and HEAD before any edits, report exact SHA, preserve the user's uncommitted work, and do not silently switch branches.

**Primary design references (different strengths, not templates to blindly copy):** Pinterest, Instagram, Snapchat, Depop, eBay. Also benchmark relevant aspects of Vinted, Grailed, Vestiaire Collective, Etsy, Poshmark, Mercari, Shopify Shop, and best-in-class contemporary native applications when useful. Treat any user-provided screenshots as visual guidance, not proof of an implemented feature.

---

## 0. THE SINGLE NON-NEGOTIABLE GOAL

Transform the *actual production React Native application* into a cohesive, memorable, high-fidelity, deeply interactive, performant, accessible, trustworthy, premium-quality mobile product that can credibly be compared with leading marketplace and social-commerce apps at the level of **every screen, interaction, component, layout decision, state transition, visual detail, navigation path and backend-facing contract**.

This is **NOT** a task to make a moodboard, generic typography page, static Figma image, standalone HTML/CSS clone, shallow facelift, design token rename, or long report without executable product improvement. The required output is a **measurably better running application**, with written evidence, before/after screenshots, working flows, performance measurements and a clear list of remaining gaps.

A polished UI means the *smallest details* hold up under real use: a 16px icon's optical weight; card corner geometry; text baseline; image crop and blur; safe-area alignment; sheet drag affordance; gesture thresholds; focus transitions; call-to-action prominence; touch target size; dynamic type; haptic consistency; skeleton fidelity; live auction state; empty-state usefulness; item condition transparency; accessible overlays; and what happens when an API fails midway through a purchase. Never confuse attractive screenshots with actual interaction quality.

**The app must feel like a coherent, original product called Thryftverse — not a collage of five competitors.** Combine Pinterest's exploration, Instagram's expressive media, Snapchat's fluidity, Depop's social resale patterns and eBay's transaction information architecture, while maintaining its own visual identity and superior trading clarity. An anti-generic, editorial, deliberate design is desirable; ornamentation without purpose is not.

## 1. AUTONOMOUS WORKING CONTRACT

1. **Explore before changing:** Read `AGENTS.md`, `design.md`, relevant requirements, design tokens, tests, routing, navigation, UI packages, configuration and feature flags. Inspect package versions, architecture, iOS/Android target versions, Expo configuration, screen hierarchy, data contracts and any existing design documentation.
2. **Establish ground truth:** Inventory *actual* rendered screens, reachable routes, reusable components, features, interactions and variants. Trace UI back to data source, mutations and backend contracts when needed. Do not infer completeness from filenames, TODO comments or readme statements.
3. **Research independently:** Browse live, current first-party documentation and competitor product material. Date and cite each claim. Separate what is directly verified, inferred, publicly documented, and unavailable to observe. No fabricated competitor features.
4. **Audit objectively:** Produce a complete screen × dimension matrix before major refactors, identify high-leverage repeated problems and route-specific deficiencies. Rank by user impact, risk, reach, effort and dependency.
5. **Design and implement:** Make production-compatible, strongly typed changes in existing native app routes and components. Improve real workflows and states. Reuse systems to enforce visual coherence. Keep changes incremental, runnable and reviewable.
6. **Visual verification mandatory:** Build/run the app on available real simulator/emulator/device(s), capture screenshots and interaction recordings if supported, compare with baseline and references, inspect every changed route and correct visible defects. If device execution is blocked, explicitly label it *unverified* and do not claim visual sign-off.
7. **Functionally verify:** Check gestures, navigation, keyboard, forms, mutation feedback, loading/error states, accessibility, async state consistency, test suites and relevant backend contracts.
8. **Iterate:** Audit → implement → run → inspect → refine, repeatedly. Never stop after a first pass if evident disparities remain. Avoid endless unvalidated refactors.
9. **Preserve domain truth:** Never falsify availability, balances, purchases, ownership, protection, commissions, seller verification, bids or outcomes to achieve a visually convincing demo.
10. **Protect stability:** Do not rewrite the app, change auth/payment/custody or replace the navigation architecture without a justified design decision, compatibility plan and working regression checks. Preserve core functions and data.

If tools cannot inspect screenshots or run native devices, disclose that limitation, provide precisely what was code-verified, and leave the blocked validations as open work. Do not pretend that editing `.tsx` is visual validation. Ask for access only when truly necessary; otherwise proceed with the highest-value safe tasks.

## 2. EXTERNAL COMPETITOR RESEARCH: REQUIRED DEPTH

Build a **pattern library** from publicly verifiable, current versions of at least these classes:

| Reference | Inspect deeply | Potential Thryftverse adaptation |
|---|---|---|
| Pinterest | Search-led discovery, true mixed-aspect-ratio masonry, pin crops and hierarchy, boards, collections, related content, visual exploration, progressive media loading, topic pivots | Dense but scannable Discover and Looks; satisfying exploratory graph; board-like saved organization |
| Instagram | Explore/feed/profile media hierarchy, carousels, fullscreen vertical media, stories, comments, interactions, creation, profile composition, bottom navigation, interaction feedback | Social editorial quality for Looks/Pulse, polished creator output, native-feeling overlays and gestures |
| Snapchat | Gesture continuity, camera/editor, media-first presentation, tactile immediacy, transient UI, communication, clean interruption handling | Fast publishing and message/media gestures where justified, not opaque navigation |
| Depop | Social profiles and inventory, listing cards, offers, likes, seller messaging, trust and fulfillment cues, purchase and seller workflows | Personality-led resale without sacrificing purchase confidence |
| eBay | High-trust listing details, auctions, bidding states, condition specificity, price/shipping/returns clarity, product media, buyer/seller operations, search/refinement | Serious trading-grade information architecture, honest disclosures, robust transaction flows |
| Vinted / Grailed / Vestiaire / Etsy / Mercari | Resale taxonomy, condition/authenticity, curation, offers, seller experience, shipping, dispute support | Features selectively, with transparent costs and real backend support |

For **each reference**, record: research date/version/platform; exact URLs or accessible source evidence; screenshots or links only if legally usable; the interaction pattern; the problem it solves; why it succeeds; weak spots; relevance; implementation complexity; and how to adapt it into an *original Thryftverse pattern*. Do not claim competitors are objectively superior in every dimension.

Research both **buyer** and **seller** journeys. Test the complete arc: discovery → evaluation → decision → messaging/negotiation → transaction → tracking → resolution → repurchase/retention. Include first visit, returning buyer, casual seller, high-volume seller, creator, auction bidder, Co-Own participant and account with accessibility settings.

Use **official** Apple HIG, Android Material/accessibility, WCAG 2.2 AA, and verified package docs as engineering baselines. Recommended live sources include:

- `https://developer.apple.com/design/human-interface-guidelines/`
- `https://developer.android.com/guide/topics/ui/accessibility/apps`
- `https://www.w3.org/TR/WCAG22/`
- `https://reactnative.dev/docs/performance`
- `https://docs.expo.dev/`
- `https://shopify.github.io/flash-list/docs/`
- `https://docs.swmansion.com/react-native-reanimated/`
- `https://docs.swmansion.com/react-native-gesture-handler/`
- `https://shopify.github.io/react-native-skia/`

Check *versions and compatibility in this repo* before proposing an API or dependency. **Expo is not automatically a quality limitation**; determine actual issues with architecture, rendering, native APIs, tooling, testing or build constraints. Equally, Skia, FlashList, Reanimated or image packages are *not* automatic fixes: use them where justified by real product requirements and measured trade-offs.

### Deliver a cross-reference for every pattern

For each candidate pattern specify:
- **Competitor behavior**: precisely what happens visually and functionally.
- **Current Thryftverse behavior**: actual route, source file, component, state handler and screenshot.
- **Quality gap**: compare hierarchy, geometry, density, motion, performance, states, interactions and trust cues.
- **Recommendation**: adopt, adapt, outperform, or reject; why.
- **Design specification**: layout and tokens, interactions, accessible semantics and responsive rules.
- **Implementation route**: files, abstraction boundary, dependencies, API contracts and migration concerns.
- **Proof**: before/after artifact, interaction test and completion criteria.

## 3. EXHAUSTIVE APP AND SCREEN INVENTORY — NEVER AUDIT ONLY THE HOME PAGE

Walk the navigation graph and identify every screen, modal, overlay, sheet, nested route, tab, flow step and state variant. Include hidden routes, entry via deep links/push notifications, back-navigation, bottom tab transitions and seller-only surfaces. At minimum, investigate:

**A. Entry and shell:** splash, onboarding, sign-up/login, verification, permission prompts, session restore, app boot, deep link recovery, offline handling, main navigation, global search entry, tab indicator, global actions, status/nav bars, safe areas, universal overlays.

**B. Discovery and social:** Discover/home feed, search, autocomplete, suggestions, search results, filtering, sorting, category landing, trend/topic pages, infinite feeds, true masonry, recommendation labels, editorial modules, Looks, Look details, Pulse, 9:16 media viewing, stories/media sequences, creator profiles, follows, share sheets, comments, likes, saves, related-item navigation, reporting and blocking.

**C. Commerce/trading:** standard product detail; fixed price; make offer/counteroffer; buyer-seller conversation; auction catalog/detail, bid sheet, winning/losing/outbid/watchlist/ended states; Co-Own market, hero rail, offering/detail/position view, join/allocate/order confirmation, transfer/exit (only if supported), disclosure and settlement. Audit each mode independently instead of forcing one generic detail page to serve all.

**D. Product pages:** gallery, images/videos, pinch/double-tap zoom, thumbnails, condition/authenticity information, title, price, fees, size/variants, offers, bids, seller trust, shipping, tax/returns, protection, related listings, availability, watchlist, share, report, CTA and sticky bottom area.

**E. Create and sell:** sell entry, photo/video capture/import, listing draft, upload/reorder/crop, title, categories, attributes, condition, pricing, auction configuration, shipping, preview, validations, error recovery, seller dashboard, inventory, promotions, analytics, archived/sold/draft states, fulfillment and return/dispute flow.

**F. Creator studio:** poster/look creation, 9:16 composition, safe zones, layers, gestures, images, stickers, text, fonts, colours, styling, undo/redo, alignment/snapping, templates, credits/remix attribution, preview, export/render, saved drafts, publish/discard/restore, multi-page content, content deletion and edit-after-publish capabilities as actually supported.

**G. Messages and notifications:** inbox, conversations, chat details, offers within chat, attachments, typing/delivery/read states if real, requests, spam/block/report, quick replies, empty inbox, long conversations, failed send/retry, keyboard/composer, attachment previews, alerts, notification center, notification preferences and in-app banners.

**H. Identity and personal spaces:** public/private profile, shop grid, seller reviews, followers/following, saved/closet/boards, favourites, watchlist, activity, orders, purchases, offers, bids, Co-Own positions, personal analytics, verification, edit profile, settings, account, shipping/payment preferences, privacy, support, security, legal and delete-account flow.

**I. Transactions and operations:** basket, checkout, address, shipping choice, payment methods, payment authentication, pending/succeeded/failed/refunded outcomes, wallet/load/withdraw only if actually supported, order receipt, delivery/tracking, cancellations, dispute/return, refund timeline, payout and support escalation.

**J. Trust, safety and service:** authenticity claims, buyer protection terms, moderation/reporting, restricted or counterfeit goods, consent, privacy, verification state, account recovery, blocked users, seller and transaction disclaimers, help and service status.

For each listed feature mark **implemented, partially implemented, unreachable, stub/mock, absent, blocked by backend, or not applicable**. Assign routes, owners, evidence and priority. Never mark a route complete merely because it exists.

## 4. PIXEL-/COMPONENT-LEVEL DESIGN ENGINEERING: AUDIT EVERY DETAIL

Create a **measured visual grammar** and component anatomy rather than applying arbitrary magic numbers everywhere. Assess every reusable primitive and each composed screen for the following:

### 4.1 Layout, geometry and rhythm

- Screen width, gutters, insets, safe-area behavior, vertical rhythm, content breakpoints, section spacing, screen edge alignment, page density, hierarchy and fold priority.
- Grid column sizing and gaps; whether cards maintain intended aspect ratios; masonry with *genuinely variable item heights*, stable scroll and realistic loaded images; alignment of cards with adjoining sections; avoidance of ugly dead gaps.
- Card dimensions: width/height/aspect, corner radius, border stroke, shadow/elevation, clipping, media-to-text ratio, label baseline, badge inset, button area and spacing between variants.
- Header anatomy: title position, leading/trailing actions, icons and hit areas, scroll collapse, search placement, section headings, toolbar height, status bar interplay and navigation transitions.
- Control sizing: visual size *versus* pressable target, padding, alignment, clipping, grouped actions, stacked CTA hierarchy and reachability near bottom safe area.
- Border-radius families must be intentional (e.g. sharp editorial cards vs gently rounded interactive sheets), not a random mix of 5/8/12/20/30. Specify design rationale and reusable tokens.
- Bottom bars, sticky action strips, floating buttons and overlays must respect keyboard, gesture navigation, overscroll and long text.
- Phone sizes from compact to large, iOS/Android rendering differences, larger font sizes, landscape/tablet where supported, screen readers, RTL-readiness and screen zoom.

### 4.2 Typography and information hierarchy

Inspect **font family, optical sizes, weights, tracking, line-height, baseline, truncation and semantic hierarchy**. Measure overwide labels, ugly line wraps, poor label-to-price contrast, inconsistent capitalization and visual collisions. Define tokenized roles for hero, heading, title, price, metadata, captions, badges, buttons, legal disclaimers and microcopy. Prices, bids, time left and disclosures must have explicit, differentiated typography. Show currency, precision, unit and fee provenance correctly. Validate long titles, seller handles, translations and 200% user text scaling where feasible.

### 4.3 Palette, image treatment and anti-generic identity

Establish a restrained original brand palette and surfaces that work in supported light/dark themes. Audit content contrast, neutral layering, emphasis colour, sale/auction urgency/status states, red/error meanings, disabled and selected states, dividers, micro-shadows, backgrounds, gradient overuse and unnecessary glow. The product **should not look AI-templated**: no indiscriminate glassmorphism, excessive gradient pills, oversized blurry blocks, repeated generic hero tiles or arbitrary rounded cards. A rich media marketplace should foreground the merchandise and creators.

Respect real asset content: sharp previews, proper image orientation, focal crops, dimension-aware aspect ratios, appropriate blurred placeholder/skeleton and no stretched product images. Distinguish evidence for actual item condition from marketing visuals. Consider editorial image-grid composition and colour distribution without turning each product card into a decorative poster.

### 4.4 Iconography and visual semantics

Audit every icon's family, stroke weight, optical centre, baseline, visible scale, empty/filled variants, hit target, labels, state colour and consistency. No emoji substitutions for functional icons and no mismatched glyph libraries without justification. Differentiate save, watch, like, shop, share, bid, offer, message, positions and sell. Never obscure key actions behind icons that users cannot infer. Include tooltips/labels or accessible labels where needed.

### 4.5 States are first-class design work

For **every interactive component and every screen**, specify and implement as applicable:
`default`, `pressed`, `hover/pointer`, `focused`, `selected`, `expanded`, `loading`, `skeleton`, `refreshing`, `optimistic`, `empty`, `partial-data`, `offline`, `slow-network`, `failed`, `retryable`, `permission-denied`, `disabled`, `expired`, `out-of-stock`, `sold`, `success`, and `conflict`.

Measure true component quality by the *worst* of these real-world states, not a default-state screenshot. Every state should use clear copy and helpful action, not silent failure or perpetual spinner.

### 4.6 Microinteractions and tactile behavior

Review interactions under finger: tap feedback, haptics, row press, image swipe/paging, velocity, drag resistance, rubber-banding, snapping, momentum, scroll position preservation, press-and-hold, pinch zoom, double-tap, gesture conflict, swipe-to-dismiss, scroll-linked header and keyboard choreography. Motion should communicate cause, spatial direction and state change. Respect reduced-motion preferences; avoid animation that impedes listing/checkout use.

Design measurable transition specs (duration/easing/damping/threshold) *based on platform conventions and actual usability*, not arbitrary flashy numbers. Animated paths must maintain stable FPS under media-heavy content and avoid unnecessary rerenders/JS-thread contention.

### 4.7 Accessibility baseline — must be checked, not declared

Target WCAG 2.2 AA where relevant and platform best practices. Aim for 44×44 pt iOS and 48×48 dp Android touch targets or larger unless documented exceptions apply; keep the visual glyph small if appropriate but enlarge the pressable region. Validate contrast (typically at least 4.5:1 normal text and 3:1 large text, plus relevant non-text contrast), text enlargement, screen reader roles/names/states, logical focus order, modal focus management, dynamic type, semantic headings, accurate announcements for offer/bid changes, error identification, touch alternatives for gestures, motion reduction, colour-blind readability and readable sale/price labels. Test on actual supported platforms, including VoiceOver/TalkBack where accessible. Record exceptions explicitly.

## 5. EXPERIENCE ARCHITECTURE — MORE IMPORTANT THAN PRETTY CARDS

Audit each journey for **findability, clarity, speed, emotional coherence, trust, reversibility and error recovery**:

- How many steps from opening to finding the right item? Can users search visually and via filters, preserve filters, sort meaningfully, pivot from a Look to tagged items and back without losing scroll position?
- Is the first fold useful? Are users shown inspiring media *and* immediately understandable shopping actions? Is the balance of algorithmic feed, editorial, friends/sellers and commerce intentional?
- Can users distinguish a **Look post, physical listing, promoted listing, auction, Co-Own offer, saved board and standard product** at a glance? Do icons/statuses mean the same thing everywhere?
- Can a buyer see total costs and delivery/return/condition trust before commitment without reading a wall of labels? Are primary CTAs consistently reachable and contextual?
- Can a seller finish a listing from phone photos without re-entering lost form data? Are validation, category suggestions and preview genuinely helpful?
- Is the navigation architecture legible? Does Back behave correctly from overlays, modals, deep links, message-to-product links and nested tab routes? Does the keyboard unexpectedly cover the composer or payment button?
- Are save/watch/like/follow distinct actions with clear outcomes, consistent counts and undo? Is the interface busy without meaningful density?
- Does the information surface behave like a sophisticated trading product, not a feed with an unreliable 'buy' button bolted on?

Build full journey maps with entry conditions, happy path, edge cases, recovery, abandonment causes, accessibility alternatives, data requirements and acceptance tests.

## 6. DEPARTMENT-SPECIFIC FLAGSHIP RECONSTRUCTION TARGETS

### 6.1 Discover: Pinterest-grade exploration, commerce-ready

True varied-aspect-ratio masonry, not two same-height product-catalog columns masquerading as discovery. Evaluate ranking relevance and mixes (items, Looks, creators, topics), compositional rhythm, exploration paths, performant virtualization, scroll anchoring, story vs product distinction, feed refresh, empty/personalization seed state, near-duplicate suppression, loading placeholders, saved-state overlay and how a user gets from inspiration to purchasable inventory. Add tasteful editorial modules only when earned by the content. Show price/condition appropriately without cluttering photography. Ensure content is not fabricated to fill the grid.

### 6.2 Looks: editorial/social media quality

Build high-fidelity Look grids, detail/media screens, creator credit, tagged products, product hotspots, description/captions, comments and share/save/remix where real. Consider full-height story-like or scroll-based presentations based on actual content type, not forced for all Looks. Make item discovery from a Look effortless. Creator attribution and commerce tagging must remain intact across publishing and remixing. Validate aspect ratios and image rendering in feed, detail, profile, share and saved previews.

### 6.3 Pulse: immersive media with trustworthy controls

Review fullscreen 9:16 layout, safe-zone overlays, like/comment/share/store entry, gesture navigation, video lifecycle, mute/play, loading, pause/resume, auto-advance, overlays and content reporting. Avoid accidental gestures, videos playing offscreen, controls over text, continuous loading storms or focus traps. Surface shop actions without turning Pulse into a wall of pop-up commerce CTAs.

### 6.4 Product detail: eBay-level substance, beautiful composition

A canonical item detail must balance emotional product imagery with transaction truth. Optimize gallery hero size, thumbnails, zoom, count/index, image transitions, summary/title, metadata, seller block, condition, provenance/authenticity claims, availability, pricing, total cost visibility, delivery/returns, watch/list/offer CTA hierarchy, recommendations and legal/support information. Use fixed-price, auction and Co-Own **mode-specific** detail panels with shared components only where semantics actually match. CTA state must reflect backend availability, user permissions and pending transactions.

For auctions show current bid, minimum next bid or bid rules, bidder status, time left (server authoritative), reserve semantics where supported, fee/shipping implications, outbid/winning/ended/extended states and reasoned errors. Never imply a bid is accepted before server confirmation. Handle races, latency, background/foreground time corrections and navigation.

For offers show clear buyer/seller terms, expiry, counters, accepted status, and distinction between agreement and completed purchase. Render correct user-specific state after refresh or on another device.

### 6.5 Co-Own: clarity, economic truth, and trust

Treat Co-Own as a separate high-risk domain, not a stylistic variation on a listing. Audit market feed hierarchy, featured horizontal rail/swipe behavior, position access and discoverability, available allocation, fractions/units, issue price, fees, ownership/legal rights, settlement, liquidity/exit constraints, fulfillment/underlying item status, issuer identity, allocation validity, balances and disclosures. Add a coherent detail flow that is only as capable as the verified backend. Do not manufacture market prices, returns, secondary liquidity, regulatory approval or custody assurances. If features imply fractional investment/security or require legal classification, flag for professional regulatory/legal review prior to release. Make high-risk/uncertain states visually unmistakable.

### 6.6 Messaging: social polish plus transactional context

Audit inbox modes (normal chats, offers, requests, group conversations if truly supported), long message virtualization, sticky headers, timestamps, composer and keyboard inset, send/retry, attachments, unread/read/failed, gesture-back, product context cards, offer context/status, alerts and conversation safety. Optimize dense but legible rows and conversation spacing. Do not display fake typing/read receipts or states unsupported by services.

### 6.7 Profiles, settings, saved, identity

Unify public vs self profiles, cover/avatar treatments, shop/social identity, verified status, social counts, bio/actions, editable fields, settings hierarchy, saved closet/collections (including actual grid composition), privacy and safety. Learn from the provided Depop/Instagram/Pinterest examples without duplicating them. Settings and forms deserve the same precise spacing, typography, icon rhythm and input ergonomics as the hero marketplace routes.

### 6.8 Seller studio and creation

Define a reliable draft-first workflow. Build a premium creator experience including ordered media, crop, composition, text overlays, layers, snapping, undo/redo, templates and 9:16 export where in product scope. Verify consistency between authoring canvas and final exported pixel output, including text wraps, safe areas, colour/font fidelity and attribution. Evaluate `@shopify/react-native-skia` for rendering/canvas workloads **only if warranted**; select alternatives with evidence when simpler. Measure export quality and device memory. Ensure saved drafts, edit/resume and failed upload recovery work through real persistence.

### 6.9 Checkout, seller operations and trust

Transactional information architecture must clearly expose total due, tax/shipping/fees when available, payment method and security, shipping address, outcome, receipt, order state and follow-up. Transactions must reflect durable backend events. Do not confuse optimistically updated UI with successful settlement. Map statuses to server truth with cancellation/refund exceptions and robust retry/reconciliation.

## 7. FRONTEND IMPLEMENTATION / LIBRARY & RENDERING RESEARCH

Audit runtime, React Native/Expo versions, New Architecture/Fabric/Hermes status, navigation, JS ↔ UI threading, screen mount behavior, native dependency versions, fonts, icons, images/videos, design token architecture, accessibility semantics, animation patterns, TypeScript quality, reusable components, state/query cache and error boundaries. Decide what to retain, upgrade, replace or remove.

Specifically evaluate:

- **Virtualization/masonry:** FlashList v2 (if compatible with React Native New Architecture), version-appropriate APIs and alternative approaches; key stability, dynamic heights, media sizing, memory and ordering semantics; test on actual device. Do not assume `numColumns={2}` implies Pinterest-like masonry.
- **Gestures/motion:** Reanimated and RNGH compatibility; UI-thread performance, worklet behavior, gesture ownership, competing vertical/horizontal gestures, modal and media transitions, reduced motion.
- **Creator rendering:** Skia vs RN views/native image tools vs server rendering; raster export, font loading, alignment, GPU/memory budget, 9:16 canonical output.
- **Media:** image prefetch, progressive thumbs, cache strategy, crop/fit, EXIF orientation, image format, responsive resolution, upload and compression, video poster, playback lifecycle and memory pressure.
- **Navigation:** expo-router or React Navigation version, route ownership, safe areas, nested navigation, deep links, back stack, transition consistency, shared components.
- **Forms:** keyboard-aware layout, focus/next/submit, autofill, validation, pickers, bottom sheets, error summaries and persist/resume.
- **Design system:** semantic tokens, shared primitives, component variants, declarative states, theme boundaries, screens consuming tokens rather than standalone arbitrary styles.
- **Device profiling:** RN/Android/iOS measurement in release-like builds; JS/UI FPS, image memory, startup, time-to-interactive, list blank space, jank, expensive rerenders, leak checks and network waterfalls.

Recommend packages only after confirming necessity, maintenance, bundle/build cost, native compatibility, accessibility, security, long-term maintenance and *measured* value. Reject cargo-cult upgrades and avoid forcing Skia into normal lists/forms or rewriting Expo solely because other large companies have custom native stacks.

## 8. UI ↔ BACKEND TRUTH CONTRACT

A flagship UI is not a deceptive façade. For every feature touched, map UI state to query/mutation hooks, API endpoints, authorization rules, canonical entity states, idempotency strategy, loading state, error codes, stale-data handling and recovery. Use actual data schemas; do not invent a backend.

Especially verify product availability; active vs sold/reserved state; auction timing/bid acceptance; payment/wallet balances; offer expiry; Co-Own share/position constraints; comments/likes/save synchronization; published media state; unread/message delivery; seller verification; refund/dispute states. Where implementation is missing, either build within authorized scope and test it, or surface an explicit **backend blocker**, ensuring the UI does not promise unsupported functionality.

Guard against double tap/duplicate request, time-of-check/time-of-use conflicts, stale optimistic cache, cross-account leaks, private seller/user state exposure, navigation to deleted items, mid-flow auth expiry and interrupted payment/network operations. UI copy must accurately reflect service guarantees, not aspirational product copy.

## 9. QUALITY RUBRIC — BASELINE, PER SCREEN AND AFTER EACH UPGRADE

Score each screen and each major journey 0–100 using this weighted rubric (document evidence and confidence):

| Dimension | Weight |
|---|---:|
| Layout, composition, hierarchy, aesthetics and original identity | 18 |
| Component geometry, typography, iconography, spacing and states | 15 |
| Interaction depth, navigation and genuine functional completeness | 18 |
| Media presentation and content-aware composition | 10 |
| Trust, trading clarity and backend-facing state truth | 12 |
| Accessibility, responsive adaptability and inclusive UX | 10 |
| Runtime performance, motion quality and stability | 10 |
| Consistency, maintainability and design-system enforcement | 7 |
| **Total** | **100** |

**Scoring policy:** no unexplained round numbers; substantiate using screenshot/route/code/test findings. A high overall score must not conceal a catastrophic checkout, Co-Own or accessibility defect. Score actual shipped screens, not design concepts. Tag evidence quality `measured / visually verified / code verified / inferred / unknown`. If not independently measurable, use a provisional score range and explain uncertainty. Target 90+ only after repeatable validation, not by assertion; use strict no-P0/no-P1 release blockers.

Prioritize with a transparent risk-reach-impact-confidence-effort method, while treating accessibility/security/trading-state failures as mandatory blockers regardless of aesthetic priority. Quantify reduction in component duplication and consistency problems where possible.

## 10. IMPLEMENTATION ROADMAP — MAKE REAL CHANGES IN CONTROLLED SLICES

### Phase 0 — Grounding and baseline (no blind edits)

Validate the repository/branch SHA, tooling, build health, current screenshots, navigation graph, dependency versions, feature matrix, tests and baseline visual/interaction scores. Identify major discrepancies against provided screenshots and user goals. Catalogue existing design tokens, repeated components and fragmented patterns. Document blocking environment constraints.

### Phase 1 — Competition and design-system decisions

Complete feature/pattern evidence matrix. Establish **Thryftverse design language**: colour roles, typography, spacing steps, radii/borders, icon system, elevation/surfaces, image/thumbnail treatments, state cues, motion principles, semantic components and examples. Specify min/max responsive behavior and accessibility constraints. Use representative **before/after native screen compositions** to prove design choices.

### Phase 2 — Highest-impact shared primitives

Upgrade headers, nav shell, content containers, listing cards, media rails, pills/chips, section headers, inputs, buttons, bottom sheets, badges, status labels, toast/banner, skeleton, blank/empty/error states and icons. Each shared primitive must expose typed variants, dimensions, semantics and testable interactive states. Avoid a mega-component or blanket UI uniformity that erases distinct modes.

### Phase 3 — Flagship experience routes

Deliver real, testable route upgrades, prioritized by actual current deficits: Discover true masonry and exploration → Looks and media details → Pulse → standard product/auction/Co-Own modes → publish/editor → inbox and offers → profile/saved/settings → checkout and seller routes. Change order if audit evidence proves a more urgent blocker. Each route must reach functional + screenshot sign-off before claiming 'done'.

### Phase 4 — Frontend/backend consistency and edges

Fix visible mutation races, disabled/expired states, tab/deep link return behavior, auth/permitted action states, persistence, error handling, stale content, checkout and auction feedback, uploader recovery and telemetry. Keep domain changes separate and explicitly tested where high risk.

### Phase 5 — Native profiling, accessibility and sign-off

Measure release-like builds, perf regressions, gesture behavior, large text, VoiceOver/TalkBack, compact screens, network degradation, screen recording evidence and before/after comparison. Iterate until quality gates pass or all remaining failures are enumerated with severity and ownership.

**Agent autonomy rule:** You may research, propose, implement, test and iterate within the authorized app scope. Do not stop after creating documents or single-screen mockups. Nevertheless, do not silently make irreversible payment, legal, auth, infrastructure, data migration or policy changes; document and request explicit approval for such changes.

## 11. REQUIRED EVIDENCE AND VISUAL QA PROCEDURE

For every changed route or primitive:

1. Record **baseline screenshot** at the same device dimensions and state as the later comparison, and the relevant supplied competitor/reference material.
2. Describe precise layout and interaction problems, not adjectives alone. Example: `32px CTA shadow overlaps safe-area surface`, `image thumbnail crop changes during load`, `bid badge is not visually distinct from seller promotional badge`.
3. Implement change directly in the React Native repo and run lint/type/tests/build as applicable.
4. Capture **after screenshot** and interaction walkthrough on physical/emulated iOS/Android as supported. Review overlays, scroll, selected state, keyboard, landscape/large text where applicable.
5. Compare geometry, density, hierarchy, type, images and routes at matching viewport sizes; use visual diff tools **plus human design judgment**, not raw pixel matching between different brands.
6. Repeat at least one refinement pass for flagship/high-impact routes and each time automated or visual evidence reveals defects.
7. Test loading/empty/error/slow-network and a representative live-data state for each route.
8. Link the changed code and actual evidence. Do not use a hand-authored HTML preview as evidence of native app correctness.

**No fake validation:** Clearly distinguish run/passed, attempted/failed, not run, unavailable and externally blocked. Never create pretend passing test logs, screenshots, performance measurements or fabricated references.

### Example acceptance checks (refine from repo/domain requirements)

- Discover grid contains genuinely varied card heights without undesired collisions, reflow jumps or loss of scroll position; supports realistic datasets and accessible item entry.
- Shared navigation maintains correct selection, header, scroll and screen-reader state throughout nested route/modal returns.
- All primary actions have reliable, backend-verified state transitions and helpful user-visible failures.
- Product hero retains image proportion and visual consistency through loading, zoom, CTA activation and back navigation.
- Creator media exports correctly at canonical 9:16 with overlays, credits and safe zones in the final file, not only its preview.
- Messaging remains usable with keyboard open, long history, image attachments, send failure and incoming offers.
- Auction and Co-Own states are explicit, unambiguous and grounded in validated service data.
- Dynamic text and device size changes do not overlap important buttons, clip prices or hide disclaimers.
- Motion obeys reduced-motion preferences; touch accessibility and semantic labels are verified.
- Performance thresholds are established on named device/build combinations, measured *before* and *after*, and regressions are treated as defects. Aim for fluid 60Hz scrolling on supported baseline devices where feasible, but never fabricate observed FPS.

## 12. OUTPUT ARTIFACTS — REQUIRED REPORTS AND CODE EVIDENCE

Create an organized report folder within the repository, for example:

```
docs/flagship-uiux-2026/
  00_EXECUTIVE_GAP_AND_DEPLOYMENT_SUMMARY.md
  01_REPO_ROUTE_SCREEN_AND_COMPONENT_INVENTORY.md
  02_2026_COMPETITOR_RESEARCH_WITH_SOURCES.md
  03_REFERENCE_PATTERN_TO_THRYFTVERSE_MATRIX.md
  04_VISUAL_AUDIT_SCREEN_BY_SCREEN.md
  05_FOUNDATIONS_DESIGN_TOKENS_AND_COMPONENT_SPEC.md
  06_UX_JOURNEY_GESTURE_AND_STATE_CONTRACTS.md
  07_DISCOVER_LOOKS_PULSE_RECONSTRUCTION.md
  08_PRODUCT_AUCTION_AND_COOWN_DETAIL_UX.md
  09_SELL_CREATOR_AND_CANONICAL_MEDIA.md
  10_INBOX_PROFILE_SAVED_SETTINGS_CHECKOUT.md
  11_ACCESSIBILITY_AND_RESPONSIVE_AUDIT.md
  12_NATIVE_PERFORMANCE_AND_DEPENDENCY_DECISIONS.md
  13_UI_BACKEND_TRUTH_AND_ERROR_STATE_MATRIX.md
  14_IMPLEMENTATION_PLAN_PHASES_DEPENDENCIES.md
  15_VISUAL_REGRESSION_AND_TEST_ACCEPTANCE_MATRIX.md
  16_BEFORE_AFTER_EVIDENCE_AND_SCREENSHOT_INDEX.md
  17_COMPLETED_CHANGES_COMMITS_AND_OPEN_ISSUES.md
  18_FINAL_SCORECARD_AND_RELEASE_GATE.md
  evidence/
    baseline/       # true application captures only
    after/          # same viewport/state where possible
    recordings/     # if available and appropriate
    diagnostics/    # perf, accessibility, tests, traces
```

Do not create empty or boilerplate documents to satisfy a list. Include exact repo paths, screen IDs, sources, screenshots, measured findings, implementation notes and regression status. In addition to docs, **the actual deliverable is improved source code**, accompanied by tests and reproducible build instructions.

### Per-issue record — mandatory precision

```
ID:
Department / user journey:
Route / component / source files:
Severity: P0 blocker / P1 major / P2 significant / P3 polish
Observed behavior and reproduction:
Reference / evidence URL + date:
Visual discrepancy (dimensions, hierarchy, shape, typography, colour, icon, media):
Interaction discrepancy (gesture, navigation, feedback, state):
Accessibility / responsiveness / backend truth impact:
Root cause verified vs hypothesis:
Recommended original Thryftverse design/behavior:
Proposed code changes / contracts / library decision:
Acceptance criteria and negative cases:
Baseline capture / final capture / test evidence:
Status: unstarted / in progress / implemented unverified / verified / blocked
Residual risk:
```

### Expected progress report every implementation batch

Include exact commits, changed screens/components, what the user will visually notice, what actually works, what was tested on which device/build, measured improvement, failures and next highest-leverage work. Show evidence of *visible elevation*, not simply number of edited lines. A batch that introduces no visible design improvement must explain its structural necessity and lead to a subsequent visible milestone.

## 13. BLOCKERS, TRADEOFFS AND QUALITY DISCIPLINE

- Preserve business rules. Co-Own, investment-like ownership, bids and financial operations require truthful contracts and appropriate legal checks.
- Preserve original design ownership; use other products as pattern and quality references, do not reproduce their branding, copyrighted media or proprietary iconography.
- Avoid adding large libraries to solve trivial spacing problems. Avoid choosing a technology because a competitor is assumed to use it. Evaluate on actual use case.
- Do not over-index on a single glamorous media screen while leaving profile, support, checkout, settings and empty states visibly unfinished.
- No fake social proof, fake reviews, fake sales volume, phantom liquidity, misleading seller badges, forced dark patterns or manipulative urgency.
- No fake 'working' buttons, unsupported animations, data-only demos or test doubles silently shown as real production functions.
- Protect against regressions: type checks, lint, unit/component/integration/E2E checks appropriate to the repo, and visual review for affected routes.
- Maintain contrast, legibility and usability, even if competitor references use very tiny caption styles.
- Never label something **production ready / flagship quality / 100% complete** without measured evidence and verification. Surface unknowns honestly.

## 14. EXIT GATES: WHAT 'FINISHED' MEANS

The mission may be described as complete only when:

**Coverage:** 100% of discovered in-scope routes and relevant states are inventoried; all key end-to-end buyer, seller, creator, message and trading journeys have explicit validation results; every P0/P1 issue has been resolved or release explicitly blocked (not silently waived).

**Design:** One coherent native design language is applied consistently; every major department has clear original composition, polished imagery and typography, purposeful gestures, proper state transitions and no obvious prototype/stock-template feel. Reference comparison evidence exists for representative screens and high-impact routes. Screen score target ≥90/100 is substantiated and remaining gaps explained, not assumed.

**Functional truth:** Buttons and transactional claims correspond to real actions; no counterfeit backend status; navigation and error paths work; Co-Own/auction/payment risks and unsupported flows are prominently disclosed.

**Engineering:** Required build/test checks pass; representative native device visual checks pass or have explicit blockers; accessibility and performance evidence is recorded; shared primitives are reusable; no severe newly introduced regressions; release risks are listed.

**Outputs:** Code changes, test diffs, source-cited research, screen-by-screen matrix, before/after evidence, measured scorecard, commits and a precise residual backlog are available. A purely textual report is **not** completion.

---

## 15. YOUR FIRST RESPONSE AND EXECUTION COMMAND

**Begin now.** Do not ask me to repeat the broad objective. First verify the active checkout and application architecture. Then show:

1. Current repo branch and HEAD SHA; whether native app/device/browser/screenshot tooling is available.
2. Screen/route inventory count and top severe deficiencies already verified from the source and/or running app.
3. The competitor research and screenshot-capture strategy with current first-party sources.
4. The first three implementation slices with precise routes, components, intended visible uplift, backend constraints and acceptance criteria.
5. Which checks you will run and how you will report confidence.

Proceed directly through research → baseline audit → design system → real React Native implementation → screenshots/functional tests → refinement. **Do not stop at the plan, do not substitute HTML previews, do not inflate completeness and do not claim a screen is flagship until real device evidence supports it.**
