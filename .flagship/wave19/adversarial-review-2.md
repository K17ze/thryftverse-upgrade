# Adversarial Review — Round 2 (commits ad7cda39…b5a77da7) — RESOLVED

Fresh-context review of the save-search / notification-banner / auction-wire
wave. Verdict: FIX-FIRST (one P1). All findings addressed in `350ae111`.

## Findings → Resolution

### P1 — Save-search on /category + /browse failed 100% in live mode
Backend `createSavedSearchSchema` required `query: min(1)`; category-scope
saves legitimately carry `query: ''` (scope rides `filters.categories`).
Deeper mismatch found during repair: web POSTs the plural ListingFilters
vocabulary (`categories`, `conditions`, `priceMin/Max`) while the server-side
matcher only evaluated the native singular shape — passthrough silently
absorbed them, so any filter-only save would have alerted on EVERY listing.

**Fix:** schema now accepts `query: ''` and refines "query OR ≥1 matchable
filter" (rejects everything-subscriptions); the matcher unions both
vocabularies per field (conditions, categories, price bounds); `sort`,
`includeSold`, `colours` are excluded from the matchable set (ordering,
irrelevant to new listings, no colour column respectively); match
notifications label query-less saves by their strongest facet instead of
`""`; `useSaveSearch` gains an `onError` toast so every surface reports a
rolled-back save; `coerceFilters` gains singular fallbacks so native-saved
rows describe/replay correctly on web.

### P2 — My-bids silently truncated at server default 30
The board never sent limit/cursor; the route also filtered status AFTER
LIMIT so scoped pages under-filled. **Fix:** bid-state predicates moved into
SQL (`live` = not cancelled/settled, ends_at ahead; won/lost on
winner_bidder_id over non-live rows); service returns `{items, nextCursor}`
at limit=60; `useMyBids` → `useInfiniteQuery` with flattened pages; the
"Load older bids" affordance sits OUTSIDE the StateGate so an empty tab can
still page deeper.

### P2 — /auctions/home world + seller counts read bounded rail windows
`availableCount`/`sellerSummary` counted rows inside LIMIT 20–30 rails.
**Fix:** two grouped `COUNT(*)` queries join the parallel batch — per-category
availability (live ∪ upcoming) and per-lifecycle seller counts.

### P3 — Resolved
- My-bids post-end polling keyed the canonical lifecycle ('ended' is not a
  POST_END key) → now keys the raw `auction.status`.
- Realtime `notification.queued` payloads lacked `actorUsername` → resolved
  once in `queueUserNotification` publish path (covers every emitter, not
  just follow) — follow-type toasts now carry the View action.
- `memberSince` rendered raw ISO when `user.createdAt` absent → routed
  through `formatMemberSince`.
- Stale `SortMenu` comment + toast-cap comment corrected.

### Verified clean by reviewer (kept)
Toast dedup claims, BrowseClient strip+re-inject, CategoryClient savedScope,
badge dedup/cache non-poisoning, orders-join safety on the my-bids wire.

## Additional live dead zones fixed in the same pass
- Home like→suggest affinity resolved persisted ids via fixture
  `listingById` — silently dead on live ids → `useListingIds` (capped 80).
- `MoodboardCompareSheet` mini canvases resolved snapshot ids via fixture —
  blank in live → same resolver.
- Review rows linked `/u/*` only when the fixture catalogue resolved the
  reviewer id → `Review.reviewerUsername` carried through the wire mapper;
  fixture lookup is the fallback only.

## Gates
web tsc clean · backend tsc clean · eslint clean (19 files) · next build
green (112 routes) · prod smoke 9/9 routes 200 · save-search chip renders
on /category/women.

## Post-resolution addendum
- Native badge-count matcher extended to the web vocabulary
  (categories/conditions/priceMin-priceMax) — cross-saved rows badge
  honestly on mobile too (2a936c1f; NUL-byte sentinel corrected in
  33b45db9).
- Contract harness: `tile-heart-visible-desktop` now hovers before
  asserting — the heart is intentional Vinted reveal grammar
  (a3615155). Full suite 17/17.
- Backend matcher + schema covered by 3 new tests (filter-only save,
  plural vocabulary, sort-only rejection) — 20/20 (9fe6c176).
