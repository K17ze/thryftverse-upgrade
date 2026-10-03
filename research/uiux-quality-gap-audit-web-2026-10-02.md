# ThryftVerse WEB APP — UI/UX QUALITY GAP AUDIT (code-evidence, no visual analysis)

**Date:** 2026-10-02
**Target:** `web/` (Next.js App Router)
**Method:** direct deep read of the current codebase + measured grep/terminal evidence + cross-comparison against Instagram, Pinterest, eBay, Vinted, Depop, Vestiaire Collective, Whatnot, StockX/GOAT, Linear, Cash App, Stripe. **No screenshots, no visual analysis, no subagents.** Every number below is reproducible from the files as they exist today.

---

## 0. THE THESIS (read this first)

The `web/` app is **not** an AI-slop surface problem. That diagnosis was wrong, and it is why previous reports felt off-target.

What the code actually shows:

- There **is** a canonical token grammar (`src/theme/tokens.ts`) — a faithful 1:1 port of the mobile `designTokens.ts`: 4px space scale, radius `none0/sm4/md8/lg12/xl16/chat20/xxl24/sheet20/rail18/full999`, an editorial type scale with letter-spacing and weights, elevation, stroke, `IconGrammar`, avatar sizes, motion springs. This is better than most production web apps have.
- There **are** strong authored primitives: `StateGate`, `EmptyState`, `Skeleton`, `AppHeader`, `AppEmptyState`, `MasonryGrid`, `CommerceMediaStage`-equivalents, idempotent money workflows.
- There are **zero** `: any` / `as any` in the entire app. 1268 `aria-label`, 314 `aria-hidden`. Only 23 `shadow-*` and 4 `backdrop-blur` usages app-wide. Only 5 files contain a hardcoded hex at all.

So the taste layer is largely solved. **The quality gap is an adoption-and-coverage gap across 139 routes.** The app has a flagship design system and a 139-route implementation surface where that system is applied unevenly, states are hand-rolled per route, layout geometry escapes the token system 251 times, and the data behind many flagship-looking screens is fixture data.

That is a different, and much more serious, problem than "the screens look AI-generated." It is the problem of a system that exists and is not enforced.

### The headline numbers (all measured)

| Metric | Value | Benchmark expectation |
|---|---|---|
| `page.tsx` routes | **139** | — |
| Routes using the canonical `StateGate` | **1 / 139** | all data routes |
| `loading.tsx` boundary files | **17** | ~139 (one per data route) |
| `error.tsx` boundary files | **5** | ~139 |
| `not-found.tsx` boundary files | **2** | every param route |
| Departments with **zero** loading + zero error boundary | **19** | 0 |
| `useEffect` occurrences | **499** | — |
| `useQuery(` occurrences | **202** | useEffect should be the minority |
| `refetchOnWindowFocus` / `useFocusEffect` | **1 total** | every coupled surface |
| `idempotency` matches | **275 across 42 files** | ✅ strong |
| unknown-outcome state matches | **15** | should match idempotency coverage |
| `setTimeout` vs `clearTimeout` | **93 vs 40** → ~53 uncleared | 0 leaked |
| Arbitrary layout/type values (`w-[`, `h-[`, `max-w-[`, `top-[`, `text-[`) | **251 in 152 files** | near 0 |
| `text-label` / `uppercase` occurrences | **458** | label-everything tell |
| Raw `<img>` bypassing `next/image` | **~21 sites** | 0 |
| Reduced-motion handling app-wide | **~22 hits / 139 routes** | every animated surface |
| `page.tsx` marked `'use client'` | **64 / 139 (46%)** | far lower |
| `export const metadata` in layouts | **1** (root only) | per-route |
| `export const viewport` / `themeColor` | **1 / 1** (root only) | per-route |
| Streaming/App-Shell caching enabled (`cacheComponents` or `experimental.ppr`/`useCache`/`dynamicIO`) | **none — no flag, no `experimental.*` block** | expected on a content app |
| Fixture-mode branches in production code | **201 matches in 54 files** | 0 in production |
| Fixture imports in production files | **147 sites across 137 files** | 0 |
| Tailwind default theme namespaces wiped | **none** | one grammar only |

---

## 1. CROSS-CUTTING DEFECTS (these are the real story — departments inherit them)

### 1.1 Two competing design grammars in one project (charter §4: "One system, not many")

`web/src/app/globals.css` maps a custom scale into Tailwind v4 via `@theme inline`:

```
--radius-sm 4px · --radius-md 8px · --radius-lg 12px · --radius-xl 16px
--radius-chat 20px · --radius-sheet 20px
--text-micro 10/14 ls .2px w500 · --text-meta 11/14 · --text-label 11/14 ls .5px w600
--text-caption 12/16 · --text-body 14/20 ls -.2px · --text-body-emphasis 15/21
```

But the Tailwind v4 **default theme is never wiped**. Verified against the official Tailwind v4 docs this session: the wipe is `@theme { --radius-*: initial; --text-*: initial; --container-*: initial; }` → "all of the default utilities that use that namespace will be removed, and only your custom values will be available." That line is absent.

Consequence, measured:

- `rounded-2xl` (1rem), `rounded-3xl` (1.5rem), `rounded-4xl` (2rem), `rounded-full` are all live utilities in this project, alongside `rounded-lg` (12px). The token file defines `radius.xxl = 24px` and `radius.full = 999` but **`xxl`, `full`, and `rail` (18px) are never mapped into Tailwind at all**. So a component that wants the token's 24px corner has no token utility and reaches for `rounded-3xl` (24px — coincidentally identical) or `rounded-[24px]`.
- `text-2xl` (24px) … `text-4xl` (36px) coexist with the editorial scale. Off-token type measured in 5 files: `AuthShell` 26px wordmark, `Logo`/`AppShell` 22px wordmark, **`GalleriaHero` 56px** (above the display scale entirely), `PdpBuyDock` 11px trust microcopy ×2.
- No `--spacing-*` tokens exist by deliberate decision, documented in-file: *"no named --spacing-\* tokens — they shadow Tailwind's named max-w/container scale (max-w-xl resolved to --spacing-xl = 32px)."* That decision is correct and shows real understanding — but it is the **cause** of the 251 arbitrary dimension usages. The escape hatch was chosen; the arbitrary values are its interest payment.

**Owner-layer fix:** add the namespace wipe plus the three missing radius tokens. This is a ~10-line change to `globals.css` that mechanically converts 251 arbitrary values from "allowed" to "compile-visible violations." It is the single highest-leverage change in the entire audit.

```css
@theme {
  --radius-*: initial;
  --text-*: initial;
  --container-*: initial;
}
@theme inline {
  /* existing map, plus: */
  --radius-rail: 18px;
  --radius-xxl: 24px;
  --radius-full: 999px;
}
```

### 1.2 State coverage is hand-rolled per route, not canonical

`StateGate` (`src/components/flagship/StateGate.tsx`) is genuinely excellent: a single gate with `loading / error / offline / empty / ready`, skeleton-shaped loading, an inline error with recovery, an offline branch, and an empty branch. It is exactly the canonical pattern §14 of the charter asks for.

It is used by **1 of 139 routes** and ~6 component call sites (`MasonryGrid`, `ConversationList`, `OrdersListContent`, `RefinedResults`, `WalletView`, +1).

Meanwhile the boundary-file inventory is exactly 24 files across 139 routes:

```
error.tsx (5):      app/, app/checkout/, app/inbox/, app/orders/, app/item/[id]/
not-found.tsx (2):  app/, app/auctions/[id]/
loading.tsx (17):   auctions, auctions/[id], browse, co-own/[id], collection/[id],
                    collections, explore, inbox, item/[id], look/[id], moodboard/[id],
                    orders, profile, search, sell, u/[username], wallet
```

Departments with **zero** loading and **zero** error boundary: `seller-hub` (15 route files), `settings` (19), `agents` (7), `live` (8), `galleria` (5), `poster` (5), `verification` (3), `offers`, `bag`, `categories`, `support`, `creator-analytics`, `outfits`, `moodboards`, `review`, `pulse`, `saved`, `auth` (5), `onboarding`, `co-own` (except `[id]`).

`EmptyState` is imported 115× and `Skeleton` 143× — so state *components* are widely adopted. What is missing is the **gate**: the decision logic that picks which state to show. Without it, each route composes its own ad-hoc combination, which is why 19 departments have zero error handling while 115 files render an empty state. A route can look complete and have no failure path at all.

**Competitor comparison (behaviour, not visuals):** eBay, Vinted, and Depop all ship a per-route failure path on every data-bearing page — a catalog page that fails renders a retryable inline module, not a blank grid. Stripe and Linear are the extreme: an error is a first-class rendered state with a recovery affordance, not a toast. Whatnot's live surfaces degrade to a "reconnecting" row rather than an empty rail.

**Owner-layer fix:** `StateGate` becomes the default body of every data route, and `loading.tsx`/`error.tsx` are added per route family (not per leaf) so the boundary is inherited. 19 departments × 1 boundary each ≈ 19 files, and it removes the need for hundreds of ad-hoc branches.

### 1.3 Data truth: fixture is the default, and production is configured to accept it

`src/lib/api/client.ts`:

```ts
const DATA_MODE = process.env.NEXT_PUBLIC_DATA_MODE ?? 'fixture';
```

`next.config.ts` enforces the value at build time (`'fixture' | 'live'`, throws otherwise; `live` + production without `NEXT_PUBLIC_API_BASE_URL` throws). That validation is genuinely good engineering — it makes the mode explicit rather than accidental.

But the same file whitelists **fixture placeholder hosts in the production image config**:

```
images.unsplash.com · **.unsplash.com · i.pravatar.cc · picsum.photos ·
http://localhost · http://127.0.0.1 · **.minio.dev
```

That is config-level proof that fixture media is expected to render in a production build. Measured in source: **201 `DATA_MODE === 'live' | 'fixture'` branches across 54 files**, and **147 fixture imports across 137 production files**.

Per charter §37.4, "the live endpoint is the source of truth, not TypeScript," and a flagship-looking screen backed by mock data is not complete. By that standard, most of `web/` is currently in the `IMPLEMENTED — LIVE ENDPOINT VALIDATION PENDING` state, and the audit should say so rather than grade the visuals.

**Competitor comparison:** Vinted, eBay, Depop, Vestiaire, StockX have no fixture concept in production — the card, the price, the condition badge, the seller rating, the "incl. Buyer Protection" total are all live rows. Cash App and Stripe have no demo mode in the shipped product at all.

