# W27-D — Per-order postage vs per-parcel display (review-B L14)

Evidence: W26 review-B L14 — postage is charged per ORDER (per-item quote bound at index.ts:33475+) but displayed per PARCEL — an N-item bundle charges N× postage while showing 1×. Pre-existing, amplified by bundle pricing.

## Scope
- Decide the honest fix: either aggregate same-seller items into one parcel charge (real combined shipping — needs quote model change) or display per-item postage lines truthfully. Prefer truthful display first (cheaper, correct); combined-parcel pricing needs a product decision + carrier quote model.
- Fix all surfaces: bag, checkout summary/ledger, order receipt, OrderPurchaseSummaryCard — every postage figure must equal the sum that will be charged.
