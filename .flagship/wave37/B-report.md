# Wave 37 — Track B report (discovery contract, filter system, tile metadata)

Scope: the owned files as named, adjusted for reality — `web/src/lib/discovery/**` and `web/src/lib/filters/**` don't exist; the discovery mapper is `web/src/lib/api/mappers.ts` and the filter system is `web/src/components/filters/` + `web/src/components/search/facetCounts.ts`. Two compile-forced edits outside the list (`client.ts` sort-wire records, `ConvSearchClient` filters literal) plus fixture data — all documented below. No commits.

## Wire audit — what the backend actually carries (verified, not inferred)

| Field | `GET /listings` (browse) | `GET /search/listings` | `GET /listings/:id` | `/users/:id/listings` | `/auctions*` |
|---|---|---|---|---|---|
| `auctionEndsAt` | ✅ `a.ends_at` (live auctions join, index.ts ~17825) | ❌ not selected (searchExtended.ts ~331) | ❌ | ❌ | ✅ |
| `bidCount` / `currentBid` | ❌ join selects `ends_at` only | ❌ | ❌ | ❌ | ✅ (`bid_count`, `current_bid_gbp`) |
| offerability flag (`acceptsOffers`/`openToOffers`/…) | ❌ **no field anywhere** — no `accepts_offers` column, no autoAccept exposure | ❌ | ❌ | ❌ | n/a |
| `shippingPayer` | ❌ not in items | ❌ | ✅ (listing + commerce block) | ✅ | n/a |
| `shippingPrice` | ❌ **no `shipping_price` column exists in the DB** — never carried on any wire | ❌ | ❌ | ❌ | n/a |
| `activeOfferCount` / `collectionSaveCount` | ❌ | ❌ | ✅ (`engagement` rollup) | ✅ **owner-gated only** (comment: "participant-private… never emitted on the public storefront") | n/a |
| `likes` | ✅ `like_count` | ❌ | ✅ engagement | ✅ owner-gated | n/a |

Consequence: offers have no per-listing opt-out on the wire — the PDP renders "Make an offer" unconditionally on every buyable listing (`PdpActions.tsx:175–184`), so offerability is a **platform rule**, not a listing attribute. `listingOpenToOffers` derives it honestly; a future wire flag (`openToOffers`/`acceptsOffers`) is read tolerantly and wins.

## F2 — Offerability (`openToOffers`) — DONE, derived honestly