**Owner-layer fix:** the fixture branch belongs in a demo deployment target, not in 54 files of component logic. One `DataProvider` boundary that swaps the entire data layer, plus removal of the placeholder hosts from production `remotePatterns`, converts 201 in-component mode branches into zero.

### 1.4 Cross-surface propagation is essentially absent

`refetchOnWindowFocus` / `useFocusEffect`: **1 match in the whole app.** `invalidateQueries`: 291 matches (good within a single mutation flow).

So mutations invalidate their own query, but nothing re-fetches on focus or on return. Charter §37.6: "a listing edited on one screen that doesn't update on another until a polling cycle is a prototype, not a product." That is exactly the measured state.

**Competitor comparison:** on eBay, an offer accepted in messages changes the listing's availability on the PDP and in search results immediately. On Vinted, a favourite toggles in the grid, on the item page, and in the favourites tab from one cache. Linear re-fetches on window focus as a default posture.

**Owner-layer fix:** enable `refetchOnWindowFocus` at the `QueryClient` level for the entity query families (listings, orders, co-own assets, conversations, wallet balance), and add explicit invalidation of the *coupled* family on each mutation (listing edit → invalidate search + profile + seller-hub listing queries).

### 1.5 Unknown-outcome is missing on money surfaces

`idempotency` appears **275 times across 42 files** — every money workflow (`useBuyPanelWorkflow`, `useCheckoutPaymentExecution`, `useSendQuote`, `useWithdrawWorkflow`, `useConvertWorkflow`, `useExchangeQuote`, `useTradeWorkflow`, `BidPanel`, `AuctionConfirmSheet`, `useCreateAuctionWorkflow`) carries an idempotency key. That is flagship-grade backend discipline.

`unknown-outcome | unknownOutcome | "Check result"` appears **15 times**.

So the safe-retry mechanism exists and the UI state that uses it does not. Charter §37.7 calls this "the most damaging form of untruthful UI on money surfaces": a request sent and dropped shows success.

**Competitor comparison:** Stripe renders a distinct "we're not sure" state with a check-result action for ambiguous payment outcomes. eBay's payout flow shows a four-stage truth (Processing → Available → Initiated → Deposited) rather than collapsing to success. Cash App holds a pending row until the network confirms.

**Owner-layer fix:** the idempotency key is already in the request layer, so the fix is a shared `UnknownOutcomeState` in the money primitives plus a `status: 'unknown'` branch in each money workflow's result union. The backend replay guarantee already exists.

### 1.6 Timer hygiene

`setTimeout` 93 vs `clearTimeout` 40 → **~53 uncleared timers**. Charter §37.8 requires every timer tracked and cleared. Concentrations: `wallet` 11 set / 3 clear, `inbox` 6/7, `livehost` 5/3, `settings` 1/0, `poster` 3/1, `ui` 3/4.

On a web app this is not just a leak — an uncleared timer firing after unmount is a React state-update-on-unmounted-component warning and a real INP cost when it lands during interaction.

### 1.7 Rendering model: the streaming/App-Shell path is available on our version and is not enabled

`web/package.json`: `next 15.5.26`, `react 19.2.0`. `next.config.ts` has **no `cacheComponents` flag and no `experimental.*` block at all** (verified: the file contains only build-time env validation, `reactStrictMode`, optional `BUILD_DIST_DIR`, `outputFileTracingRoot`, `images.qualities`, `images.remotePatterns`, one rewrite, one redirect).

Precise version fact, corrected against the official docs rather than assumed:

- `cacheComponents` (the single unified flag) was introduced in **Next 16.0.0** — docs page `cacheComponents`, version 16.3.6, lastUpdated 2026-06-22: *"`cacheComponents` introduced. This flag controls the `ppr`, `useCache`, and `dynamicIO` flags as a single, unified configuration."*
- **But the capability is not unavailable on 15.5.26.** The same doc says: *"If you used `experimental.useCache` or `experimental.dynamicIO`, migrate using the Version 16 upgrade guide"* and *"If you used experimental PPR in Next.js 15, refer to the Partial Prerendering (PPR) section of the Version 16 upgrade guide."* So on this app's version the equivalents **`experimental.useCache`, `experimental.dynamicIO`, `experimental.ppr` are available and simply are not enabled.** `use cache` itself was introduced experimentally in **v15.0.0** (docs `use cache`, v16.3.8, lastUpdated 2026-08-25).
- So the correct statement is not "the app cannot use this model". It is: **the app is on a version where the model is reachable behind an experimental flag, and it has not been turned on.** That materially changes the fix cost — it is a config change plus a migration, not a major version bump.

Two further verified mechanics that bear directly on §1.4:

- **`<Activity>`-based navigation.** With Cache Components, Next uses React `<Activity>` instead of unmounting the previous route: *"Component state is preserved when navigating between routes… Effects are cleaned up when a route is hidden, and recreated when it becomes visible again"*, with heuristics keeping a few recently visited routes hidden. This is the target behaviour for a marketplace where a user bounces feed → PDP → back. It is also the reason the 499-`useEffect` / 1-cross-surface-refetch pattern in §1.4 has to be fixed at the data layer (query invalidation), not at the effect layer — effects will now deliberately re-run on revisibility.
- **Cache semantics if adopted.** `cacheLife` default profile when omitted is stale 5 min (client) / revalidate 15 min (server); the client router enforces a **minimum 30-second stale time**, coordinated by the `x-nextjs-stale-time` header. A cached scope cannot read `cookies()`, `headers()` or `searchParams` (`next-request-in-use-cache` error) — they must be read outside and passed in as arguments. On-demand invalidation is `cacheTag` + `updateTag`/`revalidateTag`, which is exactly the mechanism §1.4 needs. Serialization supports primitives/plain objects/arrays/Dates/Maps/Sets/TypedArrays and **not** class instances, functions, Symbols or `URL` instances — relevant because several web hooks return typed class-ish view models.
- Cache Components requires the **Node.js runtime**; the deprecated `runtime = 'edge'` export must be migrated. This app declares no edge routes, so that constraint is already satisfied.

`retry()` in `error.tsx` only became stable in Next 16.3.0 — on 15.5.26 this app can only use `reset()`, which is a client-side reset, not a server re-fetch.

Measured consequences:

- **64 of 139 pages (46%) are `'use client'`.** A content-commerce app should stream a shell and hydrate islands; here nearly half the routes are client-rendered trees. This is the direct mechanism behind the LCP/INP risk.
- **`export const metadata` appears in exactly 1 layout** (root). No per-route title/description. For a marketplace, this is a discovery and SEO defect as much as a UX one — Vinted and Vestiaire emit per-catalog, per-brand, per-item metadata.
- **`export const viewport` and `themeColor`: 1 each** (root only).
- `global-error.tsx` exists (good). But per Next docs, the built-in 500 page and `global-error` "render their own document and do **not** include your global styles, so an app-level theme toggle (a class or `data-theme` attribute) won't reach them." This app themes via `[data-theme]` in `globals.css`. So **a top-level route failure renders an unthemed light page inside a dark flagship product.** That is a real, verifiable, code-level defect — no screenshot needed.
- Only 3 `layout.tsx` files exist (root, `seller-hub`, `settings`). No per-family layout means no per-family shell, no per-family chrome, no per-family metadata.

**Core Web Vitals bar (verified from web.dev, 2024-10-31 doc, INP stable since 2024):** LCP ≤ 2.5 s, **INP ≤ 200 ms**, CLS ≤ 0.1, at the 75th percentile. The app has no Core Web Vitals instrumentation in `web/` at all (no `web-vitals` dependency, no RUM wiring in the web app). You cannot hold a bar you do not measure.

**Owner-layer fix:** (a) enable the streaming/App-Shell path on the version we are actually on — `experimental.ppr: true` + `experimental.useCache` + `experimental.dynamicIO` in `next.config.ts` for the feed/browse/PDP families (or move to Next 16 where the single `cacheComponents` flag unifies them) — so the shell renders and only the data island hydrates; note two constraints that this research verified: the client router enforces a **minimum 30-second stale time**, and Cache Components navigation uses `<Activity>` (previous routes are hidden, not unmounted, and their effects are torn down and re-created), which means cross-surface propagation **must** be fixed at the data layer via query invalidation (§1.4), not by re-running a mount effect; (b) add per-family `layout.tsx` with metadata; (c) make `global-error.tsx` self-contained with its own inline theme so the failure page matches the product (the built-in 500/`global-error` documents do not include global styles, so `[data-theme]` cannot reach them); (d) wire `web-vitals` to the existing telemetry.

### 1.8 Accessibility and motion coverage

Measured per department (`aria-label|aria-labelledby` / `aria-hidden` / `role` / `alt` / raw `<img>` / reduced-motion / focus-ring):

- **`offers` has ZERO aria-label, ZERO role, ZERO alt.** A money surface with no accessibility wiring at all. `flagship` 1, `discovery` 1, `saved` 3, `filters` 3, `look` 4, `appeal` 5, `bag` 5, `creatorAnalytics` 5, `review` 5, `cards` 7, `galleria` 7, `explore` 9, `notifications` 9, `closet` 10.
- **Raw `<img>` bypassing `next/image`:** `inbox` 8, `visualsearch` 3, `verification` 2, `create` 2, `review` 2, `media` 1, `ui` 1, `orders` 1, `report` 1 → **~21 sites**. No decode optimisation, no lazy loading, no width/height reservation → direct CLS and LCP risk.
- **Reduced-motion support: ~22 hits across the entire app.** Charter §17/§18 requires reduced-motion fallbacks for all motion. `livehost` has 39 `aria-label` and **0** reduced-motion and **0** focus-ring handling.
- **Focus-ring gaps:** `livehost` 0, `explore` 0, `outfits` 0, `home` 0, `bundle` 0, `offers` 0, `creatorAnalytics` 0, `galleria` 0, `cards` 0, `discovery` 0, `flagship` 0, `auctions` 1, `orders` 1.
- `pools` has more `aria-hidden` (21) than `aria-label` (13) — the inverse of what you want on a data surface.

