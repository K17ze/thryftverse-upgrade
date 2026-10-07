# Wave 37 — Craft & Psychology of Flagship Ecommerce UX (cross-cutting research)

- **Date of research:** 2026-10-07 (UTC)
- **Scope:** perceived performance, motion, typography-for-commerce, trust/conversion, accessibility 2025–26, states, microcopy, anti-AI discourse, information density.
- **Method:** live web research (below) + repo grounding against `web/src/**`. No source edited.
- **Posture note:** ThryftVerse is already unusually mature here (shape-matched masonry skeleton, motion token system, `tnum` price grammar, WCAG 2.2 AA CI gate on axe-core 4.14, anti-pattern detectors). Most findings are *residual* craft gaps and new 2025–26 evidence that sharpens existing rules — not foundational fixes.

---

## 1. Sources table

| # | URL | Publisher / Author | Pub. date | Accessed | Type |
|---|-----|--------------------|-----------|----------|------|
| S1 | https://www.nngroup.com/articles/skeleton-screens/ | Nielsen Norman Group (Katie Sherwin) | evergreen, rev. 2024 | 2026-10-07 | UX research guidance |
| S2 | https://dl.acm.org/doi/10.1145/3735593 | ACM Proc. HCI — "Fake it 'til you load it: False Front pages" | 2025 | 2026-10-07 | Peer-reviewed study (N=72,96) |
| S3 | https://www.nngroup.com/articles/progress-indicators/ | NN/g | 2014, maintained | 2026-10-07 | UX research guidance |
| S4 | https://web.dev/explore/how-to-optimize-inp | web.dev / Chrome | maintained 2025 | 2026-10-07 | Platform docs |
| S5 | https://web.dev/blog/inp-cwv-launch | web.dev (Rick Viscomi) | 2024-03 | 2026-10-07 | Platform announcement |
| S6 | https://kurtextrem.de/preview/improve-inp-vt | Jacob "Kurt" Groß (Framer) — INP series pt.3 | 2024–25 | 2026-10-07 | Practitioner research w/ RUM data |
| S7 | https://www.css-scroll-driven.com/animation-performance-profiling-optimization/core-web-vitals-scroll-view-transitions/view-transitions-inp-impact/ | css-scroll-driven.com (Bramus) | 2025 | 2026-10-07 | Engineering guide |
| S8 | https://www.bram.us/2025/02/07/view-transitions-applied-more-performant-view-transition-group-animations/ | Bram.us | 2025-02-07 | 2026-10-07 | Engineering deep-dive |
| S9 | https://developer.chrome.com/blog/view-transitions-in-2025 | Chrome for Developers | 2025 | 2026-10-07 | Platform status (Interop 2025, FF144) |
| S10 | https://developer.chrome.com/docs/web-platform/view-transitions/cross-document | Chrome for Developers | maintained | 2026-10-07 | Platform docs |
| S11 | https://m3.material.io/styles/motion/easing-and-duration/tokens-specs | Material Design 3 | Expressive era, 2025 | 2026-10-07 | Design-system spec |
| S12 | https://m3.material.io/blog/m3-expressive-motion-theming | Material Design | 2025 | 2026-10-07 | Design-system announcement (spring physics) |
| S13 | https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion | MDN | maintained | 2026-10-07 | Reference |
| S14 | https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions | W3C WAI — WCAG 2.3.3 | WCAG 2.2 | 2026-10-07 | Standard / understanding doc |
| S15 | https://accessscan.app/guides/reduced-motion-accessibility | AccessScan | 2025 | 2026-10-07 | Practitioner guide |
| S16 | https://csswizardry.com/2023/09/the-ultimate-lqip-lcp-technique/ | CSS Wizardry (Harry Roberts) | 2023-09 | 2026-10-07 | Perf engineering research |
| S17 | https://www.mux.com/blog/blurry-image-placeholders-on-the-web | Mux | 2023 | 2026-10-07 | Engineering survey (LQIP/BlurHash/ThumbHash) |
| S18 | https://github.com/transitive-bullshit/lqip-modern | lqip-modern repo | maintained | 2026-10-07 | Tooling + size benchmarks |
| S19 | https://www.smashingmagazine.com/2016/11/true-lies-of-optimistic-user-interfaces/ | Smashing Magazine | 2016 (canon) | 2026-10-07 | UX engineering essay (Miller 1968 thresholds) |
| S20 | https://allahabadi.dev/frontend-system-design/state-data/optimistic-ui/ | Frontend Master (allahabadi.dev) | 2025 | 2026-10-07 | Measured optimistic-UI study (400 trials) |
| S21 | https://baymard.com/research/checkout-usability | Baymard Institute | benchmark current 2025–26 | 2026-10-07 | Benchmark (344 sites, 110+ guidelines) |
| S22 | https://baymard.com/learn/ux-statistics | Baymard Institute | updated 2025 | 2026-10-07 | Quantitative research digest |
| S23 | https://baymard.com/research-articles/product-page-price-discounts | Baymard Institute | 2025 update | 2026-10-07 | PDP research article |
| S24 | https://baymard.com/research-articles/footer-needs-return-shipping-links | Baymard Institute | updated 2025 | 2026-10-07 | Research article |
| S25 | https://baymard.com/research-articles/current-state-ecommerce-product-page-ux | Baymard Institute | 2026 | 2026-10-07 | PDP benchmark article |
| S26 | https://baymard.com/research-articles/number-of-items-loaded-by-default | Baymard Institute | updated 2025 | 2026-10-07 | Product-list research |
| S27 | https://www.statista.com/statistics/1228452/reasons-for-abandonments-during-checkout-united-states/ | Statista (Baymard survey) | 2025-05 | 2026-10-07 | Survey data |
| S28 | https://link.springer.com/article/10.1007/s10603-025-09607-z | Journal of Consumer Policy (Springer) | 2025 | 2026-10-07 | Peer-reviewed (Omnibus price effect, N=500) |
| S29 | https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ%3AC%3A2021%3A526%3AFULL | EU Official Journal — Omnibus/PID guidance | 2021 (in force) | 2026-10-07 | Regulation/guidance |
| S30 | https://www.taylorwessing.com/en/insights-and-events/insights/2025/09/european-accessibility-act-requirements-for-e-commerce-services | Taylor Wessing | 2025-09 | 2026-10-07 | Legal analysis (EAA) |
| S31 | https://www.disabilityworld.org/articles/eaa-first-year-enforcement-report/ | Disability World | 2026 | 2026-10-07 | Enforcement data (year 1 EAA) |
| S32 | https://join.contentsquare-foundation.org/hubfs/RM/2025/Ecomm%203%20pager%20English.pdf | Contentsquare Foundation | 2025 | 2026-10-07 | Audit report (250 pages, WCAG 2.2) |
| S33 | https://github.com/dequelabs/axe-core/releases | Deque axe-core | v4.14.0 rel. 2026-10-05 | 2026-10-07 | Changelog (label-content-name-mismatch default; EN 301 549 tags; 20–40% faster) |
| S34 | https://practicaltypography.com/line-length.html | Butterick's Practical Typography | maintained | 2026-10-07 | Typography canon |
| S35 | https://type.today/en/journal/numerals | type.today | maintained | 2026-10-07 | Typography canon (figure sets) |
| S36 | https://vocab.design/tabular-figures | vocab.design | 2025 | 2026-10-07 | Typography explainer |
| S37 | https://www.w3.org/WAI/ARIA/apg/patterns/grid/examples/layout-grids/ | W3C WAI APG | WCAG 2.2 era | 2026-10-07 | ARIA pattern spec |
| S38 | https://axesslab.com/making-an-ios-e-commerce-product-list-accessible-to-voiceover-and-beyond/ | Axess Lab | 2025-11 | 2026-10-07 | Screen-reader case study (ecommerce PLP) |
| S39 | https://dev.to/ohadfarkash/what-my-blind-brother-taught-me-about-making-a-shopping-search-engine-work-with-voiceover-1npe | DEV Community (Ohad Farkash) | 2025 | 2026-10-07 | VoiceOver field report (shopping SE) |
| S40 | https://www.shopify.com/blog/no-results-found | Shopify | 2026 | 2026-10-07 | Commerce UX guidance |
| S41 | https://www.btng.studio/articles/top-ecommerce-search-ux-strategies-for-enhanced-user-experience/ | BTNG.studio | 2025 | 2026-10-07 | Search UX benchmarks (zero-result rates) |
| S42 | https://www.setproduct.com/blog/empty-state-ui-design | Setproduct | 2025 | 2026-10-07 | Empty-state taxonomy |
| S43 | https://www.ics-digital.com/blog/vinted-depop-tone-of-voice | ICS-digital | 2024–25 | 2026-10-07 | Tone-of-voice comparative study |
| S44 | https://hotxopi.com/portfolio-2/ux-writing-case-study-vinted | HotXopi | 2025 | 2026-10-07 | UX-writing audit of Vinted |
| S45 | https://www.developersdigest.tech/blog/ai-design-slop-and-how-to-spot-it | Developers Digest (on Adrian Krebs' 1,590-page study) | 2025 | 2026-10-07 | Measured slop-pattern analysis |
| S46 | https://pols.dev/slop.md | pols.dev — "anti-slop design law" | 2025–26 | 2026-10-07 | Practitioner rule-set |
| S47 | https://prg.sh/ramblings/Why-Your-AI-Keeps-Building-the-Same-Purple-Gradient-Website | prg.sh | 2025 | 2026-10-07 | Discourse analysis (incl. Wathan indigo apology, Aug 2025) |
| S48 | https://blog.bunnyhoneyclub.com/posts/the-taste-skill-md-system-enforcing-design-rules-with-ai | Bunny Honey Club | 2025 | 2026-10-07 | "taste-skill" method writeup |
| S49 | https://github.com/Ferousco-dev/anti-slop-design | anti-slop-design skill | 2025–26 | 2026-10-07 | Tooling (consensus slop list) |
| S50 | https://dl.acm.org/doi/10.1145/3232078.3232086 | ACM — "The effect of skeleton screens" | 2018 | 2026-10-07 | Peer-reviewed (perceived speed vs spinners) |
| S51 | https://www.thecodeguy.co.uk/blog/it-looks-like-a-developer-built-a-saas | The Code Guy | 2025 | 2026-10-07 | "Bootstrap uncanny valley" essay |

