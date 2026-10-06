# W26-E — Copy/truth residuals report

Status: DONE

## 1. Wallet-history stale auction fee — FIXED (was untruthful, now removed)

**Finding.** `GET /users/:userId/market-history` (backend/api/src/index.ts,
the UNION arm over `auction_bids` scoped `WHERE ab.bidder_id = $1`) projected

```sql
CASE WHEN a.status = 'ended' AND a.winner_bid_id = ab.id
     THEN ROUND(ab.amount_gbp * AUCTION_PLATFORM_FEE_RATE, 2)
     ELSE NULL END AS fee_gbp
```

i.e. a 3% fee on the **bidder's own** winning bid. The ledger never posts
such a debit against the bidder:

- Competitive win: the winner-pay order is written `subtotal_gbp =
  winningBid − platformFee`, `buyer_protection_fee_gbp = platformFee`,
  `total_gbp = winningBid` (backend/api/src/routes/auctions.ts:1051–1106,
  "the platform fee is carved out of it"). Settlement enforces
  `intent.amount_gbp == current_bid_gbp` (`amount_mismatch` guard,
  auctions.ts:274) and posts `auction_buyer_charge` for the full bid only;
  the 3% moves escrow → `platform_revenue` out of the **seller's** share
  (postAuctionSettlementLedgerEntries, lib/workerRuntime.ts:551–625).
  The buyer pays exactly the winning bid.
- Buy-Now win: the order insert hard-codes `buyer_protection_fee_gbp = 0`
  (index.ts:39290–39297) — the projected 3% was pure fabrication on the
  only rows the `status='ended'` guard can match (`ended`+winner only ever
  co-exist via the Buy-Now path, index.ts:39262–39274; seller-cancel writes
  `ended` but refuses auctions with a winner, auctions.ts:689–702;
  competitive wins sit in `awaiting_payment`/`payment_expired`/`settled`).

**Fix.** `fee_gbp` for auction bids is now `NULL` with an explanatory
comment; the `$6` parameter and the now-unused module constant
`AUCTION_PLATFORM_FEE_RATE` (index.ts:999 — real fee logic lives in
routes/auctions.ts + lib/workerHelpers.ts) were removed. The per-user
ledger view (`/users/:userId/transactions`, index.ts:36411) already reads
posted entries only — no change needed there. No test asserted the stale
projection (smoke scripts assert shape/pagination only). The web client
comment on `MarketHistoryItem.feeGbp` (web/src/lib/api/services/
coownHistory.ts:119) was updated to state the true semantics.

## 2. Promotion attribution statement — DONE

Verified truth model (backend/api/src/lib/promotionServing.ts +
routes/promotions.ts):

- Billing: flat £/day debited once per UTC day from `seller_payable`;
  a promotion serves only on days a `promotion_charges` row actually
  posted ('charged'), else it pauses/exhausts — never unbilled impressions.
- Reporting: `promotion_impressions` rows of type `impression` (recorded
  server-side when a promoted unit is actually included in a response,
  recordPromotionImpressions, promotionServing.ts:640) and `click`/
  `tap_through` (POST /promotions/:id/click, deduped per viewer,
  promotions.ts:558–590). Stats = impressions + clicks + posted spend.
- **No conversion or sale attribution exists anywhere** — no attribution
  window, no purchase crediting. Claiming one would be a lie.

Copy added (one muted-meta line, identical in both sheets):

> Stats count served impressions and taps on your listing — sales aren't
> attributed to a promotion.

- web/src/components/seller/promotions/PromoteComposerSheet.tsx (after the
  flat-fee intro paragraph)
- web/src/components/seller/PromoteListingSheet.tsx (after its intro)

## 3. First-photo composer hint — DONE

Verified before writing: POST /visual-search scores each candidate
listing's **primary image = first `listing_images` row** (mediaItems[0],
poster still if the cover slot is a video), falling back to
`listings.image_url` (backend/api/src/routes/visualSearch.ts:462–482;
extractRemoteImageFeatures via lib/visualSimilarity). The cover photo is
literally what visual search matches on.

PhotosSection.tsx subtitle now reads:

- has photos: "N of 8 — the first photo is your cover, and the image
  visual search matches on. Drag to reorder."
- empty: "Add up to 8 photos or a video — the first photo is your cover,
  and the image visual search matches on."

One clause added, same muted-meta grammar, MAX_PHOTOS constant preserved.

## 4. FeedExplanation 'composed' label — DONE

Verified: /feed/discover stamps each unit `decision.score` = a
deterministic freshness/diversity composition score (feed.ts:1134,
`0.6·freshness + media/brand/category`, capped at 1), surfaced as
`policy: 'composed'`, `model: ''`, `componentScores: {}` (web
services/feed.ts:36–43, 202–213). Rendering it through
`confidenceFromScore` printed "Strong match" (~0.85 for any fresh listing)
on guest/baseline feeds that never ran personalisation — dishonest.

Fix in web/src/components/feed/FeedExplanationSheet.tsx: when
`meta.policy === 'composed'` the match-confidence path is bypassed and a
placement label renders instead (no bar — there is no confidence to
visualise):

- `reasonCodes` contains `paid_placement` (the promotion slot's stamped
  code, feed.ts:1428 / PROMOTED_REASON_CODE) → **"Sponsored placement"**,
  matching the server's `disclosure: 'Sponsored'` stamp.
- otherwise → **"Suggested for you"**.

'exploit'/'explore' ranked serves keep the existing Strong/Moderate/
Exploratory labels and bar. File docstring updated to record the contract.

## 5. Offers chip prominence — VERIFIED, no change

`INBOX_SURFACE_LINKS` (inboxListTypes.ts:43–45) renders as a Chip inside
the funnel-gated secondary row in
web/src/components/inbox/list/ConversationListTabs.tsx:85–101 — visible
only when `secondaryOpen` or a secondary tab is active. It deep-links to
`/offers` rather than posing as a conversation filter; the file's own
comment documents the intent ("Depop offers-in-inbox grammar: the entry
sits with the inbox's secondary affordances"). Placement is the
funnel-gated secondary row per current product intent — confirmed, left
as-is.

## Verification

- `cd web && npx tsc --noEmit` — clean (exit 0).
- `cd backend/api && npx tsc --noEmit` — clean (exit 0).
- No commits made.

## Concerns / notes for the parent agent

- The working tree was already dirty in these files (prior-wave edits:
  AppImage props, `size={17}`→`{18}`, `tnum` classes, rate-limit/auth
  changes in index.ts). My hunks are limited to the items above; a
  wave-level `git diff` will include the earlier work too.
- index.ts constant removal (line ~999) is outside the ~36k region but
  required to avoid leaving dead code after the projection fix; it had no
  other referents (verified by grep — routes/auctions.ts and
  lib/workerHelpers.ts define their own copies).
- Mobile (frontend/) FeedExplanationSheet and marketApi keep their own
  copies of this logic — out of scope per the brief; flagging in case a
  later wave wants parity (the same "Strong match on composed score"
  issue may exist natively).