- `domain.ts:106` — `Listing.openToOffers?: boolean | null` (wire-carried when declared); `domain.ts:198` — `DiscoveryListingSummary.openToOffers?: boolean | null`; `domain.ts:230` — `listingOpenToOffers()` helper: buyable-status gate (`sold/paused/reserved/deleted/removed/draft` excluded), wire `false` honoured; `domain.ts:280` — mapper resolves it.
- `mappers.ts:97–98, 374–379` — `acceptsOffers`/`openToOffers` read tolerantly from `BackendListingRow` (absent today → `null`, not fabricated).
- Tile (`TileMetadata.tsx:118–122, 183–193`): quiet `or Best Offer` meta line under the price when `openToOffers === true` — suppressed on auction tiles (the market-state row owns the slot; offer-on-live-auction isn't a proven flow to advertise). On the fixture catalogue that's ~25 tiles — the flag is *uniformly true* on this platform, so the row is a capability advertisement, not a discriminator (worth revisiting only if a real per-listing flag ships).
- Facet: "Show → Open to offers" in both surfaces — `RefinementRail.tsx:250–253` (real `offersFacetCount`), `FilterSheet.tsx:218–230`; predicate in `applyListingFilters` (`filterTypes.ts:262`); URL `?offers=1` round-trips (`filterTypes.ts:396, 449, 477`); saved-search replay via `coerceFilters` (`filterTypes.ts:517`, absorbs `acceptsOffers` alias). Verified live: rail shows "Open to offers 27".

## F3 — Delivered-price sort — DONE (client-only, honest tiebreak)

- `SortKey` + `'delivered-asc'` (`filterTypes.ts:30, 48`), label "Price + delivery: Low to High" (`SortDropdown.tsx:31`); plain `price-asc`/`price-desc` untouched.
- `sortListings` (`filterTypes.ts:357–366`): `deliveredPrice` = sticker + buyer postage (`shippingPayer==='seller'` → +0; declared `shippingPrice` added when carried). Tiebreak `postageCertainty` (`filterTypes.ts:312`): seller-covered < declared < undeclared — unknown postage never poses as £0 at equal totals.
- Wire maps: `'delivered-asc' → 'price_asc'` in both `SEARCH_SORT_WIRE`/`BROWSE_SORT_WIRE` (`client.ts:81–99`) — nearest honest server order; client re-sorts the loaded set (same contract as `discount-desc`).
- **Live-mode caveat:** `shippingPayer`/`shippingPrice` aren't on list payloads → in live mode the key degenerates to sticker order until the backend projects them. Reported below.

## F5 — Auction row on tiles — DONE (contract-gated)

- `Listing.bidCount`/`currentBid` (`domain.ts:99–100`); summary pass-through `auctionEndsAt`/`bidCount`/`currentBid` (`domain.ts:192–194, 277–279`); `mappers.ts:91–93, 372–373` reads `bidCount`/`currentBid`/`currentBidGbp` tolerantly.
- `TileMetadata.tsx` `auctionMeta` (lines 28–69): `£X · N bids · Ends in h:mm` — each leg renders only when carried (browse wire emits `auctionEndsAt` alone → "Ends in …" with no fabricated bids). Shared grammar: `URGENT_MS` + `formatClock`/`formatDuration` from the auctions board (`AuctionCountdown`, `fixtures-auctions`); tones `<5m → semibold danger`, `<1h → warning`, else muted; past end → "Ended". `suppressHydrationWarning` on the time text (snapshot, not a live clock — the `timeAgo` precedent).
- Tile still deep-links `/item/:id` — the wire projects no `auctionId`, so `/auctions/:id` linking isn't possible without a backend field (reported).
- Verified live on /browse: "£132 · 14 bids · Ends in 46:59" (warning tone) and "£244 · 6 bids · Ends in 3h 11m".

## F6 — Demand row — DONE

- Summary gains `activeOfferCount`/`collectionSaveCount` (`domain.ts:202–203`, mapper `:281–282`) — `Listing` already carried them via the engagement rollup.
- `TileMetadata.tsx:106–117` — one signal per tile: `N offers on the table` ≥2 → `saved to N boards` ≥2 → heart `N` likes ≥2 (PDP `signalLine` vocabulary; the lone-like row is noise and no longer renders — per spec's ≥2 rule). Verified: "3 offers on the table", "saved to 9 boards".
- Live honesty: public list wires don't project offer/save counts (owner-gated on storefront, detail-only) → tiles show likes when ≥2, else nothing. No fabricated counts.

## F7 — Free-delivery facet — DONE

- `hasFreeDelivery` predicate (`filterTypes.ts:210`) — `shippingPayer==='seller'` (the W30-A order-write truth) or a declared £0 with no payer flag (fixture-only shape; live rows can't produce it since no `shipping_price` column exists — no DATA_MODE fork needed). `TileMetadata` now shares it (`:89–92`), so tile claim = facet count by construction.
- Filter field `freeDelivery`, `applyListingFilters` gate (`:262–265`), facet `freeDeliveryFacetCount` (`facetCounts.ts:288`), rail + sheet rows, URL `?freeship=1` (`:397, 452, 478`), `coerceFilters` (`:518`, `freeShipping` alias). Verified: `/browse?freeship=1` → "3 items", 3 tiles, count 3 on the facet.

## Bonus fix inside owned file

`TileMetadata` footer `<p>` → `<div>` — `Avatar` renders a `<div>` inside it; the invalid nesting was a pre-existing hydration warning on every `showSeller` tile (Track C flagged it as cards-scope — the file is mine, so it's fixed). Console now clean on /browse, /search, /item.

## Files changed

Owned-scope:
- `web/src/lib/contracts/domain.ts` — fields + helper + mapper (`:94–106, 126–127, 192–203, 216–236, 277–282`)
- `web/src/components/filters/filterTypes.ts` — sort key, predicates, filters, codec (`:30, 48, 112–119, 132–133, 147–148, 210–228, 262–265, 298–320, 357–366, 396–397, 449–452, 477–478, 517–518`)
- `web/src/components/search/facetCounts.ts` — group keys, baseExcept, two count fns (`:33–34, 94–107, 275–293`)
- `web/src/components/search/RefinementRail.tsx` — Show group (`:25, 237–287`)
- `web/src/components/search/SortDropdown.tsx` — label (`:31`)
- `web/src/components/filters/FilterSheet.tsx` — Show section (`:85–86, 195–256`)
- `web/src/components/filters/useFilterSheetWorkflow.ts` — counts (`:11, 104–113, 133–134`)
- `web/src/components/cards/TileMetadata.tsx` — auction row, offer line, demand row, hydration fix

Scope-adjacent (required or reported):
- `web/src/lib/api/mappers.ts` — the actual "discovery mapper" (`:91–98, 372–379`)
- `web/src/lib/api/client.ts` — `Record<SortKey,string>` maps needed the new key to compile (`:81–99`); comment updated
- `web/src/components/search/useFacetParams.ts` — `onlyPriceChanged` now compares the new fields (`:35–36`) — codec correctness
- `web/src/components/convsearch/ConvSearchClient.tsx` — complete `ListingFilters` literal (`:90–93`) — compile
- `web/src/lib/data/fixtures.ts` — real fields for honest fixture exercise: l2 buyer postage, l4/l10 live auction lots, l5/l9 `shippingPayer:'seller'`, l6 `activeOfferCount:3`, l7 `collectionSaveCount:9` (`:218–219, 262–264, 285, 308, 331, 374, 397–399`)

New file: `web/_w37-browse-shots.mjs` (audit capture script, untracked — same `_w33-*` convention).

## Out-of-scope needs (for the orchestrator)

1. **`RefinedResults.tsx:198`** — the client-sort exception `serverOrdered && sort !== 'discount-desc'` must also exempt `'delivered-asc'`; in live mode the label would otherwise claim a delivered-price order while the grid keeps server sticker order. One-line change.
2. **`RefinedResults.tsx` `displayCount` (~:208)** — client-only facet honesty: add `filters.openToOffers || filters.freeDelivery` to the `(colours || onSale)` branch so the heading reports the filtered subset, not the catalogue total.
3. **`useResultsChips.ts`** — add chips for `openToOffers` ("Open to offers") and `freeDelivery` ("Free delivery") so applied facets are removable from the toolbar (currently removable only via rail/sheet; `countActiveFilters` already counts them).
4. **Backend projection (to make live mode honest):** `GET /listings` and `GET /search/listings` should emit `shipping_payer` (+ a declared postage price column if one is added), `bid_count`/`current_bid_gbp` from the auctions join (already joined for `ends_at` — cheap add), and optionally `accepts_offers` if a per-listing opt-out ever ships. A `delivered_price` sort enum would let the server own the order and remove caveat (F3-live).
5. **`auctionId` on list rows** — tiles can't deep-link `/auctions/:id` today; they keep `/item/:id`.

## Verification

- `npx tsc --noEmit` — clean.
- `npx eslint` on all 13 touched files — clean.
- `node scripts/anti-patterns.mjs` — 14/14 enforced detectors clean; report-only warnings unchanged.
- Live probes (fixture mode, :3021): auction rows render both tones; demand rows render; "or Best Offer" on buyable tiles; `?freeship=1` narrows to the real 3; `?sort=delivered-asc` labels + reorders; "Show" facet counts real (On sale 15 / Open to offers 27 / Free delivery 3 / Sold items 0); **zero console errors**.
- Captures: `research/audit-views/wave37-live/{1440,390}-browse{,-freeship,-delivered}{,-fold2}.png`.
