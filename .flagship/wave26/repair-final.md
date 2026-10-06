# Wave 26 — Final Review Repair Report

Date: 2026-10-05. Repair pass over the four findings in
`.flagship/wave26/final-review.md`. No commits; minimal diffs; integer-pence
preserved (money lines keep the `Number(numeric)` read + persisted-figure
pattern — no new float arithmetic introduced).

## F1 — MEDIUM. Live checkout postage under-read (per-item plumbing half-wired)

**Status: FIXED — already applied in the working tree; verified end-to-end, no
diff required.**

The threading described as missing is present at every cited call site:

- `web/src/components/checkout/useCheckoutWorkflow.ts:177-183` —
  `checkoutTotalsWithDelivery(items, effectiveDelivery, { allowDefault:
  DATA_MODE !== 'live', liveQuotes: DATA_MODE === 'live' ? liveQuotes :
  undefined })` — `liveQuotes` (exposed by `useCheckoutDeliveryState.ts:45,258`)
  reaches `parcelPostageCharged`, so `shippingFee`/`totals.total` sum Σ per-item
  bound quotes in live mode. `liveQuotes` is in the memo deps (line 211).
- `web/src/components/checkout/OrderSummary.tsx:219-220` — `postagePending =
  liveDelivery && postagePendingFor(items, delivery, liveQuotes)`; per-parcel
  charge at line 246-248 uses `parcelPostageCharged(group, delivery,
  { liveQuotes })`. "Calculating…" (line 259, 301) and the "—" total (line 328)
  are reachable.
- `web/src/components/checkout/BreakdownSheet.tsx:100-101, 126-128` — same
  threading; pending label at 151, "—" total at 185.
- Prop plumbing: `app/checkout/page.tsx:185` → `CheckoutAside.liveQuotes` →
  `OrderSummary` (CheckoutAside.tsx:114); `page.tsx:213` → `BreakdownSheet`.
  `CheckoutAside.tsx:90-91` computes the same `postagePendingFor` for the
  commit rail — "Place order" drops its amount and the sticky total reads "—"
  while any item's quote is unresolved (lines 98-103, 243-247).
- Payable total: `payableTotal = round(totals.total - bundleDiscount)`
  (useCheckoutWorkflow.ts:222) now carries the per-item postage sum → "Place
  order · £X", the CheckoutAside totals, and `onezeRequired` (line 227) all
  equal what per-item `POST /orders` binds (`useCheckoutPaymentExecution`
  reads the same `liveQuotes` map at lines 127/260). `canPay` additionally
  gates on `liveQuotesReady` (line 259-263).

## F2 — LOW. platformFeeAmountGbp metadata re-implements the fee

**Status: FIXED** — `backend/api/src/index.ts`

- Added `o.buyer_protection_fee_gbp` to the order SELECT (~29502) and
  `buyer_protection_fee_gbp: number | string` to the row type (~29484).
- Post-reprice in-memory refresh (~29679-29685): when
  `repriceStaleBundleOrderDiscount` repriced the order it also rewrote
  `buyer_protection_fee_gbp`, so `orderRow.buyer_protection_fee_gbp` is updated
  from `reprice.pricing.platformChargeGbp` alongside `total_gbp` — metadata
  always reads the post-reprice persisted figure.
- Replaced the hard-coded derivation (~29720-29725): the `0.05`/`£0.70`
  literals, the `amountGbp / 1.05` base (which folded postage into the fee
  base), and the missing `COMMERCE_PLATFORM_CHARGE_MIN_RATE` floor are gone.
  `platformFeeAmountGbp = Number(orderRow.buyer_protection_fee_gbp)` — metadata
  mirrors the charged figure (orders.buyer_protection_fee_gbp is `NUMERIC(12,2)
  NOT NULL`, migration 003); settlement/escrow read the same column (index.ts
  6415, 7754, 7812, 34421).

## F3 — LOW. Orphaned BUNDLE_DISCOUNT_MIN_ITEMS import

**Status: FIXED** — removed the import at index.ts:479. Grep confirms the symbol
had exactly one occurrence in index.ts; it remains legitimately used in
`lib/orderPricing.ts`, `routes/sellers.ts`, and
`__tests__/bundleDiscountPricing.test.ts`.

## F4 — LOW. Stale evidence-model comment on bundleListingIds

**Status: FIXED** — `web/src/lib/api/services/checkout.ts:190-196`. The comment
now describes the real evidence model per `lib/orderPricing.ts:185-198` (quote
version `commerce-gbp-2026-10-05.2`): a declared sibling counts only via a
'created' sibling order holding a live checkout reservation, or the buyer's
paid sibling order inside the session window — shipping quotes never count.

## Verification

- `backend/api`: `npx tsc --noEmit` — clean (0 errors).
- `web`: `npx tsc --noEmit` — **2 pre-existing errors** in
  `src/lib/api/services/auctions.ts:789-790` (`minimumPreBidGbp` missing on the
  `structuredDetails` type). This file carries unrelated uncommitted work from
  another stream; the wave-26 repair touched no auction file and the errors are
  not reachable from any edited file. **Flagged for the parent agent** — the
  final review's "tsc clean" claim no longer holds for web while that WIP
  exists.
- `backend/api`: `npx tsx --test src/__tests__/bundleDiscountPricing.test.ts` —
  21/21 pass.
- `web` eslint on all touched/checkout files (`checkout.ts`,
  `useCheckoutWorkflow.ts`, `OrderSummary.tsx`, `BreakdownSheet.tsx`,
  `CheckoutAside.tsx`, `checkout/page.tsx`) — clean, zero diagnostics. The
  backend has no eslint config in this repo; `tsc --noEmit` is its gate and is
  clean.

## Files changed

- `backend/api/src/index.ts` — F2 (SELECT + type + post-reprice refresh +
  metadata read) and F3 (import removal). 4 edit sites, ~+15/−9 lines.
- `web/src/lib/api/services/checkout.ts` — F4 comment rewrite only.
- `.flagship/wave26/repair-final.md` — this report.

No changes to `useCheckoutWorkflow.ts`, `OrderSummary.tsx`,
`BreakdownSheet.tsx`, `CheckoutAside.tsx`, `checkoutViewModel.ts`, or
`useCheckoutDeliveryState.ts` were needed — F1's plumbing is already correct.
