# Wave 37 — Track F report (craft & psychology: perceived perf, states, a11y, detectors)

- **Date:** 2026-10-07 · **Scope:** transitions/vitals, globals.css skeleton, anti-pattern detectors, StateGate error grammar, search no-results surfaces, MasonryBand announce, /accessibility.
- **Verification:** `eslint` clean on every touched file · `node scripts/anti-patterns.mjs` → **14/14 enforced clean, 0 violations** · render check via Playwright on :3021 (skeleton computed styles + zero-result surface + /accessibility payload — see `shots/`).
- **Note:** `tsc --noEmit` reports two pre-existing errors in `src/components/convsearch/ConvSearchClient.tsx` and `src/components/home/useHomeFeedWorkflow.ts` (missing `openToOffers`/`freeDelivery` filter fields + `openToOffers: null` vs `boolean | undefined`) — both come from in-flight contract/filter work owned by another track, not from this track's files. No touched file produces an error.

## Changes

### T1 — view-transition freeze instrumentation (F1)
- `src/lib/vitals.ts`: refactored the beacon path into a shared `sendMetric()` sink (same `feature_usage` envelope, `surface`/`route` attribution preserved). Added `recordViewTransitionFreeze(ms)` → reports metric `vt_freeze_ms` with rating bands (≤50 good / ≤150 needs-improvement / else poor, matching F1's p75<50 · p95<150). Exports `VT_FREEZE_FLAG_MS = 80`; freezes over the flag line emit a `console.warn` naming the remediation (drop from opt-in or prefetch first) — fires in every data mode so a slow route commit is caught locally before it reaches field INP.
- `src/lib/transitions.ts`: `runViewTransition` now measures `updateCallbackDone → ready` via `performance.now()` deltas and reports through `recordViewTransitionFreeze`. Promise rejections on skipped/interrupted transitions are swallowed — instrumentation can never touch the nav itself.

### T2 — skeleton shimmer off the main thread (F2)
- `src/app/globals.css`: `.skeleton` is now `position: relative; overflow: hidden; background: var(--surface-alt)` — flat fill. The sheen moved to `.skeleton::before` (`inset: 0`, `border-radius: inherit`, transparent→`--surface-raised`→transparent gradient) animated by `transform: translateX(-100% → 100%)` — composite-only, no per-frame repaint. Same 1.6s cadence on `--ease-standard`.
- Verified live: computed styles on :3021 `/browse` show `background-image: none`, `::before` `animation-name: shimmer` with an actively translating transform matrix.
- `src/components/settings/AccessibilityPrefs.tsx`: `html.reduce-motion .skeleton` selector updated to `.skeleton::before` (the animation target moved). The `prefers-reduced-motion` media-query block in globals.css was updated in kind.

### T5/F17 — three new anti-slop detectors (`scripts/anti-patterns.mjs`)
| Detector | Posture | Current count |
|---|---|---|
| `entrance-animation-gates-content` (17) | report-only | **0** — every current entrance utility use (Sheet scrim/surface, Toast, FeedItemMenu, BackToTop, RotatingSearchHint) carries overlay/chrome markers and is sanctioned |
| `underline-fill-hover` (18) | report-only | **0** — no growing-underline patterns exist; codebase's `after:`/`before:` uses are all hit-area expansion |
| `gradient-on-chrome` (19) | **enforced** | **0** — all 18 `bg-gradient-*` sites are media scrims carrying `scrim-ink`/`media-overlay-scrim` markers; inline `linear-gradient` leg exempts `mask-image` fades and skeleton files |

- (a) scans class segments (incl. template literals) for `animate-in`/`fade-in`/`sheet-enter`/`toast-enter`/`hint-in`/`slide-in-*`/`zoom-in-*` and flags only segments without chrome markers (fixed/absolute/inset/z-*/scrim/overlay/pointer-events/sr-only). Reduced-motion guard is not per-site — the global squash + AccessibilityPrefs overrides cover all these utilities; the detector hunts the pattern on content nodes. Report-only by design (heuristic can't prove a node is content).
- (b) three legs: hover/focus variants gating a pseudo (`hover:after:`), zero-size pseudo seeds (`after:scale-x-0|w-0|h-0`), and the child-element variant (`w-0` → `group-hover:w-full`). Plain `hover:underline` is deliberately not matched.
- (c) enforced — patterns are unambiguous and all current uses pass. Flags `bg-gradient-*`/`bg-linear-*`/`bg-radial`/`bg-conic` without a scrim/overlay marker in the same segment, plus `background`/`backgroundImage` inline styles containing `linear-gradient(` (skeleton-file exempt; mask-image excluded by property).

### T9 — `price-without-tnum` detector (20), report-only
Tag-stack scan (same forward parse as detectors 13/14): `formatPrice(`/`formatCount(` found in JSX text/expression gaps flags only when neither the enclosing element nor any ancestor carries a tnum marker (`.tnum`, `tabular-nums`, `text-price-*`, `text-numeric-meta`, `text-display-small`, a `tnum` boolean prop, `fontVariantNumeric`). Calls inside attribute expressions (`aria-label={formatPrice(…)}`) and non-JSX assembly (CSV builders) are structurally skipped — the count under-reports rather than guesses.
- **Current advisory count: 67 hits.** Spot-checks are real misses, not noise — dominant pattern is prices embedded in *prose* sentences (`AuctionConfirmSheet`, `AuctionEndedState`, `BidComposer`: "Your bid of {formatPrice(…)} lapsed…") where the value renders with proportional figures. Fix path for owners: wrap the value in a `tnum` span or lift it out of running copy.

### T15 — `motion-over-budget` detector (21), report-only
Flags ≥600ms motion outside `*hero*`/`*onboarding*`/`tokens.ts` paths: `duration-600`/`duration-[Nms]` classes, `transitionDuration`/`animationDuration` style props, `transition:`/`animation:` shorthand strings, and `MOTION.duration.crawl` consumption. **0 hits** — current max on consumer surfaces is `duration-500` (PulseFeed card settle, catalog-import progress fill). `HOLD_MS=600` (hold-to-confirm gesture) and `Spinner`'s 800ms class-keyframed loop are correctly out of scope.

### T6 — shared no-results pattern (F15)
- New `src/components/ui/NoResults.tsx`: the generic zero-result pattern — query echo (`No results for “{query}”`), one reset affordance, ≥1 forward-path links; EmptyState's flat-canvas grammar (resting glyph, one title, quiet actions, `role="status"`).
- `src/components/search/RefinedResults.tsx`: both empty branches now render `NoResults` — filtered-empty keeps "Clear filters" as reset and gains a "Browse all" → `/explore` forward path; catalogue-empty keeps host copy and echoes `query` when present. The rich search instance (`SearchRecovery` — did-you-mean, popular searches, stocked-category tiles, clear-filters) is unchanged and already satisfies the pattern superset; verified live on `/search?q=no-match-query` (echo + popular chips + categories + Browse all all render).
- **Adoption candidates documented for other surfaces:** `MemberResults` zero-hit, `AuctionsContentArea` empty boards, `app/saved`, `app/moodboards`, filtered order/notification lists — anywhere today rendering a bare `EmptyState` with a single action and no forward path. The `pagedOutOfRange` branch stays `EmptyState` ("Back to page 1" is already reset+path) but is a candidate for the same component for consistency.

### T7 — `/accessibility` EAA Annex V gap-fill (F13)
Already covered: conformance standard named (WCAG 2.2 AA), measures taken, known limitations, browser/device scope, feedback mechanism (support centre), review date.
Added, kept factual:
- "Partially conformant" status paragraph under "The standard we build to" — states the fifteen audited flows pass WCAG 2.2 AA in our own automated gate, names uncaptioned live streams as the honest gap, and explicitly disclaims independent certification.
- Enforcement-procedure paragraph in the contact section — Directive (EU) 2019/882 is enforced by national market-surveillance authorities handling e-commerce accessibility complaints; framed as a route that exists alongside reporting to us, not instead of it.

### T14 — reading-order record + append re-announce (F14)
- `MasonryBand.tsx`: comment block now records the a11y decision — DOM order is the feed's served ranking order (not visual column order); `grid-auto-flow: dense` resolves only visual placement. Column-major lanes (Pinterest's trade-off, used only by the decorative `MasonrySkeleton`) were rejected because they read column 1 fully before column 2 and reshuffle on every re-slot. The one accepted divergence — `feature` trail placement ordering companions before their lead in DOM — is documented as authored editorial position.
- `RefinedResults.tsx`: sr-only `role="status"` under the grid reports `Showing N [of M] results` and updates only when the loaded count grows (tracked via `prevLoadedRef`). The toolbar heading's existing `aria-live` region announces catalogue-count changes but goes silent on infinite-scroll append when the total is unchanged — this closes that hole for both the `hasMore` sentinel path and the container-level `isFetchingNextPage` path (both grow `units`).

### T13 — StateGate domain-naming audit (F15 residual)
Verified, no wiring needed: `domain` is a required prop — all 40 `<StateGate>` call sites supply it, and the en registry's `error` copy names the failing object for all 11 domains ("Couldn't load your orders…"). Every `copy={{ error }}` override also names its object ("Couldn't load this auction", "Galleria unavailable", …). `RefinedResults` exposes `stateDomain` — `/search` passes `"search"`, browse/category inherit the `'listings'` default, both correct.
- Residual (out of owned scope, flagging for the parent): `src/components/ui/ErrorFallback.tsx` still renders the anonymous "Something went wrong / An unexpected error occurred" — a route-error boundary, not a `StateGate` consumer. If it takes a `domain` prop or routes through the registry later, that's the last anonymous error surface; `app/global-error.tsx` is theme-less and legitimately generic.

## Detector summary (post-change)
- Enforced: 14/14 clean (`gradient-on-chrome` added to the enforced set at 0 hits).
- Report-only advisories: `duplicate-h1-tile-title` 0 · `aria-label-text-mismatch` 0 · `on-media-status-token-advisory` 38 (pre-existing) · `media-intrinsic-dims-ignored` 0 · `entrance-animation-gates-content` 0 · `underline-fill-hover` 0 · `price-without-tnum` 67 · `motion-over-budget` 0.
- New detectors: 4 added (`entrance-animation-gates-content`, `underline-fill-hover`, `gradient-on-chrome`, `price-without-tnum`, `motion-over-budget` — five total: 3 for T5 + T9 + T15).

## Residuals / handoffs
1. `price-without-tnum` 67 hits — prose-embedded prices need a `tnum` wrap or copy restructure; owned by the auction/seller surfaces' tracks. Recommend burn-in as report-only for one wave, then promote.
2. `ErrorFallback` anonymous error copy (above).
3. `vt_freeze_ms` beacons into `feature_usage` — field slicing needs a reporting query on `payload.metric` (same gap the CWV metrics already have); flag line is `VT_FREEZE_FLAG_MS = 80` for dropping/warming slow opted-in navs.
4. `T12` (scope the reduced-motion squash to motion-ful properties, keep ≤150ms opacity fades) — untouched; research marks it optional and the current blanket squash is compliant.
5. `on-media-status-token-advisory` 38 — pre-existing, unchanged by this track.
