# W30-G — Seller bundle-discount settings control (web)

W26-B shipped server-priced bundle discounts (migration 346 adds a seller
bundle_discount_pct, 0–50). Check whether sellers can SET it today:
grep backend for bundle_discount_pct writes + any settings route; grep web
for a seller settings surface consuming it.
- If a route exists (PATCH /seller/settings or similar) but no UI: build the
  control in the existing seller settings surface — find it first (web/src/
  components/seller or app/seller-hub settings pages). UI: labelled numeric
  field 0–50 with honest copy ("10% off when a buyer takes N+ items" — read
  the actual minItems constant from orderPricing for copy, don't invent it),
  current value, save → PATCH, error/loading states.
- If NO write route exists: add it to the existing seller settings route
  file (owner-scoped, 0–50 validated, additive field) AND the UI.
- If UI already exists: report that with file:line and do nothing further.
Mobile: add the same control in the mobile seller settings surface IF one
exists nearby (frontend/src/screens grep 'seller settings'); otherwise
document as deferred.
Verify: route validation tests (bounds, owner-scope, non-numeric); web tsc.
