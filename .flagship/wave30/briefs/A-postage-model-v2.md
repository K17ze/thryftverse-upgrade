# W30-A — Postage model v2: shipping_payer honoured + seller combined-postage opt-in

Two related money-path upgrades in backend/api + checkout displays. Both are
product rulings the matrix documents; implement them honestly.

## 1. shipping_payer (W27-D residual — decorative today)
Listings carry a `shipping_payer` field the server write path never reads.
Rule: when a listing's shipping_payer = 'seller', the buyer's postage quote
for that line is £0 (seller absorbs). Find the field (grep listings schema /
sell composer), read it in orderPricing/checkout quote paths, and make
checkout/order displays say "Free delivery — covered by seller" ONLY for
those lines. Never label it free when it's actually charged.

## 2. Seller combined-postage opt-in (eBay parity, conservative ruling)
Seller-level opt-in flag: `seller_settings.combined_postage` boolean (new
migration, default false). When a checkout's items share ONE seller AND the
flag is on, postage for the group = the max single-item quote (not the sum),
applied server-side in orderPricing with the grouping recorded on the order
(surcharge breakdown row so receipts stay honest). Multiple sellers → groups
priced independently. Flag off → current per-item sum, unchanged.
Seller settings surface: add the toggle wherever seller settings live
(grep for shipping settings UI; if none exists, backend-only + document).
Displays: checkout shows "Combined postage" line honestly; item-level
breakdown still shows which lines ride free.

Tests: payer=seller → buyer £0; mixed payers; combined flag on/off;
multi-seller grouping; max-quote selection; idempotent reprice. Verify:
backend tests + tsc clean; web tsc for touched display files.
