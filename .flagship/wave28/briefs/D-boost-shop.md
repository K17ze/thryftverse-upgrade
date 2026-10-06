# W28-D — Boost Shop (Depop parity): whole-shop promotion toggle

Evidence: 03-competitor-depop.md:132,196 — Depop's Boost Shop boosts every listing in the shop AND auto-boosts new listings. Our model is per-day-budget promotions per listing (documented divergence — keep the model, add the shop-level scope).

## Requirements
- Investigate: promotions backend (promotionServing, promotions routes/tables), PromoteListingSheet/PromoteComposerSheet, SellerPromotionsPanel.
- Add shop-scope boost: a "Boost shop" control that (a) activates a promotion across all the seller's live listings under one budget, (b) auto-boosts future listings while the toggle is on (enforced at listing-create time — find the create path and hook it, or implement a sweep that enrols new listings — choose the honest durable mechanism), (c) honest metrics rollup (per-day spend model stays).
- Billing truth: the per-day budget model is ours — shop boost must state cost honestly (per-listing budgets sum or a shared cap — check what the promotions schema supports; don't invent a billing model the backend can't enforce).
- Seller-hub UI: a Boost Shop toggle/control near the promotions panel with an honest summary (N listings boosted, £X/day total).