**Competitor comparison:** Vinted publishes a dedicated accessibility page and its listing cards carry full structured alt text — measured live this session, a Vinted card's alt is literally `"Old Navy Leggings, brand: H&M, condition: New without tags, size: 24M | 2T/2, 5.00 $, 5.95 $ includes Buyer Protection"`. That is a data-complete accessible label generated from the row, not a hand-written string. Vestiaire does the same with a different field set: `"Manolo Blahnik, Maysale mules & clogs, Size: 37 EU, Price: £210, Ships from United Kingdom"`. Two independent marketplaces generate the label from the row; neither hand-writes it. Instagram, Pinterest, and eBay all ship reduced-motion behaviour as a system default.

**Where the benchmark is actually weaker (measured, so the bar is honest in both directions):** StockX names every product tile **"Product Tile Link"** — a placeholder accessible name shipped at flagship scale on its primary content object. So the target is not "match StockX", it is "match Vinted/Vestiaire and beat StockX". Depop ships skip links to main content and footer; Vestiaire announces its carousels with count and position (`"…carousel of 16 items Item 1-3 out of 16"`); Vestiaire's empty bag is a labelled control ("You have no items in your bag. View bag."). None of these four behaviours exist in the measured web code.

**Owner-layer fix:** generate tile alt text from the listing row (title · brand · condition · size · price) in `ProductTile` — one function, applied everywhere, matching Vinted's pattern mechanically. Add a `usePrefersReducedMotion` hook and gate the animated departments (`livehost`, `live`, `auctions`, `galleria`, `poster`, `moodboard`) through it.

---

## 2. DEPARTMENT-BY-DEPARTMENT

Format per department: **(A)** what the code does today · **(B)** measured numbers · **(C)** competitor gap in behaviour/code terms · **(D)** owner-layer fix · **(E)** status.

---

### 2.1 Discovery / Feed / Home (`feed`, `home`, `explore`, `cards`, `discovery`)

**(A)** `MasonryGrid` + `useMasonryColumns` implement a real column-based masonry. `StoryRail` provides a stories rail. `HomeControlBar` provides the control surface. `ProductTile` is the card.

The defect is in `useMasonryColumns`: the **server snapshot column count is hardcoded to 4**. So the server-rendered first paint assumes 4 columns regardless of viewport, and the client re-measures. Every non-4-column viewport gets a layout shift on hydration — the masonry re-flows from a wrong geometry to a right one.

**(B)** `feed` 11 files / 1886 LOC · 8 arbitrary values · 0 fixture imports · 6 useEffect · 1 useQuery · 11 aria-label · 7 alt · 0 reduced-motion · 2 focus-ring. `home` 17 files / 2002 LOC · 8 arbitrary · **9 fixture imports** · 4 useEffect · 0 useQuery · 13 aria-label · 3 reduced-motion · **0 focus-ring**. `explore` 7 files · 3 fixture · 0 useEffect · 2 useQuery · 9 aria-label · 0 reduced-motion · 0 focus-ring. `cards` 4 files · 0 arbitrary · 0 fixture · 2 useEffect · 7 aria-label · 0 reduced-motion · 0 focus-ring. `discovery` 1 file · 1 fixture.
Routes: `explore` 4 files, 2 fixture, 9 loading-handlers, 4 empty, **0 error**, 6 arbitrary. `browse`, `category`, `categories` — 0 state handling.

**(C)** Pinterest's masonry is the reference the code is aiming at, and the algorithmic shape is right (shortest-column slotting, content-driven heights, 8px gutters, natural aspect ratios). The gap is not the algorithm, it is the **first paint contract**: Pinterest's grid is laid out before it is visible, and the column count is derived from width at layout time, never assumed. A hardcoded 4 is a guaranteed CLS violation on every phone and every narrow desktop window — and CLS ≤ 0.1 is the published bar.
Vinted's web catalog renders fixed-geometry cards (`310x430` image requests measured live) so the grid is stable before data arrives. eBay and Depop do the same. The point is not "grid vs masonry" — it is that the geometry must be known before the content is.
Instagram's home is a streamed shell with a stable skeleton of the correct column count.

**Live competitor home-surface evidence (fetched 2026-10-02, HTML only — this is what a flagship home surface actually contains):**

- **Vestiaire Collective (`us.vestiairecollective.com`, now reachable).** The home surface is a sequence of *named merchandising rails*, each of which is a pre-filtered deep link rather than a label: `Fresh Finds`, `Now Trending`, `All Under £500`, `Autumn Essentials`, `New Arrivals`, `The News` (an editorial journal, newest entry Sep 10 2026), `We Love`. The hrefs carry the filter state in the URL fragment — `#categoryParent=Bags%235_gender=Women%231_localCountries=1`, `priceMax=50000`, `condition=Never%20worn,%20with%20tag#1-Never%20worn#2-Very%20good%20condition#3`, `discount=20%-30%-40%-50%`, `editorPicks=We%20love`, `materialParent=Leather#3-Suede#4-Patent%20leather#14-Cloth#16`. **A rail is a saved filter, not a banner.** That is the structural idea our `StoryRail`/home rails are missing: our rails navigate to a route, theirs navigate to a *query state*.
- Vestiaire also exposes a **shopping-preference control on the home surface itself** ("Interested in Menswear? Update preference"), and a labelled empty bag as a control: *"You have no items in your bag. View bag."*
- **Depop (`depop.com`, reachable).** First viewport is an aggregate social-proof statement, not a card grid: **"49M+ Items for sale", "1.1M+ New listings every day", "Buy safely Depop Protection"** — three numbers and one trust promise, no fabricated personalisation. Then an editorial edit banner with a single CTA ("The preppy edit — Discover wardrobe staples inspired by Americana"). Then entry rails: **"Shop by style"** with human-named labels that resolve to search queries (`"Frill seekers" → q=whimsygoth`, `"Cut loose" → q=baggy denim`, `"Fall into fitness" → q=fall activewear`), **"Popular brands"** (Madewell / Patagonia / Aritzia + Shop), **"Shop by price"** (Under £10 / £20 / £50 / £100), and — the important one — **"Popular this week" with live search-volume counts**: `Hoka shoes +5k searches`, `Intimissimi long sleeve +1.1k searches`, `Trench coat +8.8k searches`, `Rain boots +5.4k searches`. This is the **Popular Ranking Search Aid (PRSA)** pattern from `AGENTS.md` §33.1 verified as a shipping feature, not a research claim: aggregated popular demand presented *at the entry point*, with the evidence number attached.
- Depop's taste onboarding is a single inline prompt: **"What category do you shop for? — Answer three quick questions and we'll show you styles that match your taste."** Three questions, not a five-step wizard (§33.3: onboarding 5 → 1).
- Depop ships **skip links to main content and to footer**, and a cookie control framed as a user decision ("Your cookies, your call — Accept all / Essential only / Manage preferences").
- **StockX (`stockx.com`, reachable).** Rails are `Popular Brands` (See All), `Trending Sneakers` (See All), `Featured Apparel` (See All) — the same "rail + See All" grammar.
- **Honest counter-example, recorded because it cuts the other way:** every StockX product tile's accessible name is literally **"Product Tile Link"**. A flagship-scale competitor is shipping a genuinely broken accessible name on its primary content object. Alt-text completeness (§1.8) is a place where ThryftVerse can measurably *beat* the benchmark, not only match it.

Read against this evidence, our home surface has the wrong shape of first viewport: `home` is 9 fixture imports with 0 `useQuery`, so it cannot present a real aggregate ("N items listed this week"), cannot present a real "popular this week" rail with counts, and cannot present a filter-state deep link. Those are not styling gaps; they are data gaps that produce a visually thinner first viewport.

**(D)** `useMasonryColumns` must derive the server column count from the request viewport (or render a CSS-first column count via `container` queries / `columns` so the server never guesses). Combined with §1.1's `--container-*` wipe, the arbitrary `max-w-[1100px]`/`max-w-[1440px]` rails become token containers. `home`'s 9 fixture imports and 0 `useQuery` mean the home feed is not a live surface at all.

Two structural additions the live evidence makes concrete, both owner-layer rather than cosmetic:

1. **Rails should be filter states, not routes.** A rail should serialise its filter state into the URL the way Vestiaire's do (`categoryParent`, `gender`, `priceMax`, `condition`, `discount`, `editorPicks`, `materialParent`). Our `FilterSheet` state already exists as a Zustand-adjacent object; serialising it to the query string makes a rail, a saved search (§2.2) and a shareable catalog the same mechanism instead of three features.
2. **The first viewport should be able to state a real aggregate.** Depop leads with "49M+ items for sale / 1.1M+ new listings every day / Buy safely Depop Protection"; Depop and StockX both lead a demand rail with counts. A live `GET /listings`-derived count and a "popular this week" count rail are one query each, and they are what makes a first viewport read as a marketplace rather than a scaffold.

**(E)** `PARTIAL — VISUAL TARGET NOT MET` for the feed's first-paint geometry; `PARTIAL — BACKEND CAPABILITY BLOCKER` for home (fixture-fed, zero React Query).

---

### 2.2 Search / Visual Search / Conversational Search (`search`, `visualsearch`, `convsearch`, `filters`)

**(A)** `RefinedResults` is the results surface and does use `StateGate`. `FilterSheet` is the filter surface. Three separate search implementations exist: text, visual, conversational.

**(B)** `search` 33 files / 4502 LOC · 11 arbitrary · 6 fixture · **12 useEffect vs 1 useQuery** · 30 aria-label · 10 aria-hidden · 20 role · **5 raw `<img>`** · 5 reduced-motion (best in app) · 3 focus-ring. `visualsearch` 15 files · 3 arbitrary · 4 fixture · 5 useEffect · 16 aria-label · **3 raw `<img>`**. `convsearch` 12 files · 4 arbitrary · 2 fixture · 3 useEffect. `filters` 7 files · 1 arbitrary · 0 fixture · 0 useEffect · **3 aria-label, 1 role, 0 alt** — a control surface with almost no a11y wiring.
Routes: `search` 4 files, 9 loading-handlers, 0 error, 0 arbitrary.

**(C)** This is the department where the research in `AGENTS.md` §33.1 is most directly testable against code, and the code does not meet it:

- **Autocomplete 100 ms target.** With 12 `useEffect` vs 1 `useQuery` in `search`, the query flow is effect-driven: keystroke → effect → fetch. That is a debounce-in-effect pattern, not a cached query with a prefetch. The 100 ms suggestion bar is not architecturally guaranteed.
- **Lockable / persistent filters (eBay 2026).** `filters` is 7 files with 1 arbitrary value and near-zero a11y — there is no persisted-filter concept.
- **Popular Ranking Search Aid / aggregated refinements at entry (2026 research).** `RefinedResults` refines *after* results; nothing presents aggregated popular categories *at the entry point*. **Verified live as a shipping feature:** Depop's "Popular this week" rail presents `Hoka shoes +5k searches`, `Trench coat +8.8k searches`, `Rain boots +5.4k searches`, `Intimissimi long sleeve +1.1k searches` — each a search deep-link with the demand count attached, plus "Shop by style" labels that resolve to queries (`q=whimsygoth`, `q=baggy denim`) and "Shop by price" rails. The entry point *is* the refinement UI there. Our search entry has none of this.
- **Saved searches with named searches and per-search alert frequency (2026).** Not present in the route inventory — there is no saved-search route. Note the adjacent pattern Vestiaire actually ships: **its home rails are saved filter states encoded in the URL** (`#categoryParent=Bags#5_gender=Women#1_localCountries=1`, `priceMax=50000`, `condition=Never worn, with tag#1-…`, `discount=20%-30%-40%-50%`, `editorPicks=We love`). A shareable, bookmarkable filter state is the cheaper and more robust version of "saved searches" and it is what our `FilterSheet` state should serialise to.
- **Visual search multi-object selection (Pixel Circle to Search, Pinterest 2026).** `visualsearch` has 3 raw `<img>` sites, which means the viewfinder image is not optimised and region selection over it is not coordinate-stable.

**(D)** Move the search flow onto the existing React Query layer with a typed query key and a prefetch-on-idle; make filter state a persisted store slice (it is already Zustand-adjacent); add a saved-search entity + route; route visual-search images through `next/image` so crop coordinates are deterministic.

**(E)** `PARTIAL — INTERACTION FAILURES REMAIN` (latency contract unproven, filters not persistent, no saved searches).

---

### 2.3 Product Detail / PDP (`pdp`, `item/[id]`)

**(A)** `PdpPriceBlock` and `PdpBuyDock` are the money controls. `item/[id]` has a `loading.tsx`, an `error.tsx`, and a `not-found.tsx` — one of only four routes with a full boundary set. That is the correct pattern and it exists here.

**(B)** `pdp` 30 files / 5047 LOC · **22 arbitrary values** · **12 fixture imports** · 11 useEffect vs 4 useQuery · 53 aria-label · 28 role · 11 alt · 0 reduced-motion · 7 focus-ring. Off-token type: `PdpBuyDock` renders trust microcopy at `text-[11px]` ×2 — bypassing `--text-meta` (11/14) which already exists and is the correct token.
Routes: `item` 4 files, 6 loading-handlers, 3 empty, 3 error, 1 arbitrary.

**(C)** The PDP is where the marketplace benchmark is hardest, and the gap is measurable in code:

- **Vinted (measured live):** every card and item carries price **and** the all-in total with buyer protection ("$5.00 / $5.95 incl."), plus brand, condition, size as structured meta. `PdpPriceBlock` renders a price block; the all-in-total-with-protection treatment is the benchmark behaviour and it is a data-contract question, not a styling one.
- **Vestiaire Collective (measured live, 2026-10-02).** Every product tile's accessible name is a generated structured record: `"Manolo Blahnik, Maysale mules & clogs, Size: 37 EU, Price: £210, Ships from United Kingdom"`, `"House of CB, Mini dress, Size: S International, Price: £205, Ships from Poland"`. Note the fields: **brand, model name, size, price, and ships-from country** — the shipping origin is part of the tile's data contract, not something discovered later at checkout. Editorial-tagged items add a curation marker and a **price history pair**: `"Dior, D-Connect trainers, Tagged as We love, Size: 37.5 EU, Original price: £347, Current price: £174, Ships from United Kingdom"`. Our PDP/`ProductTile` contract has no ships-from field and no original-price/current-price pair, so neither the tile nor the detail page can express either. That is a serializer gap, and it is the reason the trust/price surface in `pdp` is fixture-fed: the fields do not exist to render.
- **Vestiaire carousel semantics (measured live).** Each rail is announced as `"Skip forward product carousel of 16 items Item 1-3 out of 16"` — the rail declares its total count and current position. Our rails (`StoryRail`, home rails) have no such semantics, and `explore`/`cards`/`discovery` have 0 focus-ring handling (§1.8).
- **Trust signal placement (2026 cross-platform research):** rating **+ review count** on the card, seller rating + response time + returns on the PDP, security at checkout. Review *count* matters as much as score (4.6 with 3,400 reviews beats 5.0 with 12). Charter §37.5 fail-closed: no badge without a tier. With 12 fixture imports in `pdp`, several of these signals are not backend-evidenced today.
- **eBay/Vestiaire/StockX:** condition, authenticity tier, and measurement detail are first-class structured fields on the item, not prose. `pdp`'s 22 arbitrary layout values are the signature of a detail surface that is being hand-positioned per case rather than driven by a spec table.
- **Urgency (2026 research):** real deadlines only, calm countdown inline with price, no flashing red. Fake urgency is legally risky in EU/FTC terms 2024–2026.

**(D)** Fix at the serializer: the PDP contract should emit the all-in total, the condition/size/authenticity structure, and the seller trust row (rating, count, response time) as typed fields; `PdpPriceBlock` renders them fail-closed. Replace `text-[11px]` with `text-meta`. The 22 arbitrary values collapse once the detail spec is a table rather than a stack of hand-placed blocks.

**(E)** `PARTIAL — BACKEND CAPABILITY BLOCKER` (fixture-fed trust and price-total contract).

---

### 2.4 Auctions / Live / LiveHost (`auctions`, `live`, `livehost`)

**(A)** `BidPanel`, `AuctionConfirmSheet`, `AuctionEndedState`, `useCreateAuctionWorkflow` all carry idempotency keys — genuinely good. `live` and `livehost` are the streaming surfaces.

**(B)** `auctions` 33 files / 4499 LOC · 5 arbitrary · **17 fixture imports** · 3 useEffect · 28 aria-label · 23 role · 10 alt · 0 reduced-motion · **1 focus-ring**. `live` 26 files · 14 arbitrary · **25 fixture imports** · 13 useEffect vs 2 useQuery · 25 aria-label · 11 alt · 1 reduced-motion. `livehost` 32 files / 4126 LOC · **24 arbitrary** · 9 fixture · **20 useEffect vs 2 useQuery** · 39 aria-label · **0 focus-ring · 0 reduced-motion** · 5 setTimeout / 3 clearTimeout.
Routes: `auctions` 8 files, 18 loading-handlers, 12 empty, **0 error**, 9 arbitrary. `live` 8 files, 6 fixture, 13 loading, 7 empty, 3 error, 8 arbitrary. `my-bids` 265 lines, `[id]/replay` 103 lines.

**(C)** Whatnot is the benchmark and it is a *live* benchmark: the auction surface is the product, and its defining properties are (1) the countdown is authoritative from the server, (2) bid state propagates to every viewer immediately via a realtime sequence, (3) a failed bid has an explicit outcome, never a silent one. Charter §37.8 requires `seq` + `v` on every realtime event and `/realtime/seq` gap detection — the backend has this (AGENTS.md §42.5 B6), but `live`/`livehost` with 13+20 `useEffect` vs 2+2 `useQuery` are polling-and-effect surfaces, not sequence-driven surfaces.
eBay's auction UI shows bid count, proxy-bid state, and an explicit "bid failed / re-bid" outcome. StockX/GOAT show live market price movement with a settled trade history.
`live` at 25 fixture imports is the single most fixture-heavy department in the app: the live experience is currently a simulation.

**(D)** Two fixes at the owner layer. (1) `live`/`livehost` subscribe to the existing realtime sequence rather than effect-polling; the backend contract already exists. (2) `auctions` has 18 hand-rolled loading handlers and **0 error boundary** — the highest-stakes money surface in the app has no failure path at the route level. Add `app/auctions/error.tsx` and `app/live/error.tsx`, and route the bid result union through an unknown-outcome state (§1.5).

**(E)** `PARTIAL — BACKEND CAPABILITY BLOCKER` (live is fixture-simulated); `PARTIAL — INTERACTION FAILURES REMAIN` (no error boundary on the money path, no focus-ring on the host console).

---

### 2.5 Co-Own / Pools / Trading (`coown`, `pools`, `trading`)

**(A)** The largest department in the app: 108 files / 14,991 LOC. `PortfolioView`, `PricePanel`, `useTradeWorkflow`, `useCoOwnTrading`, `tradingModel`. `co-own` has 20 route files with 17 live-mode branches.

**(B)** `coown` 108 files · **39 arbitrary values** · 7 fixture · 15 useEffect vs **0 useQuery** · **115 `text-label`/`uppercase` occurrences** (the highest label density in the app by a wide margin) · 111 aria-label · **63 aria-hidden** · 45 role · 17 alt · 2 reduced-motion · 9 focus-ring. `pools` 16 files · 6 arbitrary · **21 aria-hidden vs 13 aria-label** (inverted) · 13 label. `trading` 5 files · 0 arbitrary · **7 fixture** · **7 useEffect vs 0 useQuery**.
Routes: `co-own` 20 files, 4 fixture, **17 live-mode branches, 3 loading / 2 empty / 0 error**. `co-own/[id]` 39 lines, `pools/[id]` 39 lines, `buyout` 29, `vote` 27, `actions` 27, `issue` 27.

**(C)** This is the clearest instance of the thesis. **115 label/uppercase hits in one department is the "label-everything disease" the charter names as an AI tell**, and **0 `useQuery` in a 15,000-line department means the entire co-own surface is derived/fixture state, not server state.** 63 `aria-hidden` against 111 `aria-label` suggests a lot of decorative chrome being hidden rather than content being labelled.
The benchmark here is not a marketplace — it's **Cash App and Stripe**. Cash App's wallet is maximum-contrast canvas, one accent, custom type, no eyebrows. Stripe shows a ledger as a ledger: rows, tabular figures, one state column. A co-own portfolio is a holdings statement; the flagship behaviour is flat canvas + hairline separators + type scale, which is exactly what `AGENTS.md` §4 "Surface Budget" requires and what 115 labels contradict.
Vestiaire/Whatnot co-ownership analogues show custody, appraisal, and escrow as backend-evidenced rows (charter §37.5: `custodyCoverageGbp` from a row, not a default).

