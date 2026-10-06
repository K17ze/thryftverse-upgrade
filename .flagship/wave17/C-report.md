# Wave 17 — Agent C: Cross-surface propagation + platform plumbing

Scope: `web/src/app/providers.tsx`, `web/src/lib/hooks/**`,
`web/src/lib/**` (new files), `web/package.json` + lockfile (one dep).
`global-error.tsx` skipped — Agent A already owns it (A-report §5: themed,
self-contained document with inline critical CSS + theme bootstrap). Verified
the file matches that description before skipping.

## 1. `refetchOnWindowFocus` — measured per-family posture

Global default `false` unchanged; `staleTime: 30_000` unchanged. The
cross-surface entity families now get `refetchOnWindowFocus: true` (the
stale-gated mode — a fresh query never refetches on focus, so no
`staleTime: 0` was set anywhere).

Implementation: **new `src/lib/queryFamilies.ts`** exports
`FOCUS_REFETCH_FAMILIES` (query-key prefixes) + `applyFocusRefetchDefaults`,
which `providers.tsx` calls inside the `QueryClient` `useState` initializer via
`client.setQueryDefaults(prefix, { refetchOnWindowFocus: true })` — TanStack's
prefix-matched per-key defaults, so ~zero call-site churn. Registered before
any observer attaches (defaults are not retroactive; this ordering makes them
universal). Greppable proof nothing overrides: `refetchOnWindowFocus` appears
only in providers.tsx in the whole `src/`.

Families armed (prefix keys):

- **Listings/feed/search**: `listings`, `listing`, `listing-questions`,
  `listing-offer`, `listing-ids`, `bag-listings`, `resolve-listings`,
  `seller-listings`, `my-listings`, `related-listings`,
  `listing-price-history`, `listing-sold-comps`, `feed`, `home-feed`,
  `following-feed`, `explore-feed`, `search`
- **Orders/offers**: `orders`, `order`, `offers`
- **Conversations/inbox**: `conversations`, `conversation`,
  `notifications`, `notification-feed`
- **Co-own**: `coown` (all 20+ subkeys — assets, positions, book, ledger,
  activity, votes, buyout, recourse, eligibility, drip, price-alerts)
- **Wallet balance**: `wallet`, `wallet-balances`, `payout-accounts`,
  `payout-requests`

Deliberately excluded (documented in file): `auctions` (own realtime +
adaptive poll), `connections`, `profile-aggregate`/`seller` aggregates
(page-scoped), member-directory, saved-search-match-counts.

## 2. Coupled-invalidation audit — per-mutation verdicts

### FIXED (invalidation added)

