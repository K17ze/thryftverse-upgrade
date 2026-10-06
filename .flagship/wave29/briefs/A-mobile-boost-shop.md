# W29-A — Boost Shop on mobile (seller-facing)
Backend is live (W28-D): GET/POST /seller/shop-boost (+/end), per-listing per-day billing, enrolment sweep.
Web surface: web/src/components/ShopBoostSection.tsx — read it first, mirror its semantics.
Mobile target: add a Boost shop row/sheet in the seller promotions surface —
frontend/src/components/promotions/SellerPromotionsPanel.tsx already renders
promotion rows incl. shopBoostId; add a header section or sheet in the same
screen family (find where SellerPromotionsPanel is mounted). Requirements:
- Show state honestly: off / on with enrolled count + per-listing daily fee +
  truthful max daily cost copy (same wording rules as web).
- Enable flow: pick per-listing daily budget within backend min/max, confirm
  sheet showing the honest cost estimate, then POST. 402 → insufficient-balance
  copy. 409 already-active → refresh + toast, not an error.
- End flow: confirm → POST /seller/shop-boost/end; optimistically refresh list.
- Native grammar: follow existing sheet/list patterns in
  frontend/src/components/promotions/ — no new visual chrome, hairlines +
  text hierarchy, 44pt targets.
- No fabricated counts: use only fields the API returns.
Verify: frontend tsc clean; render-check via existing test harness if one
covers the panel (look at src/__tests__ for promotions tests — add a focused
test for the null-endsAt boost row + boost section states if a harness exists).