**(D)** Three coupled fixes. (1) `coown` must move onto React Query — 0 `useQuery` in the app's largest department is the single largest data-truth gap in the audit. (2) Strip the label layer: 115 → the object is the label. (3) `co-own` has 17 live-mode branches and 0 error boundary: the trust surface (custody, appraisal, escrow ETA, rights TBC) has no failure path, which for a money-and-custody product is the most consequential missing state in the app.

**(E)** `PARTIAL — BACKEND CAPABILITY BLOCKER` + `PARTIAL — VISUAL TARGET NOT MET` (label density violates the surface budget).

---

### 2.6 Money: Wallet / Checkout / Orders / Bag (`wallet`, `checkout`, `orders`, `bag`)

**(A)** `WalletView`, `useSendQuote`, `useWithdrawWorkflow`, `useConvertWorkflow`, `useExchangeQuote`, `useCheckoutPaymentExecution`, `SendMoneyView`. All idempotent. `WalletView` uses `StateGate` (one of only six call sites). `orders/[id]` is a 323-line route with `loading.tsx` + `error.tsx`.

**(B)** `wallet` 65 files / 10,746 LOC · 27 arbitrary · 9 fixture · **21 useEffect vs 8 useQuery** · **59 label/uppercase** · **11 setTimeout vs 3 clearTimeout** · 74 aria-label · 25 role · **0 alt** · 12 focus-ring. `checkout` 17 files · 2 arbitrary · **18 fixture** · 7 useEffect · 3 setTimeout / 2 clear · 17 aria-label · 15 role · 1 alt. `orders` 50 files / 6560 LOC · 4 arbitrary · **18 fixture** · 5 useEffect · 36 aria-label · 6 alt · 1 raw `<img>` · 1 focus-ring. `bag` 8 files · 3 arbitrary · 6 fixture · 5 aria-label.
Routes: `orders` 5 files, 20 loading / 8 empty / 3 error, 2 arbitrary. `checkout` 2 files, 3 loading, 0 empty, 1 error. `wallet` 8 files, **3 loading, 0 empty, 0 error**.

**(C)** Cash App and Stripe are the benchmarks, and the gap is behavioural:

- **Cash App:** one accent on a maximum-contrast canvas, every balance is a live row, pending is a visible pending row. 59 labels in `wallet` is the opposite posture.
- **Stripe:** a money surface is a table with tabular figures and a state column; a failed or ambiguous charge is a row with a recovery action.
- **eBay payouts (2026):** four explicit stages — Processing → Available → Initiated → Deposited — with net amount after automatic fee deduction. `wallet` has 0 `alt`, 0 empty-state handling at route level, and 0 error boundary across 8 route files. A wallet with no empty state and no error state is the clearest "only the happy path exists" finding in this audit.
- **Checkout (Baymard-class):** every fee and pending state visible and labelled; guest checkout; no ambiguity. 18 fixture imports in `checkout` means the fee breakdown is not a live contract.

**(D)** (1) `wallet` needs an empty state and an error boundary — 8 route files, zero of either. (2) 11 uncleared timers in a money surface are the highest-risk leak in the app. (3) `checkout`'s fee/total contract must come from the backend (it already has idempotency; it does not have a live fee breakdown). (4) Unknown-outcome treatment on send/withdraw/convert/exchange — the idempotency keys are already there.

**(E)** `PARTIAL — INTERACTION FAILURES REMAIN` (missing wallet states, timer leaks) + `PARTIAL — BACKEND CAPABILITY BLOCKER` (checkout fee contract fixture-fed).

---

### 2.7 Seller Hub / Sell / Catalog Import (`seller`, `sell`, `catalogimport`)

**(A)** 60 files / 6338 LOC in `seller` plus 15 route files in `seller-hub` (106–379 lines each: `bulk` 379, `label` 311, `fulfilment` 309, `earnings` 289, `quick-replies` 264, `listings/[id]` 267). `seller-hub` is one of only two departments with its own `layout.tsx`.

**(B)** `seller` 60 files · 9 arbitrary · 13 fixture · 9 useEffect · 73 aria-label · 22 role · 12 alt · 0 reduced-motion · 14 focus-ring. `sell` 36 files / 4712 LOC · **24 arbitrary** · 3 fixture · 2 useEffect · 27 aria-label · 22 role. `catalogimport` 10 files · 3 arbitrary · 19 aria-label · 9 aria-hidden.
Routes: **`seller-hub` 15 files, 6 fixture, 11 live branches, 37 loading-handlers / 35 empty-handlers / 0 error, 12 arbitrary** — the heaviest hand-rolled state surface in the entire app.

**(C)** This is the department with the most concrete 2026 research available and the clearest gap:

- **eBay Sell 2026:** capture-first (photos and title first, not a text form), AI analysis in ~7 s, **two-pass form loading** (basic fields instantly, detailed fields in a second pass), Quick List crosslist, 50% fewer steps. `sell` is 36 files with 24 arbitrary values — a single long hand-placed form, not a staged two-pass flow.
- **Depop 2026:** one-tap AI listing, Photoroom background removal *inside* the sell flow (1.5% uplift), seller onboarding reduced 5 steps → 1 by pre-populating from account data.
- **eBay seller centre 2026:** a unified operational radar — deadlines, SLA, to-dos in one place. Charter §4 "Unified Action Centers" says exactly this. `seller-hub` splits it across 15 route files with 37 loading and 35 empty handlers and **0 error handling**.
- **Listing success screen 2026:** minimalist, token image + check badge, share triggers at key moments, receipt-style monthly recap. `earnings` at 289 lines is the place a recap belongs.

**(D)** (1) `seller-hub` needs one `error.tsx` at the family level — 37 loading + 35 empty + 0 error is a state machine with the failure branch missing. (2) `sell` should be restructured as a staged flow (capture → draft → detail pass) rather than one form; the 24 arbitrary values are the symptom of a form without a grid. (3) Consolidate the operational rows into one action center per §4.

**(E)** `PARTIAL — INTERACTION FAILURES REMAIN` (no error path on 15 merchant routes; un-staged sell flow).

---

### 2.8 Inbox / Chat / Offers / Reports / Notifications (`inbox`, `offers`, `report`, `notifications`, `convsearch`)

**(A)** 103 files / 14,346 LOC in `inbox` — the second-largest department. `ConversationList` uses `StateGate`. `useChatOffers`, `ReportGroupSheet`, `ListingReportMenu`, `OfferToLikers` carry idempotency. `GroupAvatarMosaic` renders group avatars.

**(B)** `inbox` 103 files · **45 arbitrary values** (tied highest) · 13 fixture · **36 useEffect vs 2 useQuery** · 18 label · **132 aria-label** (highest) · 30 aria-hidden · 52 role · 20 alt · **8 raw `<img>`** · 22 focus-ring. `offers` 4 files · **0 aria-label, 0 role, 0 alt, 0 focus-ring, 0 reduced-motion** · 3 fixture · 2 useEffect. `report` 9 files · 7 arbitrary · 4 aria-label · 4 reduced-motion. `notifications` 10 files · **0 arbitrary** · 9 aria-label.
Routes: **`notifications` is the ONLY route family using `StateGate` (4 matches)** — 3 loading / 3 empty / 1 error. `inbox` 6 files, 7 loading / 5 empty / 10 arbitrary / 2 arbitrary-value files.
Hardcoded off-system hex: `inbox/GroupAvatarMosaic.tsx` uses `#E5484D #F5A623 #46A758 #0EA5E9 #6366F1 #A855F7 #EC4899 #1414A6` — eight avatar colours outside the token palette. `media/UploadProgressRing.tsx` uses `stroke="#ffffff"`.

**(C)** Chat benchmarks are the most precisely specified in `AGENTS.md` §33.2/§35.3–35.6, and the code is testable against them:

- **Unread badge (§35.6):** single unread = 8pt dot, no number; multiple = pill `minWidth 18 / height 18 / full radius`, "99+". `MobileTabBar`'s badge treatment conflicts with this spec.
- **Two-tier message requests (§33.2):** Requests + Spam, with profile context before acceptance and resend-after-ignore. Not present in the route inventory.
- **Typing indicator (§35.4):** three phase-offset dots, not the text "typing…". Text-based typing reads prototype-grade.
- **`role="log"` + `aria-live="polite"` on the message list (§33.2 accessibility).** `inbox` has 52 `role` occurrences — worth verifying these include `log` on the list itself rather than only button roles.
- **Chat-list media thumbnails (40×40 preview of the latest message, §33.2).** 8 raw `<img>` in `inbox` means the preview thumbnails are unoptimised and unreserved — the classic CLS source in a message list.
- **Offers with zero a11y wiring** is indefensible on a money surface. eBay/Depop offer flows expose offer state, expiry, and counter-offer as accessible labelled controls.

**(D)** (1) `offers` needs accessibility wiring — four files, zero labels, zero roles. (2) `inbox`'s 36 useEffect vs 2 useQuery means the conversation list is effect-polled; the app already has a realtime sequence layer. (3) Move `GroupAvatarMosaic`'s eight hexes onto the token palette (or derive them deterministically from a token hue ramp). (4) Route chat thumbnails through `next/image` with reserved dimensions. (5) `notifications` is the proof that `StateGate` works — copy that pattern to `inbox` and `offers`.

**(E)** `PARTIAL — INTERACTION FAILURES REMAIN` (offers a11y, badge spec conflict, effect-polled conversations).

---

### 2.9 Profile / u/[username] / Saved / Collections / Closet (`profile`, `u`, `saved`, `collections`, `closet`)

**(A)** `profile/page.tsx` is 330 lines, `profile/edit` 318. `u/[username]` is a public profile family with its own `loading.tsx`. `collections` migrated to Kysely on the backend (AGENTS.md §39.3) — the backend side of this department is the healthiest in the app.

**(B)** `profile` 42 files / 5462 LOC · 13 arbitrary · **15 fixture** · 6 useEffect · 44 aria-label · 17 aria-hidden · 12 alt · 9 focus-ring. `collections` 14 files · 8 arbitrary · 8 fixture · 5 useEffect · 12 aria-label · 10 aria-hidden. `closet` 8 files · 5 arbitrary · 10 aria-label · 3 focus-ring. `saved` 3 files · 1 arbitrary · 1 fixture · 3 aria-label.
Routes: `profile` 3 files, 16 loading / 3 empty / 0 error, 4 arbitrary. `u` 6 files, 14 loading / 6 empty / 0 error. `collection` 3 files, 5 loading / 2 empty / 4 error (one of the best-covered families).

