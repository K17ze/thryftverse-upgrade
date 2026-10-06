# Fix 2 — Minor Residuals Report (rereview-auctions-fix1.md N1, N4)

## Status: complete — both items addressed, `npm run typecheck` clean (exit 0)

## N1 — AUTHORITATIVE_BOUNDARIES.md winner tie-break doc drift

**File:** `backend/api/src/docs/AUTHORITATIVE_BOUNDARIES.md`

Both stale references to `ORDER BY amount_gbp DESC, created_at ASC, id ASC`
updated to `ORDER BY amount_gbp DESC, id DESC`, matching the code at
`workers/handlers/auctionSweepHandler.ts:109` and `:306`,
`routes/auctions.ts:1962`, `index.ts:37945` and `:38940`, and the index in
`db/migrations/342_auction_proxy_bids.sql:19`.

- Line ~67 (Auction Ordering and Integrity boundary bullet): prose rewritten
  to say ties resolve to the newest row id — equal-amount rows are proxy
  defence/advance inserts sharing a `created_at`, so the newest row is the
  armed-ceiling holder (mirrors the code comment at auctionSweepHandler.ts:100-103).
- Line ~271 (File Reference table, Auction ordering guard column): ORDER BY
  clause updated, minimal diff.

## N4 — mobile type drift in `frontend/src/services/marketApi.ts`

Wire shapes verified against emitters before typing:

| Endpoint | Emitted fields |
|---|---|
| `POST /auctions/:id/bids` + stored idempotent replay (`index.ts:38318-38328`, `38177-38188`) | `isProxy: boolean`, `maxBidGbp: number \| null` |
| `GET /users/me/auction-bids/lookup-by-key/:key` (`routes/auctions.ts:610-617`) | `isProxy: boolean`, `maxBidGbp: number \| null` |
| `GET /auctions/:id/bids` rows (`index.ts:37693-37705`) | `isAuto: boolean` (+ `bidderUsername`) |
| Detail `auction` object (`index.ts:39109`, `38984-38986`) | `viewerMaxBidGbp: number \| null` |
| Detail `bidActivity` rows (`index.ts:39132-39140`) | `isAuto: boolean` |
| Buy-now `bid` (`index.ts:38702-38708`) | none of the new fields |

Changes (types only, no UI):

- `MarketAuctionBid` — added `isProxy?: boolean`, `maxBidGbp?: number | null`,
  `isAuto?: boolean`. All optional: this shared bid-row type is used by
  `placeAuctionBid`, `lookupAuctionBidByIdempotencyKey`, `listAuctionBids`,
  and `BuyNowResult.bid`, which emit different subsets.
- `AuctionBidActivity` — added `isAuto: boolean` (required; the wire emits it
  unconditionally on every detail `bidActivity` row).
- `AuctionDetail` — added `viewerMaxBidGbp?: number | null` (key always
  emitted; value null when auction isn't live or viewer has no bid). Optional
  per file convention for newer fields (`auctionSequence?`, `fulfilment?`,
  `buyerProtection?`) — a required field would have broken two test fixtures
  (`product01UnifiedDetailContract.test.ts:58`, `auctionUpgrade.test.ts:83`).

## Typecheck

`npm run typecheck` (`tsc --noEmit`) in `frontend/` — **exit 0, no errors**.

## Concerns / pre-existing drift noted (not in scope, not changed)

1. `GET /users/me/auction-bids/lookup-by-key/:key` does **not** emit
   `bidderId` on the returned `bid` (`routes/auctions.ts:610-617`), but
   `MarketAuctionBid.bidderId` is a required `string`. Pre-existing mismatch;
   left untouched per surgical scope. Flag for a future pass — either emit
   `bidderId` from the lookup or split a dedicated lookup-bid type.
2. `GET /auctions/:id/bids` rows also emit `bidderUsername` (`index.ts:37699`)
   which `MarketAuctionBid` does not declare. Harmless (extra wire field is
   ignored), but the field is unavailable to consumers typed off
   `listAuctionBids`.
3. The detail `auction` object emits `viewerHighestBid` (`index.ts:39108`)
   which `AuctionDetail` does not declare. Same drift category.
4. `GET /users/me/auction-bids` (`MyAuctionBid`) emits none of
   `isProxy`/`maxBidGbp`/`isAuto` — no change needed; the "my-bids/bid-row
   type" phrasing maps to `MarketAuctionBid`, which covers the rows that do
   emit these fields.
5. A sibling copy of these files exists under
   `.kilo/worktrees/spotless-scaffold/`; edits were applied to the main repo
   only, per task scope.
