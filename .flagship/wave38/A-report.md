# Wave 38 — Track A: Backend listing-row projections (live-mode honesty gap)

Closes the wave-37 B-report "Backend projection" gap: web discovery tiles
render `shippingPayer`, `bidCount`/`currentBidGbp`, `auctionEndsAt` and
tolerate `acceptsOffers`/`openToOffers` — but list payloads didn't emit them.

## Wire contract (verified against `web/src/lib/api/mappers.ts`)

`BackendListingRow` reads **camelCase** keys: `shippingPayer`,
`shippingMethod`, `auctionEndsAt`, `bidCount`, `currentBid`/`currentBidGbp`,
`openToOffers`/`acceptsOffers`. Emitted names follow the existing payload
convention (`priceGbp`, `auctionEndsAt`, …). The mission's snake_case names
were DB columns, not wire keys.

## Fields now emitted on every listing-row list payload

| Wire field | Source | Notes |
|---|---|---|
| `auctionEndsAt` | `auctions.ends_at` via live-auction join | already on `/listings`; added everywhere else |
| `bidCount` | `auctions.bid_count` | `null` when no live auction — never a fabricated 0 |
| `currentBidGbp` | `auctions.current_bid_gbp` | `null` when no live auction; on a 0-bid auction it is the real starting ask (NOT NULL column) |
| `shippingPayer` | `listings.shipping_payer` | real column; same field the detail payload emits |
| `shippingMethod` | `listings.shipping_method` | real column; the web row type reads it |

Join posture everywhere: `LEFT JOIN auctions … ON listing_id = l.id AND status = 'live'`
— identical to the pre-existing `/listings` `a` join (≤1 live auction per
listing holds in seed data and by the auction lifecycle).

## Deliberately NOT emitted (honest omission, per mission)

- **`acceptsOffers`/`openToOffers`** — no `listings.accepts_offers` column
  exists and there is no per-listing opt-out rule in the schema (checked
  `\d listings`, migrations, `listingOffers.ts` create path). The web
  derives offerability from status via `listingOpenToOffers()` — emitting
  nothing is the honest answer.
- **Declared postage price** — the schema has no per-listing postage-price
  column. Postage is quote-priced at checkout (`orders.postage_fee_gbp`,
  `quote_snapshot.postage`, `commerce_shipping_quotes`). No list-level price
  exists to project, so none is emitted (`shippingPrice` stays absent on
  the wire).

## Endpoints updated

| Endpoint | File | Change |
|---|---|---|
| `GET /listings` | `src/index.ts` (~17728 SELECT, ~17855 map) | +`shipping_method`/`shipping_payer` cols, +`a.bid_count`/`a.current_bid_gbp` on existing live join |
| `GET /search/listings` (FTS **and** trgm-fallback legs) | `src/routes/searchExtended.ts` | unconditional `live_a` join; new columns on both SELECTs; `SearchListingItem` + `toPromotedSearchItem` emit the fields |
| Sponsored slots | `src/lib/promotionServing.ts` | `fetchPromotedListingsForQuery` SELECT + `PromotedListingRow` carry the same projection — a promoted auction renders identical market truth |
| `GET /feed/home`, `/feed/trending`, `/feed/following/listings`, `/feed/discover` | `src/routes/feed.ts` | same projection; `ListingSummary` gains optional fields; `toPromotedListingSummary` too |
| `GET /listings/:id/related`, `GET /listings/:id/recommendations` (all sections via shared `fetchCandidates`), `GET /users/:userId/listings` | `src/index.ts` | same projection (the last two are the same row shape consumed by `mapBackendListings`) |

### Semantic fix bundled with the search change

`/search/listings?sort=ending_soon` previously joined **all** auctions
(`a.status` unfiltered) and ordered by `a.ends_at` — an ended auction's
past timestamp could rank an active listing first, and multi-auction
listings duplicated rows. The sort now orders by `live_a.ends_at` — the
same live-auction timestamp the tile renders. `evalFixturePool` was
extended to emit the new legs as null (corpus has no auctions).