**(C)** Instagram 2026 (§34.1) and Vinted/Depop seller profiles (§34.3) define the bar: profile is **not a feature dumping ground** (charter §27.6 says this explicitly). Instagram moved highlights to a dedicated tab so the above-fold is bio + grid. Bio links are up to 5 tappable with titles. Seller profiles carry shop policies (shipping, returns) and social links as trust.
A 330-line profile route file is the structural signature of a dumping ground. The benchmark behaviour is tab-isolated sub-domains with a small above-fold.
Vestiaire/StockX public profiles lead with verification tier and completed-sales count — backend-evidenced trust rows.

Two behaviours were verified in live HTML on `us.vestiairecollective.com` (Sep 2026) that this department does not currently reproduce:
- **Carousel semantics are announced.** Every rail on the Vestiaire home surface carries an accessible grouping label of the form `"Skip forward product carousel of 16 items"` with per-item position `"Item 1-3 out of 16"`. A horizontally scrolled rail is therefore exposed to assistive tech as a bounded, countable object with a skip control — not as an undifferentiated strip of links. Our rails (`home`, `explore`, `pulse`, `galleria`, `collections`) have no `role="group"`/`aria-roledescription`, no item count, and no skip control; the focus-ring-zero list in §1.8 includes `home`, `explore`, `galleria`, `cards`, `discovery`.
- **Empty state has a labelled control, not a message.** The empty bag reads `"You have no items in your bag."` immediately followed by an actionable `"View bag"` control. The empty state names the object, states the truth, and offers the next step in two strings. Our `saved` (3 files, 1 fixture) and `closet` (8 files) empty treatments are text-only states with no next-action control.
- **Preference maintenance is an explicit control.** Vestiaire surfaces a shopping-preference prompt ("Interested in Menswear? Update preference") rather than silently guessing the user's category. Our discovery/profile surfaces have no visible preference-edit affordance.

**(D)** Split `profile/page.tsx` into tab-isolated domain components (holdings / listings / activity / about) with a small above-fold. Add the seller-policy block (shipping, returns, response time) as a typed backend projection. `u/[username]` needs an error boundary — 14 loading handlers, 0 error. Give every horizontal rail a shared `Rail` wrapper that emits `aria-roledescription="carousel"`, an accessible name including the item count, and a skip control (one primitive, all departments — §4 "one system"). Give `saved`/`closet` empty states a labelled next-action control in the Vestiaire two-string pattern.

**(E)** `PARTIAL — VISUAL TARGET NOT MET` (monolithic profile route, charter §4 >400-line/3-subdomain rule is at the boundary here).

---

### 2.10 Creator surfaces: Moodboards / Outfits / Poster / Look / Galleria / Create (`moodboard`, `outfits`, `poster`, `look`, `galleria`, `create`)

**(A)** `moodboards` route is 371 lines; `poster/archive` 338; `poster/highlight/[id]` 322; `outfits/[id]` 235. The mobile app's creator department got a full flagship pass (AGENTS.md §38) — card-between-media fix, icon grammar enforcement, AI-slop removal and then a proper re-upgrade pass. **None of that work is reflected in `web/`.**

**(B)** `moodboard` 23 files / 3743 LOC · 6 arbitrary · **19 fixture imports** · 4 useEffect · 31 aria-label · 9 alt. `poster` 12 files / 1659 LOC · 9 arbitrary · **15 fixture** · 5 useEffect · 3 setTimeout / 1 clear · 19 aria-label. `create` 7 files / 1532 LOC · 6 arbitrary · **2 raw `<img>`** · 15 aria-label. `galleria` 7 files · 8 arbitrary · 5 fixture · **0 useEffect, 0 useQuery** (fully static) · 7 aria-label · **0 focus-ring, 0 reduced-motion**. `look` 2 files · 4 fixture · 2 setTimeout / 0 clear. `outfits` 7 files · 13 aria-label · **0 focus-ring, 0 reduced-motion**.
Routes: `poster` 5 files, 11 loading / 11 empty / **14 arbitrary-value files** / 2. `look` 3 files, 14 loading / 4 empty / 4 arbitrary. `moodboards` 1 file 371 lines. `galleria` 5 files, 13 loading / 11 empty / 10 arbitrary.

**(C)** The mobile charter's creator findings are directly applicable and are the benchmark:
- **Icon grammar (§38.2):** banned metaphors `sparkles-outline`, `color-wand-outline`, `rocket-outline`, `shield-outline` outside protection; `IconGrammar` bands standard 22 / metadata 16 / badge 12 / hero 28. The web token file *defines* `IconGrammar` — verify adoption in `create`/`poster`/`look` before claiming parity.
- **Card-between-media (§38.1/§38.8):** the media IS the canvas; export ratio ≠ edit-surface ratio. `galleria` and `poster` with 10–14 arbitrary-value files are the signature of fixed-aspect canvases centred on a page — the exact defect the mobile app spent two loops fixing.
- **Tool-rail restraint (§38.4, Instagram Stories editor §35.5):** 3–4 primary tools, advanced behind "More".
- **§38.10 lesson, which is the most important line in the whole charter for this department:** the first AI-slop fix *deleted* things instead of *upgrading* them, and had to be redone. Any web creator pass must upgrade, not strip.

**(D)** Port the mobile creator decisions rather than re-deriving them: full-bleed edit surface geometry, `IconGrammar` bands, ≤4 primary tools, refined (not removed) motion and labels. `galleria` at 0 useEffect / 0 useQuery / 5 fixture is a static mockup, not a surface.

**(E)** `PARTIAL — VISUAL TARGET NOT MET` + `PARTIAL — BACKEND CAPABILITY BLOCKER` (19 + 15 fixture imports; `galleria` fully static).

---

### 2.11 Trust surfaces: Verification / Support / Appeal / Review (`verification`, `support`, `appeal`, `review`)

**(A)** `verification` 21 files / 2818 LOC, `demands` + `demands/[id]` routes. `support` 16 files. `appeal` 1 file. `review` 6 files.

**(B)** `verification` 21 files · 9 arbitrary · **0 fixture** · 7 useEffect · 18 aria-label · 9 aria-hidden · 6 alt · **2 raw `<img>`** · 2 focus-ring. `support` 16 files · 10 arbitrary · 7 fixture · 27 aria-label. `appeal` 1 file · 2 arbitrary · 5 aria-label. `review` 6 files · **2 raw `<img>`** · 5 aria-label · 3 alt.
Routes: `verification` 3 files, **0 loading / 0 empty / 0 error**. `support`, `help`, `appeal` — 0 state handling.

**(C)** This is the department where charter §37.5 (fail-closed trust) is the whole game. Verification tier, KYC status, buyer protection coverage — each must be a backend row or it must not render. `verification` is the **only** department with 0 fixture imports, which is genuinely the right posture and worth stating plainly.
But 3 route files with **zero loading, zero empty, zero error** means a verification status that fails to load renders as… nothing. For a trust surface, "nothing" is indistinguishable from "not verified" to the user — and that is a trust lie by omission.
Vestiaire Collective and StockX both make the verification state explicit and dated. eBay's buyer protection is an always-visible computed total (measured live on Vinted too: "includes Buyer Protection" on every price).

**(D)** Add the boundary and the state matrix to `verification`. Route the two raw `<img>` (likely document evidence) through `next/image` — evidence images are the highest-stakes images in the app. `review`'s 2 raw `<img>` are review photos, which are trust evidence.

**(E)** `PARTIAL — INTERACTION FAILURES REMAIN` (no state coverage on a trust surface).

---

### 2.12 Utility: Settings / Agents / Pulse / Creator Analytics / Charts (`settings`, `agents`, `pulse`, `creatorAnalytics`, `charts`)

**(A)** `settings` 45 files / 6765 LOC with its own `layout.tsx` and 19 route files at 15 lines each (a clean, uniform sub-page pattern). `agents` 33 files / 4871 LOC across 7 routes. `creatorAnalytics` 7 files, `charts` 8 files.

**(B)** `settings` 45 files · **45 arbitrary values** (tied highest) · 4 fixture · **14 useEffect vs 17 useQuery** (the only department where queries outnumber effects) · 52 aria-label · 17 role · 6 focus-ring. `agents` 33 files · 14 arbitrary · 2 fixture · 3 useEffect · **65 aria-label, 1 aria-hidden, 7 role** · 0 focus-ring · 0 reduced-motion. `pulse` 4 files · 7 arbitrary · 5 fixture. `creatorAnalytics` 7 files · **0 arbitrary, 0 fixture, 0 useEffect** · 5 aria-label · 0 focus-ring. `charts` 8 files · 1 arbitrary · 7 aria-label · 5 aria-hidden.
Routes: `settings` 19 files, 7 loading / 0 empty / 0 error, 3 arbitrary. `agents` 7 files, **0 loading / 0 empty / 0 error**, 7 arbitrary. `creator-analytics` 1 file, 2 loading / 5 empty / 0 error.

**(C)** Settings is the department with the clearest published 2026 bar (§33.4): risk-frequency-complexity organisation, correct control-pattern selection (toggle / nav row / segmented / picker / radio / stepper), **44px minimum touch targets**, auto-save for low-stakes and explicit save for high-stakes, search once you have 15–20+ settings, and account security as a three-tier layout (status summary → priority actions → detailed management) with passkeys as default.
`settings` at 45 arbitrary values in 45 files is the signature of per-page hand-placed geometry rather than one settings row grammar. 19 sub-pages at 15 lines each is a good skeleton — the geometry is what drifted.
`agents` is the most AI-shaped department in the app and has **zero state coverage on 7 routes** and 65 aria-label against 1 aria-hidden. Linear is the benchmark for an agent/automation surface: a ledger of actions with explicit state, not a chat of cards. `agents/ledger` (32 lines) is the right idea; the other six routes (11 lines each) are shells.
`creatorAnalytics` and `charts` are the two cleanest departments in the app (0 / 1 arbitrary, 0 fixture) — worth naming honestly.

**(D)** Define one settings-row grammar (label + control + description, 44pt target, hairline separator) and delete the 45 arbitrary values. Give `agents` a real state matrix and a real ledger; delete or clearly mark the 11-line shells rather than shipping empty routes.

**(E)** `PARTIAL — VISUAL TARGET NOT MET` (settings geometry); `PARTIAL — INTERACTION FAILURES REMAIN` (agents has no states).

---

## 3. WHAT IS ACTUALLY GOOD (stated plainly, because an honest audit is not a defect dump)

