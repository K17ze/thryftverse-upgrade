# W25-D — Member surfaces: saved sellers, offers inbox tab, on-sale facet (web)

Source: eBay doc §2.12 saved-seller primitive; Depop doc §2.4 "On sale" facet + offers-in-inbox; eBay §2.12 offers-to-buyers as bulk table action.

## Requirements

1. Saved sellers in /saved: `web/src/app/saved/page.tsx` currently has segments (favourites/saved/boards/searches, ~line 46). Add a "Members" segment listing followed sellers via the existing follow endpoints (find `fetchFollowingList` or equivalent under web/src/lib or services). Row grammar: avatar + @username + display name + real item count if available + follow state; reuse existing row primitives; include skeleton + honest empty state. Wire into the existing segment mechanism only.
2. Offers entry inside inbox: the inbox type list lives in `web/src/lib/inbox/inboxListTypes.ts` (~lines 3-29: All/Buying/Selling/Requests + secondary chips). Add an "Offers" entry that deep-links to /offers (dedicated surface exists) or wires a real filtered view — inspect the mechanism first and choose the minimal honest integration.
3. "On sale" facet: add an on-sale filter to the shared filter model (web/src/components/filters/filterTypes.ts + where facets are declared — RefinementRail/FilterSheet), applied client-side over loaded results like facetCounts.ts does — a listing is on-sale when its original/compare-at price exceeds the current price. Find the field name on the Listing type first; if no such field exists in the payload, mark this item BLOCKED in the report instead of fabricating.
4. Offers-to-buyers as bulk action: `web/src/components/seller/ListingManagementTable.tsx` action bar has Edit/Pause/Resume/Delete. Add "Offer to interested members" — if OfferToLikersSheet is per-listing, enable for single selection at minimum; check the sheet's props first.

## Constraints
- DESIGN-SYSTEM.md grammar; reuse ui/ primitives; skeleton + empty + error states for async.
- i18n via the same mechanism sibling code uses.
- Do NOT touch: layout/MobileTabBar, profile/ProfileTabs, RefinedResults line ~242 backdrop area (W25-C), aspectRatio literals (W25-F).
- Verify: `cd web && npx tsc --noEmit` clean.
- Report file: `.flagship/wave25/D-report.md`; return status, files changed, test summary, concerns.
