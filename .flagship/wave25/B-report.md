# W25-B report — Published rulebook surfaces (web /help) + fee-truth fix

## Status: complete

## What shipped

### New published-rulebook pages (`web/src/app/help/`)

Static server components in the existing help/legal surface grammar
(`max-w-narrow`, `text-display` title, flat sections + hairlines, no cards,
no emoji). Every policy figure is bound to or cites its enforcing constant.

- **`help/ranking/page.tsx`** — the ranking rulebook: inputs (viewer actions
  incl. durable see-more/less + skips/reports as negatives; listing
  completeness; freshness decay), the three composition constraints enforced
  at `backend/api/src/routes/feed.ts:1239-1346` (max 3 consecutive same-type,
  30% per-seller page cap, ≥1 sub-24h item in the first 10), Sponsored-slot
  quarantine (fixed slot after every 6 organic results, server-stamped
  "Sponsored", organic order untouched, fail-closed per
  `promotionServing.ts`), an explicit "status is not rank" statement (badges
  aren't ranking inputs; restriction demotes distribution; seller ratings
  carry neutral weight while reputation scoring is recalibrated per
  `recommendations.ts` shadow-mode comment), and the per-item
  "Why am I seeing this?" pointer backed by the existing
  `FeedExplanationSheet`.
- **`help/promotion/page.tsx`** — the promotion model: flat £1–£500/day
  budget, 7/14/30-day runs (zod-enforced, `promotions.ts:44-65`), "view" =
  served impression recorded in `promotion_impressions`, real-ledger spend
  reporting, pause/resume/end semantics, and the fail-closed guarantees
  (insufficient balance → exhausted; unservable inventory → auto-paused,
  never billed).
- **`help/verification/page.tsx`** — the tiered authentication ladder
  mirroring `authenticationPipeline.ts` `determineTier`/`TIER_THRESHOLDS`
  (<£100 AI photo triage; £100–500 expert review; £500–2,000 physical
  inspection; >£2,000 lab certification), the honest caveat that most checks
  are photographic, canonical badge naming from
  `orderAuthenticationPresentation.ts` ("AI photo triage passed — preliminary
  check" / "Expert inspection passed" / "Laboratory analysis certified"),
  and the counterfeit outcome: "Authenticity not confirmed" + full Buyer
  Protection refund within `RETURN_WINDOW_LABEL` (imported constant).
- **`help/fees/page.tsx`** — the fee truth: sellers keep 100% of the item
  price (escrow releases the full subtotal to `seller_payable`;
  `releaseCommerceOrderEscrowToSeller`), buyers pay the Buyer Protection fee
  5% + £0.70 floored at 2% (`COMMERCE_PLATFORM_CHARGE_*`,
  `index.ts:995-1105`) with a live example computed by `protectionFeeGbp`
  (£20 → £1.70 → £21.70), same fee on auction hammer price
  (`liveLotEngine.ts:1246`), no separate payment-processing line item
  (verified — no such field exists), optional promoted-listing spend, and the
  honest new-seller reserve hold (temporary, not a fee).
  `BUYER_PROTECTION_HOLD_LABEL` imported for the 48-hour payout-hold copy.

### Help index (`web/src/app/help/page.tsx`)

- Added a "How ThryftVerse works" guide section in the reading column — four
  flat hairline rows (icon + title + caption + chevron, same grammar as the
  Trust & Safety row) linking all four pages.
- Corrected the withdrawal FAQ: "no fee and no minimum" was false —
  scheduled payouts enforce `payout_minimum_gbp` (£10 default,
  `index.ts:26268` / `config.ts:439`). Now states no fee + the minimum.

### Fee-truth bug fix (backend)

`152_support_knowledge_seed.sql` is checksum-locked (`migrate.ts` refuses
modified applied migrations), so the correction ships as a governed new
migration:

- **`345_support_article_truth_corrections.sql`** — supersedes
  `artv_fees_v1` (which claimed "sellers pay 5% + £0.70") with v2 stating the
  ledger truth; also supersedes the two articles claiming a 2-day claim
  window (`artv_platform_charge_v1`, `artv_cancellation_v1`) with v2s stating
  the enforced 14-day `RETURN_WINDOW_DAYS`. Superseded chunks are deleted so
  tsvector search stops ranking the wrong claims; v2 chunks repopulated.
  Idempotent (`WHERE NOT EXISTS` / guarded UPDATE/DELETE).
- **`345_support_article_truth_corrections_down.sql`** — restores v1 rows +
  chunks, removes v2s (required — rollback errors without a down file).

## Verification

- `cd web && npx tsc --noEmit` — clean, exit 0.
- `npx eslint` on all five touched/new web files — clean, exit 0.
- No invented numbers: every stated value traces to an enforcing constant or
  carries a code comment naming the enforcing file.

## Concerns / notes for orchestrator

1. **`web/src/app/terms/page.tsx:79-86`** still claims "Sellers pay a
   percentage fee on completed sales, deducted from the payout" — the same
   fee-truth lie as the seed bug, on a live legal surface. Out of my brief's
   scope (no touch); flagging for whoever owns terms/legal copy.
2. `terms/page.tsx` "Seller fee shown at listing time" (line 62) is the same
   contradiction.
3. Existing help FAQ says payouts "land in 1–2 working days" while the seed
   article says 1–3 business days — unverified either way; left alone.
4. `AUCTION_PLATFORM_FEE_RATE` (3%) at `index.ts:36615` renders a fee on
   winning bids in a history view while lot settlement charges the
   buyer-side `calculateCommercePlatformChargeGbp` — a possible stale/
   inconsistent surface worth a separate look.
5. Migration 345 was not executed (no DB in this environment); it's written
   idempotent and checkpoint-safe but should run in CI/staging.