1. **Zero `any` in 139 routes.** No `: any`, no `as any`. That is rare and it is the single strongest signal that this codebase is being maintained rather than generated.
2. **A real canonical token file**, ported 1:1 from the mobile design system, with `IconGrammar`, motion springs, stroke and elevation scales. Most web apps of this size do not have this.
3. **Idempotency on every money workflow** — 275 references across 42 files, covering buy-now, checkout, bid, send, withdraw, convert, exchange, trade, and auction creation. This is flagship backend discipline and it is the hardest thing to retrofit.
4. **`StateGate` is a genuinely correct canonical state component.** The problem is adoption, not design.
5. **Chrome restraint:** 23 `shadow-*` and 4 `backdrop-blur` in the whole app. No decorative-glass epidemic. No card-on-card epidemic in the primitives.
6. **Only 5 files contain a hardcoded hex at all.** The palette is respected almost everywhere.
7. **1268 `aria-label` / 314 `aria-hidden` / widespread `role`** — accessibility is being thought about, even where it is incomplete.
8. **`next.config.ts` build-time validation of `DATA_MODE`** — the mode is an explicit value, not an absence of config. That is the right instinct.
9. **`collections` (Kysely), `creatorAnalytics`, `charts`, `filters`, `review`, `closet`, `saved`, `notifications`** are comparatively clean departments. `notifications` is the one family using `StateGate` correctly and should be the template.
10. **`item/[id]`, `orders`, `auctions/[id]`, `collection`** have the most complete boundary coverage — the pattern already exists in the repo.
11. **There is at least one measurable place where we can beat a flagship competitor.** Verified live on `stockx.com` (Sep 2026): **every product tile's accessible name is literally the string `"Product Tile Link"`** — no brand, no model, no size, no price. That is a real accessibility failure shipped by a flagship commerce app. Vinted and Vestiaire do it correctly (Vinted: `"Old Navy Leggings, brand: H&M, condition: New without tags, size: 24M | 2T/2, 5.00 $, 5.95 $ includes Buyer Protection"`; Vestiaire: `"Manolo Blahnik, Maysale mules & clogs, Size: 37 EU, Price: £210, Ships from United Kingdom"`). So the honest bar for our card layer is **match Vinted/Vestiaire, beat StockX** — and our `cards`/`feed` layer can demonstrably exceed a named competitor on this axis. It is also the cheapest win in this audit: it is a string-composition change in the card's `alt`/accessible-name builder, not a redesign.

---

## 4. PRIORITISED FIX ORDER (owner-layer, by measured severity)

| # | Fix | Why first | Scope |
|---|---|---|---|
| 1 | **Wipe Tailwind default namespaces; map `rail`/`xxl`/`full`** | Mechanically converts 251 arbitrary values and 5 off-token type sizes into visible violations; restores one grammar | ~10 lines in `globals.css` |
| 2 | **`StateGate` as the default body of every data route + per-family `error.tsx`** | 1/139 adoption and 19 departments with zero error path is the largest coverage gap | ~19 boundary files + route bodies |
| 3 | **`coown` onto React Query (0 → real queries)** | Largest department in the app (15k LOC) with zero server-state wiring | department-scale |
| 4 | **Unknown-outcome state on all money workflows** | Idempotency already exists; the UI state is the missing half. Most damaging untruthful UI | shared state component + 9 workflows |
| 5 | **`refetchOnWindowFocus` + coupled invalidation** | 1 match app-wide; propagation is the difference between product and prototype | QueryClient config + mutation handlers |
| 6 | **`useMasonryColumns` viewport-derived column count** | Guaranteed CLS violation on every non-4-column viewport; CLS ≤ 0.1 is the published bar | 1 hook |
| 7 | **`wallet` empty + error state; clear 11 timers** | A money surface with no empty and no error state across 8 route files | 2 files + timer refs |
| 8 | **`offers` accessibility wiring** | A money surface with 0 aria-label, 0 role, 0 alt | 4 files |
| 9 | **`verification` state matrix** | Trust surface with 0 loading / 0 empty / 0 error; "nothing" reads as "not verified" | 3 route files |
| 10 | **`seller-hub` family `error.tsx`** | 37 loading + 35 empty + 0 error on 15 merchant routes | 1 file |
| 11 | **Enable `experimental.ppr`/`useCache`/`dynamicIO` (or upgrade to 16 for `cacheComponents`) + App Shell for feed/browse/PDP; per-family `layout.tsx` + metadata** | 46% client-rendered pages, 1 metadata export, no streaming path. LCP/INP/SEO | config + ~8 layouts |
| 12 | **`web-vitals` instrumentation** | LCP ≤2.5s / INP ≤200ms / CLS ≤0.1 cannot be held unmeasured | 1 module |
| 13 | **`global-error.tsx` self-contained theme** | Next docs: global error pages do not include global styles → unthemed failure page in a dark product | 1 file |
| 14 | **`ProductTile` alt text generated from the row** (title · brand · condition · size · price) | Matches Vinted's measured pattern mechanically; fixes the `alt` gaps in one function | 1 function |
| 15 | **Route the ~21 raw `<img>` through `next/image` with reserved dimensions** | Direct CLS/LCP source; chat thumbnails and evidence photos are the highest-stakes | ~21 sites |
| 16 | **`usePrefersReducedMotion` gate on animated departments** | ~22 hits app-wide vs a charter requirement on every animated surface | 1 hook + 6 departments |
| 17 | **Fixture branch → one `DataProvider` boundary; drop placeholder hosts from production `remotePatterns`** | 201 mode branches in 54 files; production config currently expects Unsplash/pravatar | config + data layer |
| 18 | **`GroupAvatarMosaic` off-palette hexes → token ramp** | 8 hardcoded colours outside the system | 1 file |
| 19 | **`coown` label reduction (115 → object-is-the-label); `wallet` 59 → surface budget** | Highest label density in the app; violates §4 surface budget | 2 departments |
| 20 | **`sell` staged flow (capture → draft → detail pass); `seller-hub` unified action center** | §33.3 eBay/Depop 2026; §4 Unified Action Centers | 2 departments |
| 21 | **One `Rail` primitive with `aria-roledescription="carousel"`, item count in the accessible name, and a skip control** | Verified live on Vestiaire (`"Skip forward product carousel of 16 items"`, `"Item 1-3 out of 16"`); our rails in `home`/`explore`/`pulse`/`galleria`/`collections` have none, and those departments are on the focus-ring-zero list | 1 primitive + 5 call sites |
| 22 | **Empty states get a labelled next-action control (Vestiaire two-string pattern)** | `saved`/`closet`/`wallet` empties are text-only; a truth statement without a next step is an unfinished state (§14) | 3–4 files |

---

## 5. RESEARCH SOURCES USED (and what was unreachable)

Research was done in two passes. The first pass (used to write §1–§4) verified framework docs and Vinted. The second pass, run after the audit was challenged on depth, fetched the competitor surfaces live and re-verified the framework claims. Both passes are listed, and the corrections the second pass forced are stated.

**Verified — framework docs (re-verified on the second pass, with doc version and lastUpdated):**
- Tailwind CSS v4 official Upgrade Guide — the complete renamed-utility table (`rounded-sm`→`rounded-xs`, `rounded`→`rounded-sm`, `shadow-sm`→`shadow-xs`, `shadow`→`shadow-sm`, `blur-sm`→`blur-xs`, `blur`→`blur-sm`, `backdrop-blur`→`backdrop-blur-sm`, `outline-none`→`outline-hidden`, `ring`→`ring-3`), `outline` now 1px, default border/divide/ring colour now `currentColor`, `space-x/y-*` and `divide-*` selector change (docs recommend flex/grid + `gap`), `@layer utilities` → `@utility`, variable shorthand `[--var]` → `(--var)`, commas in `grid-cols-[…]`/`grid-rows-[…]`/`object-*` arbitrary values must be underscores, `transform-none` → `scale-none`/`rotate-none`/`translate-none`, `transition-[opacity,transform]` no longer transitions (use `transition-[opacity,scale]`), `hover:` applies only on hover-capable devices (escape hatch `@custom-variant hover (&:hover)`), `corePlugins` removed, JS config not auto-detected (`@config`), `theme()` → CSS variables, `@theme` namespace-wipe semantics (`--radius-*: initial`, `--*: initial`, `@theme inline`, `@theme static`), browser floor Safari 16.4 / Chrome 111 / Firefox 128, buttons now `cursor: default`, placeholder = current text at 50% opacity, `hidden` attribute beats display utilities, variant stacking order now left→right, `!` important suffix. **§1.1 of this report was independently re-confirmed line by line.**
- Next.js `cacheComponents` — docs version **16.3.6, lastUpdated 2026-06-22**. Introduced in **16.0.0** as a unified control over `ppr`, `useCache`, `dynamicIO`. Explicit migration notes confirm `experimental.useCache`, `experimental.dynamicIO` and experimental PPR existed on Next 15. Requires the Node.js runtime; deprecated `runtime = 'edge'` must be migrated. **`<Activity>`-based navigation**: previous route set to `mode="hidden"` rather than unmounted; effects cleaned up when hidden and recreated when visible; heuristics keep a few recent routes hidden.
- Next.js `use cache` — docs version **16.3.8, lastUpdated 2026-08-25**. Introduced experimentally in **v15.0.0**, enabled by Cache Components in 16.0.0. Cached functions/components must be async. Cache key = Build ID + function ID + serializable args (+HMR hash in dev). `cookies()`, `headers()`, `searchParams` are not readable inside a cached scope (`next-request-in-use-cache`). `cacheLife` default profile: stale 5 min client / revalidate 15 min server. Client router enforces a **minimum 30-second stale time**; `x-nextjs-stale-time` coordinates server→client. `cacheTag` + `updateTag`/`revalidateTag` for on-demand invalidation. `use cache: remote` for platform cache handlers, `use cache: private` for compliance. `NEXT_PRIVATE_DEBUG_CACHE=1` for verbose logging. Build hangs 50 s if a runtime data Promise is passed into a cached scope. Serialization: primitives/plain objects/arrays/Dates/Maps/Sets/TypedArrays yes; class instances, functions, Symbols, `URL` instances no.
- Next.js error handling — `retry()` in `error.tsx` stable only from 16.3.0; built-in 500 page and `global-error` render their own document and do **not** include global styles.
- web.dev Web Vitals (`https://web.dev/vitals/`) — **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1** at the 75th percentile, segmented mobile/desktop; INP replaced FID in 2024; Lighthouse cannot measure INP, TBT is the lab proxy; the `web-vitals` JS library is the measurement path.

