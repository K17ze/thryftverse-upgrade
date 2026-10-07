# Wave-38 R2 — Web Defect-Repair Report

**Date:** 2026-10-07 · **Scope:** `web/src/**` only (plus this report) · **Branch:** `feat/product-detail-contract-media-device-closure` · **HEAD:** `aa044bc` · No commits made; fixture dev server on `:3021` left running and untouched.

Repairs the web half of the Wave-38 live smoke findings in `C-report.md`: the empty-ID wire requests (D4), the missing top-performers `period` (D3c), the guest-only 401 noise (G1/G2 web side), and the "check your connection" copy shown for what were really 401s (G3 web side). Backend defects (D3a/b 500s, D2 SSE CORS, D5 429s, D1) are backend-track owned and untouched.

## Defects fixed

### D4 — literal empty-ID path segments (`/users//profile`, `/sellers//reviews`)

Root cause: `useUser`/`useReviews`/`useReviewSummary` had no `enabled` guard, so every `foo?.id ?? ''` caller fired a doomed request with `''` as the path segment while the owner id resolved (or never did).

- `web/src/lib/hooks/queries.ts:187` — `useUser` now `enabled: Boolean(id)`.
- `web/src/lib/hooks/queries.ts:195` — `useUserByUsername` `enabled: Boolean(username)` (same class).
- `web/src/lib/hooks/queries.ts:205` — `useReviews` `enabled: Boolean(userId)` — kills `/sellers//reviews` on `/u/mariefullery` while the username lookup is in flight.
- `web/src/lib/hooks/queries.ts:220` — `useReviewSummary` `enabled: Boolean(userId)` (same cache entry, same guard).

Audit of the `?? ''` callers (`git grep "?? ''"` → hook-arg offenders): `useMoodboardDetailWorkflow.ts:66`, `ItemClient.tsx:99` (`useSellerListings` — already had `enabled: !!sellerId`), `MarketHeader.tsx:49` (`useListing` — already `enabled: !!id`), `profile/page.tsx:67-68`, `usePublicProfileWorkflow.ts:55-56`, `useChatPanelWorkflow.tsx:60`. The `?? ''` normalisation is this codebase's established call-site idiom (same shape as `useMoodboardLiveQuery(id ?? '')`); the fix lands at the hook boundary so every present and future caller is covered — a literal `//` path segment can no longer reach the wire through any of these hooks.

Order-side `?? ''` offenders fixed in the same pass (same empty-id + member-scoped class):

- `web/src/lib/hooks/order-queries.ts:44` — `useOrder` `enabled: Boolean(orderId) && (DATA_MODE !== 'live' || Boolean(user))`.
- `web/src/lib/hooks/order-queries.ts:79` — `useOrderAuthentication` same guard.
- `web/src/lib/hooks/order-queries.ts:133` — `useOrderVerification` `Boolean(orderId) && (fixture || (expected && user))` — covers `useCheckoutWorkflow`'s `boundOrder?.id ?? ''`.
- `web/src/lib/hooks/order-queries.ts:172` — `useOrderSaleReceipt` same guard.
- `web/src/components/orders/detail/useOrderDetailWorkflow.ts:97,104` — inline `parcel-events` / `review` queries gained `&& Boolean(user)` so a guest deep link stops polling member endpoints behind the page's existing sign-in wall.
- `web/src/lib/hooks/queries.ts:587` — `useOrderReturnCase` `Boolean(orderId) && session gate`.

Already-guarded hooks confirmed during the audit, no change needed: `useListing` (`!!id`), `useSellerListings` (`!!sellerId`), `useSellHydration` (`Boolean(editId)`/`Boolean(fromId)`), `useSupportTickets` (`!!user`), `useMyMoodboards` (both callers pass a session-aware `enabled`), `useMemberDirectory` (`q.length >= 2 && !!user`), `FollowedMembers` (`LIVE && !isGuest && Boolean(user?.id)`).

### D3c — `top-performers` missing required `period`

- `web/src/lib/api/services/sellerHub.ts:174-188` — `fetchSellerTopPerformers(sellerId, period: '7d' | '30d' | '90d' = '30d', signal?)` now appends `?period=${period}`, matching the sibling analytics calls in the same file (`:134`, `:155`, `:242`) and the backend schema `period: z.enum(['7d','30d','90d'])` / `startDate+endDate` (`backend/api/src/routes/sellers.ts:1095-1179`).
- `web/src/lib/hooks/seller-queries.ts:346` — `useSellerListingPerformance` passes the page's selected `SellerPeriod` through instead of dropping it.

### G1 — guest chrome 401 noise (`/chat/conversations`, `/notifications/unread-count`, order reads)

Member-scoped reads are now parked until a session exists; every consumer already renders (or now renders — see G3) a sign-in wall for guests. Fixture mode is unaffected (`DATA_MODE !== 'live'` conjunct).