---

## 2. Findings

Legend — severity: **HIGH** (conversion/accessibility/legal risk or flagship-tell today), **MEDIUM** (measurable craft gap), **LOW** (refinement). Each: WHAT the evidence says → WHY → WHERE ThryftVerse stands/diverges → acceptance criterion.

### A. Perceived performance

**F1 — View-transition callbacks are charged to INP; the freeze must be measured. — MEDIUM**
- **WHAT:** `document.startViewTransition(update)` runs snapshot capture + the update callback on the main thread *inside the triggering interaction*; every ms of the callback extends the "freeze period" in which nothing paints, and that latency is reported as the interaction's INP. Worst offenders: awaiting network inside the callback, and expensive DOM updates. Framer's RUM data confirmed this in production. (S6, S7, S8)
- **WHY:** INP ≤ 200 ms at p75 is the Core Web Vitals bar (S4, S5). A crossfade that *looks* like it improves perceived speed can simultaneously degrade the metric that ranks the site.
- **WHERE ThryftVerse diverges:** `web/src/lib/transitions.ts:47–70` deliberately awaits `afterTwoFrames()` inside the callback so App Router can commit — the right workaround (the alternative is snapshotting the departing page), and it's capped at 150 ms. But there is **no instrumentation**: `updateCallbackDone`/`ready` promise timings are unmeasured, so a slow route commit silently inflates INP on the 8 opted-in nav sites.
- **Acceptance:** `lib/vitals.ts` (or equivalent RUM seam) records `updateCallbackDone → ready` freeze per opted-in navigation; p75 freeze < 50 ms, p95 < 150 ms; any route whose commit regularly exceeds ~80 ms is dropped from the opt-in list or warmed (prefetch) before transition.