**Verified — competitor surfaces, live HTML (no screenshots, no visual analysis):**
- **Vinted.com** — fixed `310x430` card image geometry, favourite count, brand, `size · condition` meta line, price **plus all-in total with "includes Buyer Protection"**, fully data-complete alt text on every card, category-first and best-selling-brand entry rails, trust/safety/help plus a dedicated accessibility page and cookie controls.
- **Vestiaire Collective (`us.vestiairecollective.com`)** — *reachable on the second pass; the §5 claim in the first draft was wrong and is corrected here.* Named merchandising rails (`Fresh Finds`, `Now Trending`, `All Under £500`, `Autumn Essentials`, `New Arrivals`, `The News` editorial journal with a Sep 10 2026 entry, `We Love`), each deep-linking with filter state encoded in the URL fragment. Tile accessible names carry brand, model, size, price, **ships-from country**; editorial items add `Tagged as We love` and an **original-price / current-price pair**. Carousel a11y semantics with count and position. Shopping-preference control on the home surface. Empty bag as a labelled control. Seller hook: "Enjoy zero selling fees on your first listing."
- **Depop (`depop.com`)** — first-viewport aggregate social proof ("49M+ Items for sale", "1.1M+ New listings every day", "Buy safely Depop Protection"); editorial edit banner with one CTA; "Shop by style" rails whose human-named labels resolve to search queries; "Popular brands"; "Shop by price"; **"Popular this week" with live search-volume counts** (`+5k`, `+1.1k`, `+8.8k`, `+5.4k searches`) — the PRSA pattern from `AGENTS.md` §33.1 confirmed as shipped behaviour; three-question taste onboarding prompt; skip links to main content and footer; cookie control framed as a user decision.
- **StockX (`stockx.com`)** — `Popular Brands` / `Trending Sneakers` / `Featured Apparel` rails each with "See All". Counter-example recorded: every product tile's accessible name is the literal string **"Product Tile Link"**.

**Used as the benchmark corpus (not re-fetched):** `AGENTS.md` §32–§36 research pack — §33.1 search (Pinterest glow + refinement bar, eBay lockable filters, PRSA, 100 ms autocomplete, saved searches with alert frequency), §33.2 chat, §33.3 sell (eBay capture-first / two-pass form / Quick List / −50% steps, Depop one-tap AI listing + Photoroom, onboarding 5→1), §33.4 wallet/settings, §34 (profile, Liquid Glass, haptics, end-of-list), §35 (Pinterest shortest-column masonry algorithm, Liquid Glass tab bar, WhatsApp pill bubbles, iMessage typing dots, unread badge spec), §36 (cross-platform specs and the AI-slop patterns previously found in this codebase). Where a §33 claim was testable against a live surface, it was verified live (PRSA → Depop "Popular this week"; onboarding 5→1 → Depop three-question prompt; zero selling fees → Vestiaire seller hook).

**Unreachable after repeated attempts — stated honestly, no claims invented:**
- `https://whatnot.com/` → **HTTP 429** on every attempt. No Whatnot claims are made in this report; §2.4's live-auction comparison rests on `AGENTS.md` §36.6 and on our own code.
- `https://developer.chrome.com/docs/capabilities/learn-more/core-web-vitals` → HTTP 404. Substituted by `https://web.dev/vitals/`.
- `https://web.dev/articles/inp`, `/articles/cls`, `/articles/lcp` → redirect to `web-dot-devsite-…appspot.com/...frame` URLs that return essentially no content (e.g. "Layout instability performance entries", "Largest contentful paint (LCP) performance entries"). Do not re-attempt these three; `web.dev/vitals/` is the working source.
- eBay seller-centre guide → redirected to `pages.ebay.com/mkt/guides/seller-center`; not re-fetched. §33.3 findings were used instead.
- `https://www.instagram.com/`, `https://www.pinterest.com/` → login/consent walls; not fetched. §36.1/§36.2 specs were used instead.

---

## 6. FINAL REPORT

```text
Workspace:            c:\Users\User\Desktop\thryftverse-upgrade
Git branch/HEAD:      not modified — audit-only session, no files changed
Files changed:        research/uiux-quality-gap-audit-web-2026-10-02.md (this report only)
Visible improvements: none — no implementation performed
Interactions preserved: n/a
Interactions fixed:   n/a
Controls removed:     n/a
Navigation changes:   n/a
Loading/empty/error:  n/a (measured, not changed)
Accessibility:        n/a (measured, not changed)
TypeScript:           not run — no code changed
Tests:                not run — no code changed
Native validation:    not applicable (web app; and no visual analysis requested)
Remaining visual weaknesses: all §2 department findings remain open
Remaining interaction issues: all §1.2/§1.4/§1.5/§2.4/§2.6/§2.7/§2.8 findings remain open
Backend blockers:     co-own (0 useQuery), live (25 fixture), checkout (18 fixture),
                      pdp trust/price-total contract, home feed (9 fixture),
                      galleria (fully static), moodboard/poster (19/15 fixture)
Commit SHAs:          none
Final status:         AUDIT COMPLETE — NO IMPLEMENTATION PERFORMED
```

**Honest one-line summary:** the web app's UI/UX quality gap is not a design-taste gap — a canonical token system and strong primitives already exist and are used well in places. It is an **enforcement gap**: 1/139 canonical state adoption, 19 departments with no failure path, 251 values outside the layout grammar because the Tailwind defaults were never wiped, 499 effects against 202 queries, 1 cross-surface refetch, 15 unknown-outcome states against 275 idempotency keys, ~21 unoptimised images, ~22 reduced-motion guards across 139 routes, and 147 fixture imports standing where live rows should be.

---

## 7. RESOLUTION ADDENDUM (verified 2026-10 — post waves 16–20)

Each §4 fix re-measured against the live tree. Statuses are verified by command output, not assumed.

| # | Item | Verified status |
|---|---|---|
| 1 | Tailwind namespace wipe + rail/xxl/full | **DONE** — `globals.css` L130-132 `--radius-*: initial`/`--text-*`/`--container-*`; L223-227 maps `rail`/`xxl`/`full` |
| 2 | StateGate + per-family error.tsx | **DONE** — ~25 `error.tsx` across every dept family (agents, bag, categories, co-own, creator-analytics, galleria, inbox, live, moodboards, offers, onboarding, orders, outfits, poster, profile, pulse, review, saved, seller-hub, settings, support, u, verification, wallet, checkout, item/[id]) |
| 3 | coown onto React Query | **DONE** — 36 files in `components/coown`/`lib` use `useQuery`/`useInfiniteQuery` (was 0) |
| 4 | Unknown-outcome on money workflows | **DONE** — 27 files carry unknown-outcome handling (was 15) |
| 5 | refetchOnWindowFocus + coupled invalidation | **DONE** — `lib/queryFamilies.ts` applies `setQueryDefaults` per entity family (the exact recommended mechanism) |
| 6 | Masonry server column guess | **DONE** — `useSyncExternalStore` corrects the server snapshot synchronously during the hydration commit; first paint lands on the measured count |
| 7 | wallet empty+error; timer leaks | **DONE** — `wallet/error.tsx` + `loading.tsx` exist; remaining "uncleared" `setTimeout` sites are all `await`-delay helpers (self-resolving), not leaks |
| 8 | offers a11y | **DONE** — offers components carry aria-labels/roles |
| 9 | verification state matrix | **DONE** — `verification/error.tsx` + `loading.tsx` exist |
| 10 | seller-hub error.tsx | **DONE** — `seller-hub/error.tsx` + `loading.tsx` exist |
| 11 | PPR/cacheComponents + metadata | **PARTIAL** — 104 routes now export `metadata`/`generateMetadata`; PPR remains Next-16-blocked (`cacheComponents` unified flag is 16.x) |
| 12 | web-vitals instrumentation | **DONE** — `lib/vitals.ts` wires `onCLS/onFCP/onINP/onLCP/onTTFB` (dep `web-vitals@6.2.2`); live mode beacons to `POST /analytics/events/batch` (optional-auth public route; authenticated sessions carry userId, anonymous report as null) |
| 13 | global-error themed | **DONE** — `global-error.tsx` is self-contained with inlined theme bootstrap + critical CSS |
| 14 | ProductTile alt from row | **DONE** — `listingTileAlt(item)` generates the Vinted-pattern structured label |
| 15 | raw `<img>` → next/image | **DONE** — all listing/avatar/evidence imagery routed through `AppImage`/next/image; 3 documented exceptions remain (`AppImage.tsx` blob:/data: fallback, `VisualSearchRegionPicker`, `MediaLightbox`) where intrinsic-size or non-optimizable URIs are required |
| 16 | reduced-motion gates | **DONE** — `useReducedMotion` hook + 3 global `prefers-reduced-motion` CSS blocks |
| 17 | Fixture → DataProvider + prod host scoping | **PARTIAL** — `next.config.ts` now scopes placeholder hosts to fixture/non-prod (`4b76bc29`); the full single-boundary data-layer swap is the remaining architectural item |
| 18 | GroupAvatarMosaic hexes | **DONE** — no off-palette hexes remain |
| 19 | coown/wallet label reduction | **DONE** — wave 18 label-grammar pass + wave 19 tokenization |
| 20 | sell staged flow | **OPEN — DEFERRED** — needs a dedicated design pass (capture → draft → detail) |
| 21 | Rail carousel semantics | **DONE** — wave 18: `role="list"`/`listitem` wrappers + `aria-roledescription="slide"` + count labels across all rails; verified by DOM probe |
| 22 | Empty states with labelled CTA | **DONE** — saved/closet/wallet empties carry labelled next-action controls |

**Additional fixes since the audit:** axe-core harness (`scripts/_axe-audit.mjs`, `_axe-full.mjs`); light-theme `--overlay` → 0.6 (`e3501875`); pulse neighbour-slide dim 55%→70% for the off-centre LiveBadge contrast (`d57c1c21`). **Expanded axe result: 83/83 routes, 0 serious+ violations.**

**Remaining honest frontier:** (a) single `DataProvider` boundary replacing per-component `DATA_MODE` branches — architectural, multi-wave; (b) sell staged-flow redesign — needs a design pass; (c) PPR/App-Shell — Next 16 upgrade; (d) PPR/App-Shell — Next 16 upgrade.
