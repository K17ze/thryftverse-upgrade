# Wave 37 gap registry — consolidated from 6 research tracks

236 dated live sources (2026-10-07) across ebay.md, pinterest.md, depop.md,
live-shopping.md, resale-set.md, craft-psychology.md. Ranked by
impact × contract-readiness; implementation wave mapped below.

## Implementation wave (6 tracks, file-disjoint)

### 37-A — tile media intelligence [eBay F1/F4, Pinterest F3/F11/F4]
Owns: `web/src/components/cards/**`, `web/src/components/feed/masonry/**`,
`web/src/lib/utils/media.ts`, `filters/useResultColumns.ts`,
`web/src/lib/feedPrefs.ts`, `app/explore/page.tsx` band list.
- Multi-photo pager on tiles (dots+arrows, ≤4 imgs, carousel a11y grammar)
- On-tile visual-search affordance → `/search/visual` (hover glyph + sold-tile
  dead-end recovery); overflow-menu entry retained
- Feed aspect-ratio clamp ~1:2.1 display band (PDP unaffected; honest — clamp
  display only, never claim the crop)
- Column-width-anchored column count (~236–280px target) + sizes ladder sync
- Module fatiguing for explore bands (impression counting + decay window +
  reset on engagement)
- lqip on alt/hover AppImage (craft T4)

### 37-B — discovery data contract + filter grammar [eBay F2/F3/F5/F6/F7,
resale F5-F4]
Owns: `web/src/lib/contracts/domain.ts`, `web/src/lib/discovery/**` mapper,
`web/src/lib/filters/**` (filterTypes, facetCounts), `web/src/components/cards/
TileMetadata.tsx`, `web/src/components/search/{RefinementRail,FilterSheet,
SortDropdown}.tsx`.
- `openToOffers` on DiscoveryListingSummary + quiet "or Best Offer" tile line +
  "Open to offers" facet (real data only)
- Delivered-price sort (price + buyer postage, honest tiebreak label)
- Auction row on tiles: `£X · N bids · Ends in h:mm` (auctionEndsAt/bidCount/
  currentBid passthrough — mapper drops them today)
- One demand row (offers>watching>likes, ≥2 threshold, real counts only)
- Free-delivery facet w/ real count + URL codec

### 37-C — PDP depth [Pinterest F8/T2, eBay F10/F11/F12/F14, resale T12-ish]
Owns: `web/src/components/pdp/**` EXCEPT `pdp/Offer*`, `web/src/app/item/**`.
- Terminal related wall: extend similar rail → recirculating masonry seeded by
  item, ≥24, lazy-mounted, basis-stated heading kept
- Desktop inline magnifier on gallery hero (reuse lightbox transform math)
- Always-visible guarantee line under CTA stack ("item or your money back" —
  real protection name only)
- Make offer at peer visual weight to Buy in buy dock
- Seller card: rating/sold/Follow/Message + "More from this seller" rail
- Condition disclosure: canonical definition + seller-notes excerpt
- "Sell one like this" quiet CTA → `/sell?from=<id>` (only if prefill exists;
  else honest stub → /sell)
- `PdpRecentlyViewed` density pass

### 37-D — offers + profile + outfits + moodboard [resale T1/T7, Depop T2/T5/
T6/T11, Pinterest T9]
Owns: `web/src/components/offers/**`, `web/src/components/pdp/Offer*`,
`web/src/components/inbox/OfferCard.tsx`, `web/src/components/profile/**`,
`web/src/components/outfits/**`, `web/src/components/moodboard/**`,
`web/src/components/saved/**`, `web/src/lib/store/moodboards.ts`.
- Offer expiry countdown everywhere (`Nh left` ticking text, live region)
- Negotiation timing grammar (escalating windows; NOT Vestiaire's 1h verbatim)
- Offer-to-likers ≥10% suggested-discount floor chips (contract-gated)
- Binding-offer UI semantics ONLY if contract supports pay-on-accept; else
  document gap honestly, no fake "binding" copy
- Profile: sold-grid trust wall + "N sold" lead stat beside rating
- Outfits: scissors entry point affordance, sold→similar substitution copy,
  static export affordance (if export path exists)
- Like→collection bridge toast (moodboard/collection picker, one extra action)
- Moodboard detail recirculation strip ("find more for this board")

### 37-E — live shopping [live T1/T4/T5/T6/T7/T9/T13]
Owns: `web/src/components/live/**`, `web/src/components/livehost/**`.
- Bid sheet: Custom amount + Max-bid affordances (contract-gated — if
  placeStreamBid can't take explicit amount, UI stays increment-only + report)
- Lot dock: shipping estimate line + "bids are final · Buyer Protection"
- High-bidder masked handle beside standing bid (only if payload carries it)
- Host metrics strip: viewers/orders/sales from LiveRoomEndSummary contract
- Web host chat moderation parity via existing useHostChatModeration
- Seller trust badge on LiveNowCard (contract-gated)
- Shoppable replay rail + ended-screen recovery (next show / follow / replays)
- NO trade-dress copying (no skull styling, no Whatnot swipe bar visuals)

### 37-F — craft primitives + detectors [craft T1/T2/T4/T5/T9/T11-T15]
Owns: `web/src/lib/transitions.ts`, `web/src/lib/vitals.ts`,
`web/src/styles/globals.css` (skeleton shim), `web/src/components/ui/AppImage
.tsx`, `web/scripts/anti-patterns.mjs`, `web/src/components/ui/Skeleton*`,
`web/src/app/accessibility/**`, shared no-results state.
- VT freeze instrumentation (updateCallbackDone→ready → vitals; flag >80ms)
- Skeleton shimmer → compositor transform pseudo-element (off bg-position)
- 3 new anti-slop detectors: entrance-animation-gating-content,
  underline-fill hover, gradient-on-chrome
- `formatPrice`/`formatCount` without `tnum` detector
- Shared no-results pattern (query echo + reset + alternative path)
- EAA Annex V coverage check on /accessibility page (conformance, feedback,
  enforcement) — legal-adjacent, content careful
- duration≥600ms whitelist detector (hero/onboarding only)
- Result-count re-announce on masonry append

## Deferred (flagged, not silent drops)
- Binding offers pay-on-accept (needs payment contract + legal review)
- Sudden-death lot engine mode (backend contract needed)
- Giveaways / flash-sale / video receipts (contract needed)
- Order-book market panel full build (chart contract; next wave)
- Gift Mode surface (new domain; next wave)
- Omnibus was-price semantics + EAA legal text → flag to user, legal-adjacent
- In-app Depop tile confirmation (device pass needed)