**F2 — The skeleton shimmer animates `background-position` → per-frame main-thread paint during load. — MEDIUM**
- **WHAT:** `background-position` is not compositor-accelerated; animating it repaints the element every frame. Compositor-friendly alternatives animate `transform` on a pseudo-element carrying the sheen. (S8 for the property rule; general compositor guidance S4.)
- **WHY:** A feed skeleton of ~18 tiles × the shimmer's full duration is continuous paint work running *concurrently with* the network/parse work it masks — on low-end devices the placebo can cost real load time.
- **WHERE ThryftVerse diverges:** `web/src/app/globals.css:653–670` — `.skeleton` animates `background-position` over 1.6 s infinite. Every skeleton site (259 files reference `Skeleton`) pays this.
- **Acceptance:** shimmer refactored to a `translateX` pseudo-element (or `background` on a transformed layer); a Chrome performance trace during skeleton display shows paint events attributable to `.skeleton` ≈ 0 (composite-only). Keep `prefers-reduced-motion` squash (already present at :672–675).

**F3 — Skeleton grammar is strong at the feed, uneven elsewhere. — LOW–MEDIUM**
- **WHAT:** NN/g: skeletons work because the wireframe *pre-figures the landed layout* — it must match final geometry or the swap itself becomes a jarring re-flow; they suit waits < 10 s, spinners suit isolated modules, progress bars > 10 s. (S1, S3) A 2025 ACM study (N=168 total) found realistic "false-front" placeholders beat skeletons on perceived speed and task completion (S2); a 2025 wait-perception study found skeletons produced the best speed perception of six techniques at fixed 5 s (S50-adjacent, plus Brazilian study: 48% rated skeleton "fast" vs 52.4% rating blank "slow" at identical latency).
- **WHY:** The mechanism is shape-matching: the user's eyes pre-commit to layout. Generic grey bars that don't match the landed grid cause a visible reflow that reads as *slow*, not *loading*.
- **WHERE ThryftVerse stands/diverges:** `web/src/components/ui/Skeleton.tsx:44–93` (`MasonrySkeleton`) is exemplary — seeded deterministic ratios from the real ratio band, shortest-column slotting mirroring the real distributor, metadata-block proportions. But many secondary surfaces hand-draw bars (`h-3.5 w-[82%]` patterns across ~250 files, e.g. `checkout/CheckoutStates.tsx`, `wallet/HistoryView.tsx`) whose geometry may not track the landed layout.
- **Acceptance:** audit the 10 highest-traffic loading surfaces: skeleton bounding boxes within ~±15% of landed layout; no skeleton for waits that are routinely > 10 s (those get determinate progress or staged copy per NN/g). Already satisfied for the feed.

