# W28-C — QR drop-off + parcel-size recommendation (Depop shipping parity)

Evidence: 03-competitor-depop.md:108,235,374 — buyer-paid pre-paid label + emailed/in-app QR code + auto parcel-size recommendation from listing data + two-sided tracking + protection cap. We have /seller-hub/fulfilment/label already.

## Requirements
- Investigate: fulfilment routes (backend/api/src/routes/orderFulfilment.ts or similar), label generation (real carrier API vs internal), what /seller-hub/fulfilment/label renders today.
- QR drop-off: if the label pipeline produces a carrier reference, generate a scannable QR payload (order/label reference encoded — use an existing QR lib in package.json or a tiny pure-TS encoder if none exists; verify before adding deps). Render on the label screen + order fulfilment flow for the seller only. Honest copy: QR is for drop-off at supported carriers — if our carrier set is unknown, scope the copy to what the label actually supports.
- Parcel-size recommendation: derive a recommended parcel size from listing category + attributes (weight/dimensions if present; else category defaults table — seeded from a small honest mapping, flagged as recommendation not measurement). Surface on the label composer.
- Seller-only surfaces; never expose to buyer. Fixture mode may simulate but must label as preview.