- `web/src/lib/hooks/queries.ts:239` — `conversationsQueryOptions` `enabled: DATA_MODE !== 'live' || Boolean(userId)`. Covers `useConversations` (header pill, `/inbox`, `useInboxRealtime`, chat panel) and `useUnreadConversationCount` (`:456`, spreads the options) — kills the `/chat/conversations` 401 on every guest page.
- `web/src/lib/hooks/queries.ts:295` — `useConversation` `Boolean(id) && session gate` (deep-linked thread for a guest no longer earns a 401 behind the panel's sign-in barrier).
- `web/src/lib/hooks/queries.ts:420` — `useUnreadNotificationCount` session gate — kills the `/notifications/unread-count` 401 the header mounted on every route.
- `web/src/lib/hooks/queries.ts:477` — `useOrders`, `:488` `useMyListings`, `:556` `useCommerceOrdersPage` (drives `useCommerceOrders`/`useOrdersListWorkflow`), `:587` `useOrderReturnCase` — all session-gated in live mode.
- `web/src/components/notifications/useNotificationFeed.ts:70` — the `/notifications/events` feed is `enabled: DATA_MODE !== 'live' || Boolean(user)`.

### G2 — guest member search (`/users/search?q=…` 401)

- `web/src/components/layout/useSuggestionOptions.ts:163` — the header autocomplete's member facet is now `enabled: LIVE && usable && Boolean(user)`. `/users/search` is auth-only server-side; a guest keystroke can only 401. (`useMemberDirectory` was already gated at `queries.ts:876`.)

### G3 — auth failures misreported as connectivity failures

The surfaces now distinguish "no session / 401" (sign-in wall) from "403" (private wall) from real transport failure (error state + retry). `StateGate`'s domain-prop grammar is untouched — the branching happens at the caller, which is where the session lives.

- `/seller-hub` — `web/src/app/seller-hub/page.tsx:53-77`: `isLoading={sessionLoading || isLoading}`, `isError={!isGuest && (...)}`, and a guest `EmptyState` — "Sign in to open Seller Hub / Listings, orders and analytics are tied to your seller account." A guest previously read "Couldn't load analytics… couldn't reach your seller data" for a guaranteed 401.
- `/seller-hub/analytics` — `web/src/app/seller-hub/analytics/page.tsx:76-105`: same grammar; guest wall "Sign in to see your analytics."
- `/notifications` — `web/src/app/notifications/page.tsx:306-327`: `isLoading={sessionLoading || isLoading}`, `isError={!isGuest && isError}`, guest `EmptyState` "Sign in to see your notifications" (primary action → `/auth`). Previously "check your connection" for a 401.
- Private moodboard — three-way fix:
  - `web/src/components/moodboard/detail/useMoodboardLiveQuery.ts:26-32,69-73` — the wire read is now `enabled: DATA_MODE === 'live' && !!id && Boolean(user)`; a guest deep link never fires the doomed fetch.
  - `web/src/components/moodboard/detail/useMoodboardDetailWorkflow.ts:280` — the workflow returns `me` so the client can branch.
  - `web/src/components/moodboard/detail/MoodboardStatusStates.tsx:75-95` — new `MoodboardAuthWallState` ("Sign in to see this board"), same BackBar + `EmptyState` grammar as the sibling states.
  - `web/src/app/moodboard/[id]/MoodboardClient.tsx:112-131` — guest (post-`sessionLoading`) → `MoodboardAuthWallState`; a signed-in error is classified via `parseApiError(error).status`: 401 → auth wall (expired session), 403 → `MoodboardPrivateWallState` (real access-denied), anything else → the unchanged `MoodboardErrorState` retry. 404 still resolves `null` → `MoodboardNotFoundState`, so not-found is not conflated with auth.

## Residual honesty gaps (documented, not regressed)

- **Other member-scoped pages** (`/seller-hub/earnings`, `/fulfilment`, `/listings`, `/promotions`, `/settings`, `/storefront`, `/auctions`, `/quick-replies`, `/orders/[id]` receipt subviews, `/collections`, `/moodboards`, `/saved`, `/pulse`, etc.) still carry "couldn't reach / check your connection" recovery copy. Their hooks were already session-gated (or are now, via this pass), so guests no longer earn the 401 — but a guest landing there still sees the generic error state rather than a sign-in wall. That's the pre-existing shape (same visible outcome as before, minus the wire noise); a wave-39 sweep could lift the seller-hub/notifications wall grammar onto those pages.
- **Expired-session 401 while mounted:** surfaces that only branch on `isGuest` (not the error status) will show the generic error for a mid-session token expiry. The moodboard client is status-aware; the seller-hub/notifications walls rely on the session provider clearing `user` on the `thryftverse:session-expired` event, which flips them to the guest wall.
- **Backend-owned, out of scope:** `/sellers/:id/analytics{,/daily}` 500 (code `42846`), realtime SSE CORS (D2), wallet payout 429s (D5), `/users/by-username` 401→profile-blank (D1 — the reviews half is fixed by D4 above).
- **Transient first-hit dev-compile 500s** on `/moodboard/…` and `/u/…` were left alone per C-report's own note — warm retries serve 200.

## Verification

- `cd web && npx tsc --noEmit` → **clean, exit 0**.
- `npx eslint` on all 14 touched files → **clean, exit 0**.
- `node scripts/anti-patterns.mjs` → **14/14 enforced detectors clean, 0 violations** (advisory report-only counts unchanged in nature).
- Fixture-mode spot checks against the running `:3021` server: `GET /browse` → **200**, `GET /seller-hub` → **200**, `GET /notifications` → **200** (first-hit dev compile included in timings). No code-change-driven compile errors; fixture behaviour preserved since every new gate is `DATA_MODE`-conditional or an id-presence check.

## Files changed

```
web/src/lib/hooks/queries.ts
web/src/lib/hooks/order-queries.ts
web/src/lib/hooks/seller-queries.ts
web/src/lib/api/services/sellerHub.ts
web/src/components/orders/detail/useOrderDetailWorkflow.ts
web/src/components/layout/useSuggestionOptions.ts
web/src/components/notifications/useNotificationFeed.ts
web/src/components/moodboard/detail/useMoodboardLiveQuery.ts
web/src/components/moodboard/detail/useMoodboardDetailWorkflow.ts
web/src/components/moodboard/detail/MoodboardStatusStates.tsx
web/src/app/moodboard/[id]/MoodboardClient.tsx
web/src/app/notifications/page.tsx
web/src/app/seller-hub/page.tsx
web/src/app/seller-hub/analytics/page.tsx
.flagship/wave38/R2-report.md (this file)
```