**F4 — LQIP plumbing exists; coverage has small leaks. — LOW**
- **WHAT:** Blur-up/dominant-colour placeholders keep the page looking complete from first paint; don't upscale LQIP expecting LCP credit (Chrome's rules deliberately deny it); a ~16 px WebP LQIP is ~150–350 B — cheaper than BlurHash client decode for a handful of images. (S16, S17, S18)
- **WHERE ThryftVerse diverges:** `AppImage.tsx:148` honours `blurDataURL` (served as `media.lqip`, contract at `lib/contracts/domain.ts:30`) and correctly skips shimmer when a blur exists (:99–101). Leak: the hover alt-image in `ProductTile.tsx:153–165` renders a second `AppImage` **without** `blurDataURL` even though `altMedia` may carry `lqip` — first-hover can flash the grey box that the cover avoids.
- **Acceptance:** every `AppImage` fed by a media record with `lqip` receives it (incl. alt/hover frames and gallery thumbs); zero feed tiles render the flat `bg-surface-alt` box for an lqip-bearing asset.

### B. Motion design

**F5 — Duration/easing bands align with 2025 specs; M3 has moved to springs (web caveat). — LOW**
- **WHAT:** M3 Expressive moved component motion to a *spring-physics* system; the easing/duration token set (short 50–200 ms, medium 250–400 ms) is retained for transitions and un-migrated products (S11, S12). ThryftVerse's bands (`lib/motion/tokens.ts:30–49`: 80–600 ms with tier caps) sit inside these envelopes; the easing-direction rules (entries ease-out, exits ease-in, state changes ease-in-out) match.
- **WHERE ThryftVerse stands:** compliant. Watch only `duration.crawl: 600` — already gated "rare/onboarding"; add a detector comment tying it to a whitelist so it doesn't creep.
- **Acceptance:** no CSS transition on a consumer surface exceeds 400 ms outside whitelisted hero/onboarding motion (detectorable).

