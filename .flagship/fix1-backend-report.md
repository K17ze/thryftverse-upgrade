# FIX1 — Backend adversarial-review repairs (C1, I1, I2)

Scope: `backend/api/` only. Branch `feat/product-detail-contract-media-device-closure`. Not committed.

## C1 — winner tie-break divergence (Critical) — FIXED

All winner-determination reads now use the live bid route's rule —
`ORDER BY amount_gbp DESC, id DESC` (highest amount, ties to the NEWEST
row) — matching `index.ts:37945` (in-tx leader read) and `index.ts:38935`
(`viewer_max_bid_gbp` subquery). A one-line tie-rule comment sits at each
changed site.

Changed:

- `src/workers/handlers/auctionSweepHandler.ts` — pass-1 expiry→winner
  read (~:299) and `advanceSecondChanceOffer` next-bidder read (~:105):
  `amount_gbp DESC, created_at ASC, id ASC` → `amount_gbp DESC, id DESC`.
- `src/routes/auctions.ts` — accept-highest-bid top-row read (~:1960):
  same change.
- `src/lib/n1QueryFixes.ts` — `batchLoadTopBidsByAuction` DISTINCT ON
  ordering: `b.amount_gbp DESC, b.created_at ASC, b.id ASC` →
  `b.amount_gbp DESC, b.id DESC` (same rule; no live callers today, but
  it exists to serve settlement reads).
- `src/index.ts` — detail `bidActivity` (~:39013): added `ab.id DESC`
  final tiebreak after `created_at ASC` (review M1) so the displayed top
  row can never diverge from the leader read on same-tx ties.

`auction_sequence` was considered as the tiebreak (review note) but the
mandate is to match the live path exactly; `id DESC` is what the engine
uses and is covered by `auction_bids_auction_amount_idx`.

## I1 — defence undercharges (second-price violation) — FIXED

`src/lib/auctionProxyBidding.ts`, instant-outbid branch
(`ceiling <= topCeiling`): defence is now
`roundTo(Math.min(topCeiling, ceiling + increment), 2)` where `ceiling`
is the challenger's ARMED ceiling (`maxBidGbp ?? amountGbp`), not just
the submitted amount. Concrete: incumbent ceiling £100 vs challenger
£60 max £90 now settles the defence at £91 (eBay-faithful), not £61.

Supporting hardening: the challenger ceiling is clamped to
`>= amountGbp` so invalid input can never produce a defence row below
the challenger's own row (ledger-ordering inversion guard).

The takeover branch (`ceiling > topCeiling`) is unchanged — its math was
reviewed clean (`leadPrice = min(ceiling, max(amount, topCeil + inc))`)
and out of the mandated scope.

## I2 — ceiling disarm on leader re-bid — FIXED

Same-bidder branch of `resolveProxyBidPlan`:

- `maxBidGbp` **omitted** → new row's armed ceiling =
  `max(previousCeiling, amountGbp)` — a plain re-bid can never silently
  collapse a larger armed maximum.
- `maxBidGbp` **explicit** → honoured verbatim (clamped to `>= amountGbp`
  for CHECK safety) — explicit intent is the ONLY disarm path.
- `isProxy` is set whenever the resulting row carries a ceiling
  (`maxBidGbp !== null || armedCeiling > amountGbp`); a leader whose prior
  top row was plain stays plain.

Consequence surfaced to clients: the POST /bids response (live + stored
idempotent `responseBody`) now echoes the stored row's `isProxy` /
`maxBidGbp` (`proxyPlan.rows[0]`), not the raw payload — a carried-over
ceiling would otherwise report `isProxy:false` while armed.

## Tests

`src/__tests__/auctionTransactionIntegrity.test.ts` (real resolver):

- Instant-outbid test re-expected to 71 (was 61) with comment; header
  semantics block updated.
- New: `defence climbs the full challenger ceiling` (60 max 90 vs 100 → 91),
  `defence caps at incumbent ceiling` (max 99.50 vs 100 → 100),
  `leader plain re-bid PRESERVES the armed ceiling` (no max → row carries
  100, isProxy true), `leader explicit lower maxBidGbp is honoured`
  (→ 80), `leader re-bid with no prior armed ceiling stays plain`.
- Increment-floor test re-expected to 70.01 (was 60.01).
- CHECK-constraint scenario table extended with both same-bidder
  carry-over and explicit-disarm cases.

`src/__tests__/auctionLifecycleClosure.test.ts` (local `resolveProxyBid`
mirror — kept per M9 note, still mirrors the engine):

- Defence formula `min(existingMax, submitted + inc)` →
  `min(existingMax, newMax + inc)`; mirror comment updated (no more
  "challenger's max does not auto-fight").
- Re-expected: defended proxy (56 max 70 vs 100): 57 → 71; exact-ceiling
  tie (56 max 80 vs 80): 57 → 80.

## Verification

- `node --import tsx --test` — auctionTransactionIntegrity,
  auctionLifecycleClosure, auctionConvergence, auctionPaymentSettlement:
  **151 pass / 0 fail**; sellerAway + sellerReachEnforcement +
  sellerReachDistribution: 49/0; bidTransaction: 12/0.
- `npx tsc --noEmit`: clean, zero errors.

## Concerns / notes for the reviewer

1. **Takeover-branch defence row** still writes
   `min(topCeiling, amount + inc)` rather than the incumbent's full
   ceiling (eBay's visible ledger would show the loser pushed to max).
   Winner and price are identical either way; flagged only so the
   residual simplification is a decision, not an accident.
2. **Leader re-bid still self-raises `current_bid_gbp` to amountGbp** —
   the second half of review I2 (eBay max-bump keeps the public price)
   was not in the mandated fix scope; only the disarm was repaired.
3. **Second-chance offer price** still prices the offered row's
   `amount_gbp` (review I6 — judged defensible second-price semantics;
   no change made).
4. `bid.isProxy`/`maxBidGbp` in the POST /bids response now reflect the
   stored row, not the submitted payload — a deliberate honesty change
   coupled to I2; clients reading these fields see the carried ceiling.