### Bug found & fixed during live verification

`GET /users/:userId/listings` used unqualified `seller_id = $1` /
`status = $n` WHERE fragments — the new `live_a` join made them ambiguous
(42702). Qualified to `l.seller_id` / `l.status`.

## Verification

- `npx tsc --noEmit` — clean.
- `node --import tsx --test`: searchExtended (8), promotions (30+),
  evalFixturePool (10), listingMarket, priceHistogram,
  sellerReachDistribution, searchScoped, infraOps, orderFulfilment —
  **137 node:test pass, 0 fail**; vitest listingSort 9/9.
- The docker API (:4000) serves the image's built `dist/` (no source
  mount), so the update was verified by booting the working tree with
  `tsx` on :4200 against the **same docker postgres/redis** — identical
  data and code path. Docker Desktop crashed mid-session and was
  relaunched; the stack came back healthy.

### Live evidence (port 4200, same DB as :4000)

`GET /listings?limit=3` — items:
```json
{"id":"seed_l15","auctionEndsAt":"2026-10-10T11:59:09.874Z","bidCount":0,"currentBidGbp":5500,"shippingMethod":"tracked","shippingPayer":"seller"}
{"id":"seed_l8","auctionEndsAt":"2026-10-07T23:59:09.848Z","bidCount":4,"currentBidGbp":340,"shippingMethod":"tracked","shippingPayer":"seller"}
{"id":"seed_l16","auctionEndsAt":null,"bidCount":null,"currentBidGbp":null,"shippingMethod":"tracked","shippingPayer":"buyer"}
```

`GET /search/listings?q=bag&limit=5` — FTS path:
```json
{"id":"seed_l8","auctionEndsAt":"2026-10-07T23:59:09.848Z","bidCount":4,"currentBidGbp":340,"shippingPayer":"seller"}
{"id":"seed_l15","auctionEndsAt":"2026-10-10T11:59:09.874Z","bidCount":0,"currentBidGbp":5500,"shippingPayer":"seller"}
{"id":"seed_l14","auctionEndsAt":null,"bidCount":null,"currentBidGbp":null,"shippingPayer":"seller"}
```

`GET /search/listings?q=jacquemuss` (trgm fallback leg) — same fields.
`GET /feed/discover?limit=4` — listing units carry them; poster units
absent by type (correct). `GET /listings/seed_l16/related` and
`GET /users/seed_u1/listings` verified — real bid rows on auctioned
listings, `null` on fixed-price rows.

## Files changed

- `backend/api/src/index.ts` — `GET /listings`, `/listings/:id/related`,
  `/listings/:id/recommendations` (`fetchCandidates`+`mapToListingItem`),
  `/users/:userId/listings` (+ WHERE qualification fix)
- `backend/api/src/routes/searchExtended.ts` — both query legs, item
  maps, `SearchListingItem`, `toPromotedSearchItem`, `ending_soon` sort
- `backend/api/src/lib/promotionServing.ts` — `PromotedListingRow`,
  serving SELECT, row map
- `backend/api/src/routes/feed.ts` — `ListingSummary`, all four listing
  projections, `toPromotedListingSummary`
- `backend/api/src/search/evalFixturePool.ts` — projected-row fidelity

## Notes for the orchestrator

- **Deploy:** the :4000 container runs built `dist/` — the new fields
  reach the deployed API on next image build/restart. No migrations
  involved; the projection is read-only on existing columns.
- No reindex needed — search hydration is pure postgres; no meilisearch
  facet carries these fields.
- Still uncovered by design: `/feed/following` (activity entries, not
  tiles) and conversational-search cards (different payload shape).
  Search cache (redis) is shape-agnostic — stale pages simply lack the
  fields until TTL/SWR; harmless.