**F6 — Opacity-only view-transition grammar is the correct restraint — and also the fast path. — AFFIRM**
- **WHAT:** Two independent reasons converge: (a) anti-slop/craft consensus — never gate content behind entrance animation, animate rarely and meaningfully (S46, S48); (b) performance — default `::view-transition-group` keyframes always include `width`/`height`, which forces main-thread animation (S8). ThryftVerse animates opacity on the root snapshot only (`globals.css:1066–1080`, `transitions.ts` doc-block) — no geometry, so neither hazard applies. No change.

**F7 — The reduced-motion squash is broader than the standard requires (opacity fades are safe). — LOW**
- **WHAT:** WCAG 2.3.3 targets *motion* animation — transforms, large translations, parallax, scroll-linked effects; a subtle ≤150 ms opacity fade is not a vestibular trigger and may be retained (S14, S15). W3C technique C39 sanctions the media-query gate ThryftVerse uses.
- **WHERE ThryftVerse diverges:** `globals.css:679–686` collapses *all* animation/transition duration to 0.01 ms, including pure-opacity fades — safe but slightly blunt; vestibular users lose the fade smoothing with no benefit.
- **Acceptance (optional refinement):** scope the global squash to transform/scroll-driven motion and keep opacity-only transitions ≤150 ms under `prefers-reduced-motion`. Either direction is defensible; current behaviour is compliant.

### C. Typography for commerce

**F8 — Figure grammar is flagship already (`tnum` + `lnum`); enforce on every price-like surface. — AFFIRM / LOW**
- **WHAT:** Tabular lining figures for prices/counts — digits stack, changing values don't twitch layout (S35, S36); lining figures for data emphasis, oldstyle only in prose (S34).
- **WHERE ThryftVerse stands:** `.tnum` = `"tnum" 1, "lnum" 1` (`globals.css:622–638`), applied across tiles, PDP hero, offers, wallet, countdowns (~100+ sites verified). Residual: audit stragglers — any `formatPrice(...)`/`formatCount(...)` render without `tnum` is a detectorable defect.
- **Acceptance:** anti-pattern check: a `formatPrice(` call inside JSX whose element lacks `tnum`/`tabular-nums` in the same or an ancestor line — 0 hits.

**F9 — Measure/clamp rules for dense grids — compliant, keep the budget explicit. — AFFIRM**
- **WHAT:** 45–75 cpl for continuous text; tighter for metadata columns (S34); end-truncation (never mid-ellipsis) for titles.
- **WHERE ThryftVerse stands:** `max-w-copy` token for prose (e.g. `EmptyState.tsx:30`, `ErrorFallback.tsx:20`), `clamp-1` on tile brand/title and PDP facts (`TileMetadata.tsx:85,102`; `PdpPriceBlock.tsx:120`). Compliant.

### D. Trust & conversion (Baymard + regulation)

**F10 — "Was"-price anchoring must carry Omnibus semantics for EU sellers. — MEDIUM (legal)**
- **WHAT:** EU Omnibus Directive Art. 6a: any announced *price reduction* must reference the **lowest price in the prior ≥30 days** — not RRP, not a fabricated anchor (S29). A 2025 pre-registered experiment (N=500) found honest prior-price display *reduces* purchase intent — i.e., inflated anchors were doing real work, which is exactly why the law exists (S28). Baymard's PDP discount pitfalls: keep discount adjacent to price, highlight % or amount off, don't repeat promos down the page (18%+ of sites fail one) (S23).
- **WHERE ThryftVerse stands/diverges:** presentation is right — adjacent struck `Was` + computed `% off` (`PdpPriceBlock.tsx:56–70`, `TileMetadata.tsx:105–119`), `sr-only` "Was" for SR users, gated on `originalPrice > price` (no fabricated anchors). **Gap:** nothing in the contract (`domain.ts`) defines `originalPrice` as "lowest prior price in 30 days." If it can carry a seller-set RRP or an older high-water mark, P2P is exempt-ish but *trader* sellers on EU marketplaces are exposed.
- **Acceptance:** contract documents `originalPrice` semantics as seller's prior ask; for trader/EU-scope rows it is the 30-day low (backend-owned); a comment in `domain.ts` + seller-side hint text records the rule.

