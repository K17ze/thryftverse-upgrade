# Wave 32 — A report: View Transition seam + prefetch audit (app-feel, O1)

Branch: `feat/product-detail-contract-media-device-closure`
Scope: open finding **O1** — the measured app-feel gap: 144 routes, **0**
View Transitions, effectively **0** explicit `prefetch` props. This pass
ships one restrained same-document View Transition seam on primary in-app
navigation and audits the prefetch surface. No builds or dev servers were
run (shared checkout); verified with `npx tsc --noEmit` and `npx eslint`.
No commits made. `next.config.ts` and `package.json` untouched.

---

## 1. Measured before / after

| Metric | Before | After |
|---|---|---|
| `page.tsx` routes | 144 | 144 (unchanged) |
| `startViewTransition` / `view-transition` occurrences in `web/src` | **0** | **3 exports + 1 CSS grammar block** (single seam) |
| Explicit `prefetch=` props on `next/link` | **0** | **0** (audit concluded defaults are correct — see §4) |
| Components opted into the transition seam | 0 | **8** (see §3) |

The register's "1 explicit prefetch" does not reproduce against `web/src`:
`git grep prefetch` finds zero props, zero `router.prefetch` calls, zero
`prefetchQuery` calls — the only hit is a comment in
`web/src/components/search/SearchClient.tsx:251` ("prefetched on input
focus", describing a React Query fetch, not a route prefetch). Baseline
measured as **0 explicit prefetch props**.

## 2. The seam — `web/src/lib/transitions.ts` (new, 124 LOC)

One module owns all view-transition behaviour. Public surface:

- **`canViewTransition()`** — `document.startViewTransition` exists AND
  `prefersReducedMotion()` is false (reuses `lib/motion`, which checks the
  media query *and* the `reduce-motion` class set by AccessibilityPrefs).
- **`runViewTransition(update)`** — runs `update` inside
  `document.startViewTransition`. Any unsupported/reduced-motion/throw
  path falls back to a plain synchronous `update()` — a transition can
  never be the reason a navigation doesn't happen.
- **`useTransitionRouter()`** — drop-in `useRouter` whose
  `push`/`replace`/`back`/`forward` ride the seam; `prefetch`/`refresh`
  pass through untouched (no paint to animate).
- **`useTransitionLink()`** — returns a stable `(event, href)` handler for
  `<Link>`. It intercepts **only** an unmodified primary-button click
  while transitions are live; modifier clicks (new tab), already-prevented
  events, and no-API/reduced-motion environments fall through to Link's
  own navigation. Accessibility semantics are never narrowed.

**Async-commit correctness:** the update callback stays open ~2 frames
after `router.push` returns (`requestAnimationFrame` × 2, raced against a
150ms timeout). App Router commits route changes inside a React
transition, so resolving synchronously would let the browser snapshot the
*departing* page as the "new" state. Two frames covers the commit for the
prefetched primary-nav routes this seam serves; the timeout guarantees a
paused frame loop can never stall a navigation. Worst case on a slow,
unprefetched route: the crossfade plays old→old and the destination pops
in after — a brief non-event, never a broken frame.

## 3. Opt-in surfaces (8 files, minimal diffs)

| Surface | File | Mechanism |
|---|---|---|
| Mobile tab bar (4 tabs + Create) | `components/layout/MobileTabBar.tsx` | `useTransitionLink` on tab `<Link>`s (merged with the existing signup-wall gate); `useTransitionRouter` for the Create push |
| Desktop department nav + flyouts | `components/layout/DepartmentNav.tsx` | `useTransitionLink` on the 7 department links and every flyout link |
| md-band department rail | `components/layout/header/HeaderDepartmentRail.tsx` | `useTransitionLink` on the 7 links |
| Masthead utilities (search, notifications, inbox, bag, create, sell, sign-in) | `components/layout/header/HeaderUtilities.tsx` | `useRouter` → `useTransitionRouter` (one-line swap; all 7 pushes transition) |
| PDP breadcrumb (Home → Category → Sub) | `components/pdp/PdpBreadcrumb.tsx` | `useTransitionLink` on the 3 links |
| PDP mobile back | `app/item/[id]/ItemClient.tsx` | `useRouter` → `useTransitionRouter` (its only use is `router.back()`) |
| Shared detail-surface back bar | `components/profile/BackBar.tsx` | `useRouter` → `useTransitionRouter` (`router.back()`) |
| Masonry/feed tile → PDP stretched link | `components/cards/ProductTile.tsx` | `useTransitionLink` on the stretched `<Link>` — the single highest-traffic link in the app |

Deliberately **not** wired: `CommandPalette` (⌘K already dismisses + swaps;
a fade on top would double-motion the beat), checkout/review/appeal back
buttons (form flows — instant swap reads as honest), `SellHeader` and the
poster/lightbox Escape-backs (immersive overlays own their exit grammar),
and `AppShell`'s onboarding `router.replace` (a gate redirect must not
announce itself as navigation).

## 4. CSS grammar — `globals.css` (+23 lines)

One block, opacity only, on the frame-locked token ramp — no new tokens
were needed:

```css
::view-transition-old(root),
::view-transition-new(root) {
  animation-duration: var(--motion-duration-medium-1); /* 250ms, 15 frames — the browse ceiling rung */
  animation-timing-function: var(--ease-standard);
}
```

