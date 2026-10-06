# W30-A — Postage model v2 (report reconstructed 2026-10-06)

The implementing agent's report file was lost; this reconstruction is from
source inspection and the verification sweep (same-day).

## Shipped

- `PostageModel` = `per_item | seller_covered | combined_payer | combined_member`
  — persisted on `orders.postage_model` and replayed into
  `quote_snapshot.postage.model` (`backend/api/src/lib/orderPricing.ts`).
- `shipping_payer` honoured end-to-end: a `'seller'` line bills the buyer £0
  and the flag is frozen into the snapshot so a listing edit never reprices
  a live order.
- Seller combined-postage opt-in (`users.combined_postage`, migration 354):
  a validated same-seller group bills the MAX single-item quote; the payer
  line carries the residual after postage already settled on paid siblings.
  Group membership uses the same purchase-evidence model as bundle
  discounts — client-declared ids alone never form a group.
- Pay-path protection: `POSTAGE_REPRICED` guard on checkout re-bind.
- Web + mobile display layers render the model honestly (PostageView.tsx,
  TransactionBreakdown.tsx) — seller-covered shows £0/labelled, no invented
  free-delivery claims.
- `PRICING_MODEL_VERSION` bumped to `commerce-gbp-2026-10-05.3`.

## Verification (merged tree)

- `postageModelV2.test.ts` 26/26 · `users.postage.test.ts` 12/12 ·
  bundle/checkout regressions 43/43
- Backend `tsc --noEmit` clean

## Out of scope / deferred

- Migration 354 is source-validated only — needs the staging DB run
  (blocked: no local Postgres).
- Combined quote uses max-single-item pricing per the documented ruling;
  carrier-quoted combined-parcel rates remain a product decision.