**F11 — All-in pricing, shipping, returns on the PDP — ahead of benchmark; close the null-returns fallback. — LOW–MEDIUM**
- **WHAT:** 40% of checkout abandonments: extra costs too high (S22, S27); 43% of sites don't show shipping cost on the PDP though 64% of users look there; 13% abandon over return policy, 44% of sites don't show it (S22, S24); PDP benchmark: only 48% of sites reach "decent" (S25).
- **WHERE ThryftVerse stands/diverges:** `PdpPriceBlock.tsx:73–104` decomposes item + Buyer Protection = total from contract numbers (Vinted all-in grammar); `PdpShippingInfo.tsx:37–134` shows postage cost, ETA, dispatch SLA, returns line. Strong vs the 52%-mediocre field. Residual: `returnsLine()` falls back to "Return policy confirmed at checkout" when `listing.returnPolicy` is null (:79, :85) — the deferral pattern Baymard flags as an abandonment driver; a platform default policy could make the line concrete.
- **Acceptance:** ≥95% of live listings render a concrete returns statement (window/conditions), not the checkout-deferral fallback.

**F12 — Product-list load depth & "Load more" — feed OK, results surfaces deserve the button. — LOW–MEDIUM**
- **WHAT:** Baymard: visually-driven categories perform best with 100–150 items loaded; spec-driven 50–100; "Load more" outperforms both pagination and pure infinite scroll on task-driven lists (footer access, position retention, control) (S26).
- **WHERE ThryftVerse diverges:** home feed uses an IntersectionObserver sentinel (`HomeFeed.tsx:183–194`) — defensible for social discovery grammar. Task-driven results surfaces (search/refine, category browse) inheriting infinite append risk the position-loss/footer pattern Baymard penalizes; measurementCache + router restoration mitigates position loss, but the *control* gap remains.
- **Acceptance:** results/PLP surfaces offer an explicit "Load more" (or hybrid: auto-1-page then button) with result counts; scroll restoration verified across PDP round-trip (measurementCache already addresses re-render cost).

### E. Accessibility 2025–26

**F13 — EAA is now enforced law for EU e-commerce; the statement + full-journey conformance are the remaining surface. — MEDIUM (legal)**
- **WHAT:** EAA in force since 28 Jun 2025; e-commerce explicitly in scope; first-year penalties €5k–€500k+ (Germany), transposition complete but enforcement uneven (S30, S31). Requirements: WCAG-conformant purchase journey end-to-end **plus** an accessibility statement (Art. 13(2), Annex V) with feedback/enforcement contacts. Industry reality: Contentsquare's 250-page audit found <50% compliance on every market; 84% of pages had unlabeled controls (S32).
- **WHERE ThryftVerse stands/diverges:** CI gate is ahead of industry — axe-core **4.14.0** (latest; gains `label-content-name-mismatch` default + EN 301 549 target-size tags + 20–40% faster runs, S33) with wcag22aa blocking tags + custom target-size/focus-appearance geometry probes (`scripts/a11y-gate.mjs:39–46,111–133`) + allowlist-with-reason policy + `/accessibility` page exists. Residual: verify the statement meets Annex V (conformance level, feedback mechanism, enforcement-procedure reference, date).
- **Acceptance:** `/accessibility` page contains all Annex V elements; a11y gate stays green; document EN 301 549 ↔ WCAG 2.2 mapping in the statement.

**F14 — Screen-reader feed grammar is strong; two residual reading-order/tab-stop questions. — LOW**
- **WHAT:** Field reports show the real SR failures axe can't see: silent result updates, cards reading as word-salad, modal content unreachable, infinite lists burying the user (S38, S39). APG offers `role=grid` roving-tabindex for widget-dense matrices (S37).
- **WHERE ThryftVerse stands/diverges:** already does the hard parts — generated `listingTileAlt` label shared by media-alt and stretched link (`ProductTile.tsx:126–128,197–203`), `role=list/listitem` per band with the nested-list trap documented (`MasonryGrid.tsx:116–122`), `aria-live`/`role=status` on results updates (`SearchResultsContainer.tsx:170`, `RefinedResults.tsx:295`), `aria-busy`+`role=status` on the skeleton. Residuals: (a) column-major DOM order — a screen reader walks down column 1 before column 2 while sighted users scan row-major (Pinterest shares this; acceptable but should be a recorded decision); (b) infinite feed = unbounded Tab stops per session.
- **Acceptance:** a11y note documents column-major order as intentional (matches Pinterest) OR prototype `aria-flowto`; results-count status re-announces on append (verify `sr-only` status updates, not mount-once).