- **`--motion-duration-medium-1`** reused (the grammar's "standard
  transition (sheet, fade)" rung); no `--view-transition-*` token added —
  one rung, one consumer, naming it would be ceremony.
- **Never geometry:** only the `root` snapshot participates and only its
  opacity keyframes are restyled — no `view-transition-name` is set
  anywhere, so no shared-element morphs, no sliding cards, no growing
  elements. The `::view-transition-group` keeps default behaviour, which
  for identical viewport-sized root snapshots is a no-op.
- **Anti-AI posture:** this is the "rare and meaningful" tier — one quiet
  crossfade reserved for primary navigation. Nothing else in the app
  gains motion.

## 5. Reduced-motion story

Three independent layers, matching the existing contract:

1. **JS gate** — `canViewTransition()` returns false when
   `prefers-reduced-motion: reduce` matches *or* the in-app
   `reduce-motion` accessibility class is set (`prefersReducedMotion()`
   from `lib/motion` covers both). No transition is ever started.
2. **Link fallback** — `useTransitionLink` declines to `preventDefault`
   under reduced motion, so the tap takes Link's native instant path.
3. **CSS backstop** — `@media (prefers-reduced-motion: reduce)` sets
   `animation: none` on `::view-transition-old/new(root)`, so even a stray
   transition started elsewhere swaps instantly. (The global `*` squash at
   `globals.css:660` does not reach view-transition pseudo-elements —
   pseudo-elements are never matched by the universal selector — so the
   explicit rule is required, not redundant.)

## 6. Prefetch audit — findings and decisions

**Baseline:** zero explicit `prefetch` props. Every `<Link>` rides Next
15's default (`prefetch={null}`): static routes prefetch fully on
viewport entry; dynamic routes prefetch up to the nearest `loading.tsx`
boundary (partial prefetch). `router.prefetch` is never called manually.

| Navigation surface | Target routes | Decision |
|---|---|---|
| Masthead dept nav / rail / tab bar | `/`, `/explore`, `/pulse`, `/co-own`, `/auctions`, `/live`, `/galleria`, `/inbox`, `/profile`, `/auth` | **Leave default** — top-level routes are static shells whose content streams via React Query; full prefetch already applies (or partial-to-loading for authed surfaces). |
| Masthead utility pushes (`router.push`) | `/search`, `/notifications`, `/bag`, `/create`, `/sell`, `/auth` | **Leave default** — `push` has no prefetch prop; these are small routes already warm in the router cache after first visit. |
| **ProductTile → `/item/[id]`** (masonry, ~30+ tiles/viewport) | dynamic PDP | **Leave `prefetch={null}` — do NOT set `true`.** `/item/[id]` renders server-side per listing (`resolveListingForRoute` in `app/item/[id]/page.tsx:45`). `prefetch={true}` would fire a full dynamic server render for every tile scrolling into view — an N-amplified load spike on the catalogue's hottest surface. The existing `loading.tsx` (`PdpSkeleton`) is already partial-prefetched, so the click still paints an instant authored skeleton. The Next 16 `cacheComponents` spike in the sibling worktree is the right venue for full-tile prefetch (PPR makes the static shell cheap); not this pass. |
| PDP back / BackBar | previous route | **No action possible/needed** — history back hits the router cache directly; prefetch props don't apply to `router.back()`. |
| `prefetch={false}` instances | — | **None exist.** Nothing disabled to re-enable. |

## 7. Files changed

```
web/src/lib/transitions.ts                                    (new, 124 LOC)
web/src/app/globals.css                                       (+23: view-transition grammar + backstop)
web/src/components/layout/MobileTabBar.tsx                    (seam on tabs + create)
web/src/components/layout/DepartmentNav.tsx                   (seam on dept + flyout links)
web/src/components/layout/header/HeaderDepartmentRail.tsx     (seam on rail links)
web/src/components/layout/header/HeaderUtilities.tsx          (useTransitionRouter swap)
web/src/components/pdp/PdpBreadcrumb.tsx                      (seam on 3 crumbs)
web/src/app/item/[id]/ItemClient.tsx                          (useTransitionRouter for back)
web/src/components/profile/BackBar.tsx                        (useTransitionRouter for back)
web/src/components/cards/ProductTile.tsx                      (seam on stretched link)
```

No dependencies added; no per-route config touched; no `next.config.ts`
or `package.json` changes. Nothing committed.

## 8. Verification

```
$ npx tsc --noEmit          → clean, 0 errors
$ npx eslint <all 9 touched files>
  globals.css: warning "File ignored because no matching configuration
                was supplied" (expected — eslint doesn't lint css)
  0 errors, 0 warnings on all .ts/.tsx files
```

**Not verified (no server run allowed this wave):** live crossfade
rendering in a real browser. Recommended smoke once a build slot is free:
throttle to Slow 4G is unnecessary — the interesting checks are (a) a
tile→PDP click crossfades rather than hard-cuts, (b) OS
`prefers-reduced-motion` produces an instant swap, (c) cmd+click on a tab
still opens a new tab. Chrome/Edge are the exercised engines; Safari 17
and Firefox take the no-op path by design.
