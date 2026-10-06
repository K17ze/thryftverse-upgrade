# W27-B — Public bid/ask market-data book — Report

## Outcome: SCOPED DOWN (per-listing book) — brief's fallback path taken

**Reason:** No repeatable catalog/SKU entities exist. Verified across the
schema (348 migrations): `catalogImports` is an *importer saga* — it pulls a
seller's listings in from eBay/Depop/Vinted and publishes them as ordinary
`listings` rows (`catalog_import_items.draft_listing_id`); there is no
product/catalogue node, no SKU, no quantity, no variants that multiple
listings could aggregate under (`listings` = unique one-offs;
`listings.attributes` are per-listing traits, not a shared product key).
A StockX-style aggregate book would be exactly 1-deep, so the honest unit of
aggregation is the listing itself — the brief's documented fallback.

## What shipped

### API — `GET /listings/:listingId/market` (public, read-only)

New registrar `registerListingMarketRoutes({ app, readDb })` in
`backend/api/src/routes/listingMarket.ts`. One round-trip serves the whole
book; every field is a real row or a public aggregate:

```json
book: {
  ask:    { status, priceGbp, originalPriceGbp, listedAt }
  bid:    { openOfferCount, auctionCount,
            auction: { auctionId, status, currentBidGbp, bidCount,
                       startingBidGbp, buyNowPriceGbp, reserveMet,
                       startsAt, endsAt, settledAt, paidAt } | null,
            recentBids: [{ amountGbp, createdAt, retracted }] }
  sales:  { platformSaleCount, lastSale: { priceGbp, soldAt, channel } | null,
            items: [...], soldOffPlatform }
}
```

Privacy contract (enforced at the query/serializer layer):

- **Pending offers are private** — chat negotiations surface as a COUNT
  (`COUNT(*)` only; the query never selects `offer_price_gbp`/`buyer_id`).
- **No bidder identity** — `recentBids` selects only amount/createdAt/
  retraction flag even though `/auctions/:id/bids` emits masked usernames.
- **No proxy ceilings / reserve price** — `max_bid_gbp` never selected;
  reserve is emitted as a `reserveMet` boolean only (eBay posture).
- **Visibility** — book served only for `active`/`sold` listings (the
  listing-detail public posture); draft/paused/deleted/risk_pending 404 so
  the endpoint can't probe their existence.
- **Honest empty** — an inactive market returns zeroed aggregates; an
  external sale reports `soldOffPlatform: true` with no fabricated price.
- Sales only count completed-money orders
  (`paid`/`shipped`/`delivered`/`completed`); auction-settled sales are
  tagged `channel: 'auction'` via `orders.auction_id`.

### index.ts — minimal additive diffs (3 hunks)

1. Import `registerListingMarketRoutes` (after `registerListingInteractionRoutes` import).
2. `isPublicRoute` allowlist: `GET /^\/listings\/[^/]+\/market$/` with a
   comment pinning the public-aggregates-only rationale.
3. `registerListingMarketRoutes({ app, readDb })` beside the interaction
   registrar. No route collisions (`/listings/:id/market` vs the
   single-segment `/listings/:id` detail and existing sub-routes).

### Web PDP — "Price history & market" section extended (live + fixture)

- `web/src/lib/hooks/pdp-market-queries.ts` — new `useListingMarketBook`
  hook: wire types, `normalizeMarketBook` (defensive null-safe mapping),
  `fixtureMarketBook` derived from the bundled `AUCTIONS`/`AUCTION_BIDS`/
  `ORDERS` datasets (which genuinely model a listing's auction run and
  completed orders; offers aren't modelled → count honestly 0).
- `web/src/components/pdp/PdpMarket.tsx` — additive ledger rows in the
  existing hairline `<dl>` grammar: `Current bid £196 · 9 bids` (deep-links
  to `/auctions/:id`, notes "Ends in 2h"/"Reserve not met"), `Latest bids`
  (£-amount triple, live bids only), `Open offers N`, `Sold for £X`
  (channel + real date), `Sold off-platform`. Skeleton gate extended for
  the book read; self-omit rule now requires an empty book too.
- `web/src/lib/queryFamilies.ts` — `['listing-market-book']` registered in
  `FOCUS_REFETCH_FAMILIES` + `LISTING_SURFACE_ROOTS` so offer accept /
  auction settle writes revalidate the book.

## Files changed

- `backend/api/src/routes/listingMarket.ts` (new)
- `backend/api/src/routes/listingMarket.test.ts` (new — 5 node:test cases)
- `backend/api/src/index.ts` (3 additive hunks)
- `web/src/lib/hooks/pdp-market-queries.ts` (additive section + imports)
- `web/src/components/pdp/PdpMarket.tsx` (book rows + link affordance)
- `web/src/lib/queryFamilies.ts` (2 registrations)

## Verification

- `backend/api`: `npx tsc --noEmit` — clean.
- `backend/api`: `node --import tsx --test src/routes/listingMarket.test.ts`
  — 5/5 pass (404s, visibility gate, honest-empty, privacy-leak assertions,
  external-sale). `routeRegistration.smoke.test.ts` — all pass (the ioredis
  ECONNREFUSED noise is pre-existing: that file imports modules that open
  Redis connections; unrelated to this change).
- `web`: `npx tsc --noEmit` — clean; `npx eslint` on the three touched
  files — clean.

## Concerns / follow-ups for the orchestrator

1. **Sibling sub-reads are auth-gated** (`price-history`, `sold-comparables`,
   `qa-summary` are NOT in `isPublicRoute` — guests get 401 and the PDP
   quietly omits those rows). `/market` is deliberately public since every
   field is a public aggregate; if the campaign wants uniform posture, the
   siblings could be allowlisted the same way — flagged, not changed.
2. **Open-offer count is a judgement call**: brief permits "public
   aggregates" while barring pending-offer detail. A bare count is the
   minimal bid-depth signal (Depop "N people want this" analog); amounts
   and identity stay private. Easy to drop the row if reviewers disagree.
3. **Overlap watch (W27-A)**: I read `auctions`/`auction_bids` tables in a
   new route file only — no edits to `routes/auctions.ts` or auction
   handlers. If W27-A adds columns my SELECT touches (`status`,
   `current_bid_gbp`, `bid_count`, `settled_at`, `paid_at`,
   `reserve_price_gbp`, `buy_now_price_gbp`, `starts_at`, `ends_at`), the
   book degrades only if the columns are renamed/dropped.
4. **readDb**: the book is served from the read replica — counts can lag a
   transaction or two behind the primary. Acceptable for an aggregate
   read; no caching added (matches existing pattern).