### F. States (empty / loading / error)

**F15 — Empty/error states are honest but undifferentiated by *why* it's empty. — LOW–MEDIUM**
- **WHAT:** First-use, no-results, and cleared states are different jobs: no-results must echo the query, offer reset/broaden, and suggest alternatives — a dead-end zero-results page is a top conversion killer (S40, S41, S42). Search zero-result benchmark: <5% good, 10–20% typical (S41). Error copy should name what failed and what was preserved.
- **WHERE ThryftVerse diverges:** `EmptyState.tsx` is a single generic icon+title+action; callers pass copy but there's no no-results *pattern* (query echo + reset filters + alternative paths) enforced. `ErrorFallback.tsx:19–21` says "An unexpected error occurred" — accurate but anonymous; `StateGate` already carries `domain` — surface it in copy ("Couldn't load your orders — retry").
- **Acceptance:** zero-results state shows the attempted query + a reset affordance + ≥1 forward path (category link or popular searches); error states name the domain (already plumbed via StateGate); zero-result search rate instrumented toward <5%.

### G. Microcopy / voice

**F16 — Voice is already Vinted-grammar terse; hold the line on explanation. — AFFIRM / LOW**
- **WHAT:** Vinted voice = short words, present-tense statements, imperatives ("Don't wear it? Sell it!"); Depop = social plural voices (S43); audits note Vinted's own inconsistency is the failure mode, not the brevity (S44). Flagship marketplaces say "Your items" not "Here you can manage your items."
- **WHERE ThryftVerse stands:** copy samples read authored — "Nothing here yet," "You've reached the end" (`ListEnd.tsx`), "Return policy confirmed at checkout." The remaining risk is *verbose error/empty copy* (F15) and duplicated heading text, which the `duplicate-h1-tile-title` detector already hunts (`anti-patterns.mjs:164`).
- **Acceptance:** no UI string > ~120 chars on consumer surfaces without UX-writing sign-off; zero duplicate-heading detector hits.

### H. Anti-AI / authored-vs-generated discourse 2025–26

**F17 — The slop canon is now *measured* — ThryftVerse's detector set should absorb the 2025 additions. — MEDIUM**
- **WHAT:** Krebs' Playwright audit scored 1,590 Show HN pages against 16 tells: 22% heavy-slop, 32% mild, 46% clean (S45). The consensus tells relevant to ThryftVerse surfaces: gradients on chrome, glow/colored shadows, glassmorphism, hover-lift/"hover boop" buttons, underline-fill hovers, entrance animations gating content, faint grid backgrounds, identical icon-topped cards, oversized centered footers, Inter-by-default (S45, S46, S47, S49). Adam Wathan's Aug-2025 apology for `bg-indigo-500` is the emblematic artifact (S47). The 2025–26 ecosystem response (taste-skill.md, hallmark, anti-slop skills, S48) converges on: real choices + rule files + automated gates — exactly ThryftVerse's model.
- **WHERE ThryftVerse stands/diverges:** `scripts/anti-patterns.mjs` already covers hover-lift-scale-glow (:145), tile-box-shadow (:88), backdrop-blur-chrome (:290), transition-all (:109), radius-off-vocabulary, raw-hex, aspect-off-rung, positive-tabindex, title-tooltips, aria-label mismatches, busy-without-live-region. **Detector gaps vs the 2025 canon:** (a) entrance-animation gating content (element born `opacity:0` + `animate-*` on mount — the "invisible-content trap," S46); (b) underline-fill/growing-underline hover; (c) `linear-gradient` on non-media chrome outside scrim/skeleton allowlist; (d) identical-icon-topped-card rows (harder — advisory heuristic on 3+ siblings sharing icon+title+card chrome).
- **Acceptance:** ≥3 new detectors covering (a)–(c) wired into the same gate; zero violations on flagship surfaces; (d) ships as advisory.

