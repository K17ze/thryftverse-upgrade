# Wave 17 — Agent A: Route boundaries + StateGate adoption (web/src/app/**)

Scope: `web/src/app/**` only. No `web/src/components/**` files were touched.

## 1. Route-level error boundaries (`error.tsx`)

Every file below is a client boundary rendering `RouteErrorView` (from
`@/components/ui/ErrorFallback`) with `onRetry={reset}` and a `useEffect`
error log — identical to the existing `app/error.tsx`, `app/checkout/error.tsx`,
`app/orders/error.tsx` grammar. Family-level placement means every descendant
segment inherits the boundary.

Added 22 files:

- `web/src/app/seller-hub/error.tsx`
- `web/src/app/settings/error.tsx`
- `web/src/app/agents/error.tsx`
- `web/src/app/live/error.tsx`
- `web/src/app/galleria/error.tsx`
- `web/src/app/poster/error.tsx`
- `web/src/app/verification/error.tsx`
- `web/src/app/offers/error.tsx`
- `web/src/app/bag/error.tsx`
- `web/src/app/categories/error.tsx`
- `web/src/app/support/error.tsx`
- `web/src/app/creator-analytics/error.tsx`
- `web/src/app/outfits/error.tsx`
- `web/src/app/moodboards/error.tsx`
- `web/src/app/review/error.tsx`
- `web/src/app/pulse/error.tsx`
- `web/src/app/saved/error.tsx`
- `web/src/app/auth/error.tsx`
- `web/src/app/onboarding/error.tsx`
- `web/src/app/co-own/error.tsx`
- `web/src/app/profile/error.tsx`
- `web/src/app/u/error.tsx`

Existing coverage left in place: `app/error.tsx`, `app/checkout/error.tsx`,
`app/orders/error.tsx`, `app/global-error.tsx`.

## 2. Loading boundaries (`loading.tsx`)

`seller-hub/layout.tsx` was inspected first — it only composes
`SellerHubChrome`, no loading affordance, so a segment `loading.tsx` was
required rather than duplicated.

Added 11 files:

- `web/src/app/offers/loading.tsx` — header/tab + `RowSkeleton` rows
- `web/src/app/bag/loading.tsx` — `BagSkeleton` (exact geometry match)
- `web/src/app/saved/loading.tsx` — tab + closet-grid skeleton
- `web/src/app/support/loading.tsx` — header + row skeletons
- `web/src/app/verification/loading.tsx` — header + status/step skeletons
- `web/src/app/agents/loading.tsx` — header + row skeletons
- `web/src/app/settings/loading.tsx` — section-header + row skeletons
- `web/src/app/seller-hub/loading.tsx` — nav + stat/row skeletons
- `web/src/app/co-own/loading.tsx` — media + rows skeleton
- `web/src/app/live/loading.tsx` — hero + card skeletons
- `web/src/app/galleria/loading.tsx` — rail + masonry skeleton

All use existing primitives (`Skeleton`, `RowSkeleton`, `BagSkeleton`) and
`aria-busy` labeling; no spinners.

## 3. Parameter-route 404 boundaries (`not-found.tsx`)

Added 4 files — designed empty surfaces with a recovery CTA, not the default
Next.js "404 | This page could not be found":

- `web/src/app/u/[username]/not-found.tsx` — "We couldn't find this member" → `/explore`
- `web/src/app/co-own/[id]/not-found.tsx` — "This asset is no longer available" → `/co-own`
- `web/src/app/poster/highlight/[id]/not-found.tsx` — "This highlight is no longer available" → `/poster`
- `web/src/app/collection/[id]/not-found.tsx` — "We couldn't find this collection" → `/collections`
- `web/src/app/auctions/[id]/not-found.tsx` — "This auction isn't available" → `/auctions`

Triggers verified:

- `u/[username]` — `resolveMemberForRoute` → `notFound()` in the server shell.
- `co-own/[id]` — `resolveCoOwnAssetForRoute` → `notFound()` already present.
- `collection/[id]` — `CollectionClient` calls `notFound()` on unresolved collections.
- `poster/highlight/[id]` — **page was returning a soft `EmptyState` on a
  definitive miss; rewired to `notFound()`** so the segment boundary renders.
- `auctions/[id]` — existing `notFound()` path in the auction client.

## 4. StateGate adoption

Inline `isLoading ? skeleton : isError ? EmptyState : content` (and
equivalent early-return) patterns in `page.tsx` files were routed through
`@/components/flagship/StateGate` with layout-matched skeletons, `onRetry`
wired to the owning query's `refetch`, and `copy` overrides preserving the
existing user-facing strings. Domains restricted to the registry
(`listings`, `orders`, `search`, `analytics`, `sellerHub`, `profile`,
`wallet`, `inventory`, `conversations`, `messages`, `notifications`).

Pages converted:

- `seller-hub/page.tsx`, `seller-hub/analytics/page.tsx`,
  `seller-hub/auctions/page.tsx`, `seller-hub/earnings/page.tsx`,
  `seller-hub/fulfilment/page.tsx`, `seller-hub/fulfilment/label/page.tsx`,
  `seller-hub/listings/page.tsx`, `seller-hub/listings/[id]/page.tsx`,
  `seller-hub/promotions/page.tsx`, `seller-hub/quick-replies/page.tsx`,
  `seller-hub/settings/page.tsx`, `seller-hub/storefront/page.tsx`
- `orders/[id]/page.tsx`, `orders/[id]/receipt/page.tsx`
- `review/[orderId]/page.tsx`
- `auctions/create/page.tsx`, `auctions/my-bids/page.tsx` (two gates: the
  `watching` tab reads a second query, so each scope gets its own gate)
- `collections/page.tsx`, `galleria/page.tsx`, `outfits/page.tsx`,
  `creator-analytics/page.tsx`, `pulse/page.tsx`
- `u/[username]/followers/page.tsx`, `u/[username]/following/page.tsx`
- `poster/highlight/[id]/page.tsx`, `poster/archive/page.tsx` (BackBar
  hoisted outside the gate — it renders in every state)
- `moodboards/page.tsx` — Discover section gated (skeleton/error/empty/
  filtered-empty all through the gate)
- `saved/page.tsx` — favourites + saved segments gated on
  `resolved.isLoading` with `ClosetGridSkeleton`

Ordering guardrail: in `creator-analytics/page.tsx` the sign-in wall is
checked *after* `sessionLoading`/query loading so hydration doesn't flash
the guest state.

### Deliberately left inline (documented, not defects)

- `saved/page.tsx` — per-segment designed `EmptyState`s (boards guest wall,
  empty searches, empty boards) keep their bespoke title+subtitle copy;
  StateGate's empty surface only renders a title and would lose copy.
- `moodboards/page.tsx` — the "Your boards" rail renders its error as a
  tile *inside* the horizontal rail; a block-level gate would break the
  rail's flex geometry. Guest tile likewise stays a rail child.
- `auctions/page.tsx`, `explore/page.tsx`, `orders/page.tsx`,
  `app/page.tsx`, `profile/page.tsx` — `isLoading`/`isError` are passed as
  props into feature components (`AuctionsHub`, feed rows, `ClosetGrid`,
  `ReviewList`); the state rendering lives in `web/src/components/**`,
  which is out of my ownership. Integration request below.
- `poster/[id]/activity/page.tsx` — gating is delegated to
  `PosterActivityGates` (component-owned).
- Guest walls (`isGuest → EmptyState` with Sign in CTA) were left as-is
  throughout — they're auth states, not query states, and StateGate's
  contract doesn't cover them.

## 5. `global-error.tsx` — self-contained theming

Rewrote to carry its own critical styles (the boundary owns the whole
document — no globals.css):

- `<html data-theme="dark">` default, `suppressHydrationWarning`.
- Inline `<script>` replicating the root layout's theme resolution:
  `localStorage['thryftverse.theme']` wins, else
  `prefers-color-scheme`; sets `documentElement.dataset.theme`.
- Inline `<style>` with the minimal token slice under
  `[data-theme="dark"]` / `[data-theme="light"]` — values copied from the
  same selectors in `globals.css` (`--background`, `--text-primary`,
  `--text-secondary`, `--border`, plus `color-scheme`).
- Typography/colors via CSS vars and small utility classes inside the
  stylesheet — same flat, hairline grammar as the product; retry button
  keeps a 44px+ target.

## 6. Verification

- `npx tsc --noEmit` (from `web/`) — **exit 0, clean**.
- `npx eslint` on all changed/new app files — **0 errors, 0 warnings**
  (one `no-unused-vars` warning on an orphaned `EmptyState` import in
  `moodboards/page.tsx` was found and fixed).
- Not run: `next build` / `next dev` (per brief — SSR compile correctness
  is the bar; boundaries are SSR-safe: error/loading/not-found use
  supported primitives, `global-error` is dependency-free).

## 7. Integration requests for orchestrator

1. Component-owned state rendering in `auctions/page.tsx`, `explore/page.tsx`,
   `orders/page.tsx`, `app/page.tsx`, `profile/page.tsx` and
   `poster/[id]/activity/page.tsx` (`PosterActivityGates`) — if the goal is
   full canonicalization, the components agent should route the equivalent
   branches inside those components through `StateGate`/`StateGate`-compatible
   primitives.
2. No new `StateCopyDomain` values were invented; `moodboards`/`saved`/
   `poster`-flavored copy was passed via `copy` overrides on existing
   domains. If registry entries for `moodboards` / `collections` / `saved`
   are wanted, that's a `lib/state-copy` change outside `app/**` scope.
3. Other agents concurrently modified several `app/**` files
   (`auctions/page.tsx`, `app/page.tsx`, `profile/page.tsx`,
   `help/page.tsx`, `layout.tsx`, `globals.css`, `ProfileClient.tsx`,
   `AuctionClient.tsx`, `profile/edit/page.tsx`, `ItemClient.tsx`,
   `ReplayMoreRail.tsx`) — those diffs contain no `StateGate` usage and were
   excluded from this scope's linting; final whole-tree lint should be run
   at merge time.
