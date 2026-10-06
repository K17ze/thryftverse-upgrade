# W25-D — Member surfaces report

Status: **DONE** — all four requirements implemented, `cd web && npx tsc --noEmit` clean (exit 0, no output).

## 1. Saved sellers → "Members" segment in /saved

- New component `web/src/components/saved/FollowedMembers.tsx`:
  - **Fixture mode**: resolves the persisted `useFollows.followingIds` against `USERS`; each row's meta line is `displayName · N items` where `N` is the real `listingsBySeller(u.id).length` (omitted when 0 or unavailable).
  - **Live mode**: `useInfiniteQuery` on `fetchFollowingList(user.id, cursor)` — same endpoint, 40-row pages and union-seeding of `isFollowing` edges as `profile/ConnectionsView.tsx`; cursor-driven "Load more" with honest retry on page failure.
  - Row grammar mirrors the connections list: `Avatar` 44 + @username + verified badge (fail-closed on `isVerified === true`) + meta + `FollowButton` (sm). Rows deep-link to `/u/[username]`.
  - Full states: guests → sign-in `EmptyState`; pre-hydrate/loading → row-grammar skeleton (`MembersSkeleton`); live error → `EmptyState` with retry; empty → follow-CTA `EmptyState` → /explore; populated tail → `ListEnd`.
- `web/src/app/saved/page.tsx`: `Segment` union + `?section=members` deep-link + tab `{ key: 'members', label: 'Members' }` appended after Searches. Badge count: fixture = resolved follow rows (post-hydration), live = `user.following` (same number the profile Following tab advertises), guests = no badge. The segment renders before the `!mounted` grid-skeleton gate so it gets its own row skeleton.

## 2. Offers entry inside inbox

- `web/src/components/inbox/list/inboxListTypes.ts`: added `INBOX_SURFACE_LINKS` (`[{ key:'offers', label:'Offers', href:'/offers' }]`) — deliberately **not** added to the `Tab` union, since /offers is a dedicated lifecycle surface, not a conversation filter; adding a fake tab would corrupt the `visible` derivation.
- `web/src/components/inbox/list/ConversationListTabs.tsx`: renders surface-link chips (with `offer` icon, `router.push`) ahead of the secondary filter chips in the funnel-governed row; group aria-label updated to "More inbox sections" (mixed links+filters). Minimal honest integration per the brief — no fabricated filtered view.

## 3. "On sale" facet

`Listing.originalPrice` exists (`domain.ts:64`) — a listing is on-sale when `originalPrice > price` (the same evidence the was-price strikethrough and `discountScore` read). Wired as a client-only facet, same contract as `colours` (never forwarded to the wire):

- `filters/filterTypes.ts`: `ListingFilters.onSale`, `EMPTY_FILTERS`, `countActiveFilters`, exported `isOnSale()` predicate, applied in `applyListingFilters`, URL codec (`?sale=1`, param key `sale`), `coerceFilters`.
- `search/facetCounts.ts`: `'sale'` `FacetGroupKey`, relaxed in `baseExcept`, new `saleFacetCount()` (real relaxed-base tally).
- `search/RefinementRail.tsx`: the "Show" group now carries **On sale** + **Sold items**, each with its real count; group stays while any row has a count or selection.
- `filters/useFilterSheetWorkflow.ts` + `filters/FilterSheet.tsx`: `saleCount` wired; "On sale" `CheckRow` in the Show section.
- `search/useResultsChips.ts`: removable "On sale" applied-filter chip.
- `search/useFacetParams.ts`: `onlyPriceChanged` includes `onSale`.
- `search/RefinedResults.tsx`: `displayCount` treats `onSale` like `colours` — over server-ordered sets the honest count is `filtered.length`, not the catalogue `totalCount`. (Only the count block ~line 177-186 touched; the line-242 backdrop area untouched.)
- `lib/store/savedSearches.ts`: `describeFilters` emits "On sale"; `savedSearchKey` includes it so dedupe can't merge sale/non-sale searches. Saved searches replay `?sale=1` exactly.
- `convsearch/ConvSearchClient.tsx`: the sole other `ListingFilters` literal gains `onSale: false`.
- `lib/api/client.ts` intentionally untouched: onSale stays client-only in both modes (colour precedent) so `facetCounts` relaxation sees the un-narrowed set.

## 4. Offers-to-buyers bulk action

- `seller/listingManagementModel.ts`: `bulkOfferable(row)` — `status === 'active'` only (drafts/sold/held can't carry offers).
- `seller/table/BulkActionBar.tsx`: `onOfferToLikers` + `eligibleOfferCount` props; "Send offer to likers" button renders only when exactly **one** eligible row is selected (`OfferToLikersSheet` is per-listing — enabling for multi-select would silently drop rows).
- `seller/ListingManagementTable.tsx`: owns `offerRow` state + mounts the existing `OfferToLikersSheet` (`listing`, `likerCount = row.likes`); the sheet's own mutation (`useSendOfferToLikers` → POST /listings/:id/offers-to-likers live / disclosed demo batch in fixture) is unchanged. No page-level changes needed at `/seller-hub/listings`.

## Verification

- `cd web && npx tsc --noEmit` → exit 0, clean.
- All visual grammar reuses ui/ primitives (Avatar, Chip, CheckRow, EmptyState, Skeleton, ListEnd, FollowButton, Button); no hex colors, no new chrome.

## Concerns / notes for orchestrator

- **Inbox Offers discoverability**: the chip lives in the secondary (funnel-gated) row — honest and minimal, but it's behind the filter affordance. If a reviewer wants it always-visible, hoist `INBOX_SURFACE_LINKS` chips out of the `secondaryOpen` gate.
- **Members badge in live mode** reads `session.user.following`; if the session payload ever lacks `followingCount`, the badge is omitted rather than fabricated (loaded-row count is not used to avoid under-reporting during pagination).
- **"Send offer to likers"** appears only for single-selection of an active row; the sheet honestly disables send at `likerCount === 0`.
- Not touched per do-not-touch list: `layout/MobileTabBar`, `profile/ProfileTabs` (consumed, not edited), `RefinedResults` line ~242 backdrop, `aspectRatio` literals, `fixtures.ts`.