### I. Information density

**F18 — Density economics are consistent with research; guard the two-viewport anchors. — AFFIRM / LOW**
- **WHAT:** List vs matrix: list lowers cognitive load and aids comparison (PDP-adjacent tasks); matrix/masonry wins for browsing recall — matching ThryftVerse's masonry-discovery + list-utility split (Hong et al.; DRS case study). Whitespace between products measurably aids discrimination; 4–6 useful rows per utility viewport matches decision-load guidance (S26 + literature in search results).
- **WHERE ThryftVerse stands:** density tokens (`globals.css:1092–1112`, regular/compact/editorial), text-to-media ratio reasoning documented in `TileMetadata.tsx:66–84` — arguably ahead of published guidance. Compliant; no transfer needed beyond keeping the documented ratio test in review.

---

## 3. Prioritized transfer list (max 15)

| # | Transfer | Addresses | Effort |
|---|----------|-----------|--------|
| T1 | Instrument view-transition freeze (`updateCallbackDone`→`ready`) into `lib/vitals.ts`; drop/warm navs whose commit >80 ms | F1 | S |
| T2 | Refactor `.skeleton` shimmer to compositor `transform` pseudo-element | F2 | S |
| T3 | Document `originalPrice` = lowest-prior-30-days in `lib/contracts/domain.ts` + seller-side hint; enforce for trader sellers | F10 | S (contract doc) + M (backend) |
| T4 | Pass `lqip` to alt/hover `AppImage` in `ProductTile.tsx` and audit gallery thumbs | F4 | XS |
| T5 | Add 3 anti-slop detectors: entrance-animation-gating-content, underline-fill hover, gradient-on-chrome | F17 | S–M |
| T6 | Build the no-results *pattern* (query echo + reset + alternative path) into a shared state; instrument zero-result rate (<5%) | F15 | M |
| T7 | Verify `/accessibility` page covers EAA Annex V (conformance level, feedback, enforcement) | F13 | XS |
| T8 | Fill the platform-default returns policy so PDP never shows "confirmed at checkout" on standard listings | F11 | M (contract/backend) |
| T9 | Detector: `formatPrice(`/`formatCount(` renders without `tnum` in scope | F8 | S |
| T10 | Audit top-10 loading surfaces for silhouette fidelity (±15% rule); promote worst offenders to shape-matched skeletons | F3 | M |
| T11 | Results/PLP surfaces: explicit "Load more" control (or hybrid) + scroll-restore verification | F12 | M |
| T12 | Scope the global reduced-motion squash to motion-ful properties; keep ≤150 ms opacity fades | F7 | XS (optional) |
| T13 | Error states name the failing domain via existing `StateGate` `domain` prop | F15 | XS |
| T14 | Record the masonry column-major DOM order decision (a11y note) + ensure result-count re-announce on append | F14 | XS |
| T15 | Whitelist `duration.crawl`/600 ms+ motion to hero/onboarding surfaces (detector) | F5 | XS |

---

## 4. Affirmations (evidence matches what ThryftVerse already does — do not regress)

- Opacity-only root crossfade for view transitions: simultaneously the anti-slop answer and the main-thread-safe answer (S8, S46). `transitions.ts`, `globals.css:1059–1080`.
- `tnum`+`lnum` on all price surfaces (S35, S36).
- Deterministic shape-matched masonry skeleton with honest ratio draw (S1, S50).
- axe-core 4.14 + WCAG 2.2 AA + custom geometry probes is ahead of the EAA-era field (S31, S32, S33).
- All-in price decomposition `price + fee = total` on PDP (S22: 40% abandonment from surprise costs).
- Terse marketplace microcopy (S43, S44) + anti-pattern detector suite as the authored-vs-assembled moat (S45–S49).
- Optimistic updates confined to reversible interactions with settle-reconciliation (chat queue, likes, follows) — matches the 97–99%-success precondition and revalidate-on-settle finding (S19, S20).