| Mutation | File | Was | Added |
|---|---|---|---|
| `useSellPublish` (listing create **and** edit) | `hooks/sell/useSellPublish.ts` | **Zero invalidation** — published listing invisible to every cached surface | `invalidateListingSurfaces(qc)` + `['seller']` in both live + fixture branches. Idempotency (`publishIdRef` minted-once id) untouched |
| `useOrderActions.invalidate()` — shared by pay/confirm/dispatch/cancel/extend/review/returns/stepIn/handoff/respondToReview | `hooks/queries.ts` | Only `['order', id, 'return-case']` + `['orders']` — **the `['order', id]` detail read itself stayed stale** (invalidation matches by prefix: a deeper key never hits the parent) | `['order', id]` prefix (covers detail + return-case/review/parcel-events/authentication/instrument-refs), `['seller','fulfilment']` / `['seller','overview']` / `['seller','todos']` / `['seller','earnings']`, `invalidateWalletSurfaces` |
| `useListingBatchCommand` (pause/resume/delete) | `hooks/seller-queries.ts` | `my-listings`, `seller` only | `invalidateListingSurfaces` — browse/search grids, PDP, closet, feeds, resolvers |
| `useListingBatchEdit` | same | same | same |
| `useListingStatusPatch` (mark sold / relist) | same | `my-listings`, `seller`, `listing` | `invalidateListingSurfaces` (adds grids, closet, sold-comps, feeds) |
| `useAdjustListingPrice` | same | `listing`/`seller` keys only | `invalidateListingSurfaces` — the write mints a durable **price event**: `listing-price-history` + grids/closet carrying the old price now re-read |
| `useMarkPosted` (ship) | same | `fulfilment`, `overview`, `orders` | `['order', jobId]` — the buyer-visible detail read |
| `useProposeDispatchExtension` | same | `fulfilment`, `orders` | `['order', jobId]` |
| `useUpdateShopAway` | same | `seller`, `listing` | `seller-trust` (the PDP availability contract), `seller-listings`, `profile-aggregate` (the aggregate carries `away`) |
| `usePromotionAction` / `useCreatePromotion` | same | `seller.promotions`, `my-listings` | `seller.promotion-stats` (action) / `listings` (both — placement is a serve input) |
| `useSendOfferToLikers` | same | `liker-offer`, `offers` | `conversations` — the send posts offer messages into each liker's thread |
| `useCreateAuction` | `hooks/auction-queries.ts` | `auctions`, `auction-bids-all` | `invalidateListingSurfaces` + `seller` — the source listing becomes auction-bound |
| `useAcceptHighestBid` | same | auction surfaces + `orders` | `invalidateListingSurfaces` + `seller` + `invalidateWalletSurfaces` — the hammer mints a sale |
| `useCreateCoOwnAsset` (issuance) | `hooks/coown-issuance-queries.ts` | coown assets/positions + `my-listings`/`listing` | `invalidateListingSurfaces` + `seller` — issuance pauses the listing in the same transaction |
| `useBuyoutActions.acceptOffer` | `hooks/coown-queries.ts` | `buyout`, `positions` | `coown.asset`/`coown.activity`/`coown.book` + `invalidateWalletSurfaces` — units and cash both moved |
| `useRespondToVerificationDemand` | `hooks/verification-queries.ts` | `verification-demands` only | `['coown','recourse', assetId]` — the dossier lists demand status |
| `useCreatorAnalyticsPayout` | `hooks/creator-analytics-queries.ts` | earnings only | `invalidateWalletSurfaces` — destination is literally 'wallet' |
| `toggleFollow` (zustand store, can't reach QC) | `store/follows.ts` — **not edited** (outside ownership) | No query propagation — `following-feed`/`connections`/`profile-aggregate` stayed stale | New `src/lib/queryBridges.ts`: `StoreQueryBridges` mounted inside `QueryClientProvider`, subscribes to `useFollows` once and invalidates `following-feed`, `home-feed` (personalized serve input), `connections`, `profile-aggregate` |

### ALREADY-CORRECT (verified, unchanged)

- **`usePlaceBid`** (auction-queries) — auctions board + `auction` detail +
  `auction-bids`/`auction-bids-all` invalidated live; fixture path does the
  optimistic commit + rollback + refresh correctly. Idempotency key intact.
- **`useCancelAuction`** — `invalidateAuctionSurfaces` covers detail/boards/
  my-bids; cancel doesn't change listing sale state, so no listing keys needed.
- **`useWithdrawListingOffer`** (pdp-queries) — `listing-offer` + `offers`;
  a withdrawal doesn't touch listing state.
- **`useSendMessage` / `useSendChatMessage` / `useCreateConversation` /
  `useMarkConversationRead`** (queries.ts) — `conversation` + `conversations`
  both covered (session-keyed where required); optimistic cache writes correct.
- **Bag add** (`useStore.addToBag`/`addManyToBag`) — local persisted store;
  `useBagListings` keys on the joined ids (`['bag-listings', ids]`) so
  membership changes re-key and refetch. No server bag endpoint exists.
- **Save/favourite** (`toggleWishlist`/`toggleSaved`) — optimistic
  write-through + revert via `writeThroughSavedList`; /saved resolves through
  `useListingIds` keyed on the id set. Cross-device sync lands via
  `hydrateSavedLists` on session resolve.
- **Fulfilment handoff** (`useAssertHandoff`) — already invalidated
  `['order', jobId]` + `orders` (the model the other two now follow).
- **Storefront writes** (`useSaveStorefront`, `useStorefrontStatusAction`) —
  `invalidateStorefrontReads` covers editor + shop rail + profile aggregate.
- **Instrument queries** (addresses/methods) — own key factories, correct.
- **Quick replies** (chat-queries) — `quick-replies` key, correct.
- **Co-own order placement / cancel** (components/trading — audit only,
  exemplary): orders + positions + book + ledger + tape + asset + assets +
  activity + wallet root.
- **Checkout payment** (components/checkout — audit only): orders + order +
  listing + listings.
- **`useOffersWorkflow` accept** (components/offers — audit only): orders +
  offers + `listing` + `listings` + `feed` + router to order. Minor gaps for
  the components agent below.
- **Offer writes inside threads** (`useChatOfferActions`, components/inbox —
  audit only): accept → orders + offers + conversation + conversations.
  **Gap:** does not invalidate `listing`/`listings`/`listing-offer`/
  `my-listings` after accept (listing goes sold) — see integration requests.
- **Smart Sell policy writes** — single `setQueryData` on its own key;
  offer-side effects propagate via the offers queries' own refresh paths.
- **`useConnectStripePayout`** — `payout-accounts` only; correct scope.
- **`useBuyoutActions.createOffer`** — buyout key + optimistic username
  backfill; correct.
- **Co-own vote cast / DRIP / price alerts / recourse sign / appraisal /
  verification demand create** — each invalidates its coupled dossier keys.

## 3. `web-vitals`

- `npm install web-vitals@6.2.2 --save-exact` in `web/` — published
  2026-09-14 (19 days before today, 2026-10-03; ≥7-day rule satisfied).
  package.json: `"web-vitals": "6.2.2"`.
- New `src/lib/vitals.ts`: `initWebVitals()` registers onLCP/onINP/onCLS/
  onFCP/onTTFB behind an `armed` guard. **Honest sink posture (searched
  first):** there is no telemetry/analytics lib in `web/src/lib` and no
  vitals-ingestion endpoint in the API contract (backend
  `/creator/analytics/events` is creator product-analytics, not a metric
  sink; no beacon route exists). So: dev logs `console.info('[vitals]', …)`
  with the full Metric payload; production `report` is a documented no-op
  — deliberately not a sendBeacon to a route that would 404.
- Mounted once via `useEffect(() => initWebVitals(), [])` in providers.tsx
  (client component; strict-mode double-mount is safe via `armed`).

## 4. Files changed

- `web/src/app/providers.tsx` — family defaults + vitals mount + bridges mount
- `web/src/lib/queryFamilies.ts` — **new**
- `web/src/lib/queryBridges.ts` — **new** (follows store → QC bridge)
- `web/src/lib/vitals.ts` — **new**
- `web/src/lib/hooks/queries.ts` — order-actions invalidation expansion
- `web/src/lib/hooks/seller-queries.ts` — 9 mutation invalidation fixes
- `web/src/lib/hooks/sell/useSellPublish.ts` — publish invalidation (was none)
- `web/src/lib/hooks/auction-queries.ts` — create/accept-highest-bid
- `web/src/lib/hooks/coown-queries.ts` — buyout accept
- `web/src/lib/hooks/coown-issuance-queries.ts` — issuance
- `web/src/lib/hooks/verification-queries.ts` — demand response → recourse
- `web/src/lib/hooks/creator-analytics-queries.ts` — payout → wallet
- `web/package.json` + `web/package-lock.json` — `web-vitals@6.2.2`

## 5. Verification

- `npx tsc --noEmit` (web/) — **exit 0, clean**
- `npx eslint` on all 12 touched files — **0 errors, 0 warnings**
- No `next build`/`next dev` run per brief. Idempotency keys untouched
  (publishIdRef, offerKeysRef, bid/auction create keys, payout key ref,
  batch-command UUIDs all verified intact).

## 6. Integration requests for orchestrator

1. **components/inbox/useChatOfferActions.ts** (accept path): add
   `invalidateQueries` for `['listing']`, `['listings']`, `['listing-offer']`,
   `['my-listings']` — the accepted offer marks the listing sold; only the
   components-owner should edit that file.
2. **components/offers/useOffersWorkflow.ts** (accept path): same minor gap —
   `['listing-offer']` and `['my-listings']`/`['seller','listings']` aren't
   invalidated (listing → sold on seller surfaces lags one stale cycle).
3. **store-level coupling**: `useStore` wishlist/saved toggles could
   invalidate `['seller','listing-stats']` (watchers count) — not wired;
   `/lib/store/**` is outside my ownership. The `StoreQueryBridges`
   component is the seam if wanted.
4. If a vitals-ingestion endpoint ever lands, `src/lib/vitals.ts` `report()`
   is the single line to change (e.g. `navigator.sendBeacon` to it).
