# W26-B repair — adversarial-review findings resolution

Repair pass over `review-B.md` (bundle-discount evidence model + charge-path
re-validation). Nothing committed. Integer pence everywhere; the shared
`lib/orderPricing.ts` functions remain the single source of truth for
quote ≡ write ≡ charge.

## Per-finding resolution

### H1 (high) — quote-only evidence can no longer subsidise a discount — FIXED

`resolveBundleDiscountContext` (orderPricing.ts:206-295) now validates a
declared sibling against **real order rows only**:

- a `'created'` sibling order holding a **live** reservation —
  `r.status = 'active' AND r.expires_at > NOW() AND ro.status = 'created'`
  (the same predicate the POST /orders conflict check uses), or
- the buyer's **settled** sibling order inside the session window —
  `o.status IN ('paid','shipped','delivered','completed') AND
  COALESCE(o.paid_at, o.created_at) > NOW() - INTERVAL '1 hour'`
  (anchored on `paid_at`, the purchase instant — also fixes **L10**).

The `commerce_shipping_quotes` EXISTS leg is gone entirely — quoting is
free, buyer-bound and renewable, so an unused quote can never be evidence.
Quote version bumped to `commerce-gbp-2026-10-05.2`. Tests cover the new
semantics: quote-only evidence → no discount, expired-reservation
exclusion predicate, paid_at anchoring, and a structural lock asserting
the evidence SQL never touches the quotes table.

### H2 (high) — payment re-validates before charging — FIXED

New `repriceStaleBundleOrderDiscount` (index.ts:8136) runs the SAME shared
resolver + pricing function inside the caller's transaction and is wired
into both charge entries:

- `POST /payments/intents` order path (index.ts:29656) — re-resolves
  before any `total_gbp` read or bound-intent re-serve, so a stale
  discounted total can never be minted.
- `verifyReplayedOrderPayable` (index.ts:8073) — a replayed intent on a
  repriced order is released (provider-cancelled post-commit) and the
  caller gets `BUNDLE_DISCOUNT_REPRICED` instead of a confirmable
  stale-amount intent. `intentHandled` prevents `markIntentFailed` from
  compensating the still-valid repriced order.

Repricing can only shrink the discount toward undiscounted totals — the
snapshot's validated set is frozen — and a `bundle.discount_repriced`
order event records prior/new figures with a dedup key.

### M3 (medium) — fee parity — FIXED

- `GET /listings/:id` `buyerProtectionFee`/`estimatedTotal` now call
  `calculateCommercePlatformChargeGbp` (index.ts:17970) — the shared
  integer-pence function, not the legacy float path.
- Web `protectionFeeFor` fallback (fixtures-commerce.ts:244-256) now
  converts to integer pence and applies the identical `5% + 70p`, `min 2%`,
  round-half-up formula — displayed fee == charged fee.
- Test now sweeps **every** subtotal 0–2,000,000 pence against an
  exact-rational half-up reference (independent of the float path) and
  pins the four known divergence values (£1.30→£0.77 etc.), plus a
  source-lock that both display surfaces use the pence formula.

### M4 (medium) — PATCH repriced totals applied to checkout state — FIXED

`useCheckoutPaymentExecution.ts` (~169-188): after `completeOrderCheckout`
the response is written straight into the `['order', id]` query cache —
`subtotalGbp`, `listSubtotalGbp`, `bundleDiscountGbp/Pct`,
`buyerProtectionFeeGbp`, `postageFeeGbp`, `totalPrice` — so the ledger the
buyer commits at is the total the intent will charge.

### M5 (medium) — per-item loop stranding — FIXED

`useCheckoutPaymentExecution.ts` restructured to **create-all, then pay
sequentially**:

- Phase 1 resolves quotes and POSTs every order; phase 2 pays each
  created order in turn.
- On a `failed` charge the order is cancelled immediately
  (`commerceService.cancelOrder`, best-effort) — a `'created'` order's
  live reservation would otherwise keep serving as sibling evidence and
  hold the listing for the full reservation TTL.
- On an unexpected abort the outer catch cancels every order still
  `unpaid` (paid rows 409, pending rows are shielded by their in-flight
  intent, so only truly unpaid 'created' rows are affected).
- `idemRef` is reset when the run ends with cancellations so a retry
  mints fresh orders instead of replaying cancelled rows.
- Definitive create rejections now mark the item and continue the batch
  (previously they threw and stranded already-created unpaid orders); the
  first server reason is preserved for the all-failed summary.

Residual risk: an ambiguous (response-lost) create can't be cancelled —
its id is unknown — so a possibly-committed unpaid order may serve as
evidence until the reservation sweeper reaps it (~30 min). The pay-time
re-validation (H2) bounds the window for any sibling charged later.

### L6 (low) — `expires_at > NOW()` on reservation evidence — FIXED

orderPricing.ts:262 — folded into the H1 rewrite; pinned by the
reservation-evidence test.

### L7 (low) — dedupe `bundleListingIds` before hashing — FIXED

index.ts:33358 — `[...new Set(payload.bundleListingIds ?? [])].sort()`;
`["a","a","b"]` and `["a","b"]` now hash identically. Source-locked in the
test.

### L8 (low) — deterministic `qualifyingListingIds` — FIXED

orderPricing.ts:279 — `ORDER BY l.id` on the evidence query so the
`quote_snapshot.bundleListingIds` → `quoteHash` → `checkout.completed:*`
dedup key is stable across identical rebinds.

### L11 (low) — projector min-items + evidence parity — FIXED (two parts)

- `useSellerBundlePcts` now also emits `minItemsBySeller`
  (pdp-queries.ts:142-177) and every `liveBundlePlan` caller passes the
  seller-published threshold: useBagWorkflow:67, useCheckoutWorkflow:119,
  BundleBuilder:198, BundleTray:63, BundleUpsellRow:169.
- **New consequence of the order-only evidence model (H1):** the first
  `minItems − 1` items of a seller group are written *before* enough
  sibling orders exist, so they can never price the discount — they are
  anchors. `liveBundlePlan` (bundlePricing.ts:103-143) now mirrors this:
  a group qualifies on size, but only items at index ≥ `minCount − 1`
  (items order == order-create order) are discounted, and anchor items
  keep `protectionFeeFor` on the gross price. Without this the projection
  would over-claim the anchor's share — displayed < charged. When a
  settled sibling already exists (buy-more flow) the server discounts
  even the anchor; the projection then under-claims — the safe direction.

### L12 (low) — GET /orders list emits the discount columns — FIXED

List query selects `bundle_discount_gbp`/`bundle_discount_pct`
(index.ts:35427-35428) and each row emits `bundleDiscountGbp`,
`bundleDiscountPct` and reconstructed `listSubtotalGbp` (gross =
net + discount) beside net `subtotalGbp` (index.ts:35541-35550). Web
mapper already carries all three (mappers.ts:1393-1395;
`CommerceUserOrderApi` 1322-1324).

## Documented — not fixed (per ruling)

- **L9** — shrink-only rebind is fail-safe: the quote_snapshot freezes the
  *validated* bundle set, so a PATCH can only shrink a discount. With
  order-only evidence this also means the anchor order of a fresh
  multi-item checkout can never grow into a discount later — the web
  projector now mirrors that (L11) so display stays ≤ charged.
- **L13** — deploy ordering: migration 346 must run before/with the code
  that selects `bundle_discount_*` unconditionally in
  `CHECKOUT_ORDER_COLUMNS` (index.ts:33245). Standard migration-order
  caveat for the merge notes; no code change.
- **L14** — per-order postage vs per-parcel display: each per-item order
  binds its own shipping quote (N × postage charged) while the bag
  renders one quote per seller parcel. Pre-existing, amplified by
  bundling — flagged for wave 27.

## Verification

- `cd backend/api && npx tsx --test src/__tests__/bundleDiscountPricing.test.ts`
  — **21/21 pass** (added: quote-only→no-discount, expired-reservation
  predicate, paid_at anchoring, deterministic ORDER BY, full-range fee
  sweep vs exact-rational reference, web fee-formula source lock, 3×
  resolver/pricing call-site locks incl. the payment re-validation).
- `cd backend/api && npx tsc --noEmit` — clean (repair pass fixed two
  leftover errors: missing `CheckoutOrderPricing` type import and a
  `reprice.totalGbp` → `reprice.pricing.totalGbp` access).
- `cd web && npx tsc --noEmit` — clean.

## Files touched in this pass

- `backend/api/src/lib/orderPricing.ts` — evidence model rewrite
  (orders-only, live-reservation predicate, paid_at window, ORDER BY);
  doc comment + quote-version bump.
- `backend/api/src/index.ts` — `repriceStaleBundleOrderDiscount` +
  wiring into `verifyReplayedOrderPayable` and `POST /payments/intents`;
  deduped `bundleListingIds` request-hash input; `/listings/:id` fee via
  shared function; `GET /orders` list emits discount columns; stale
  evidence comment corrected.
- `backend/api/src/__tests__/bundleDiscountPricing.test.ts` — new
  evidence-model coverage + full-range fee parity sweep + updated source
  locks.
- `web/src/lib/data/fixtures-commerce.ts` — `protectionFeeFor` integer-pence.
- `web/src/lib/commerce/bundlePricing.ts` — `minItems` parameter; anchor
  items (index < minCount − 1) never projected a discount.
- `web/src/lib/hooks/pdp-queries.ts` — `minItemsBySeller` emitted.
- `web/src/components/checkout/useCheckoutPaymentExecution.ts` — PATCH
  response applied to order cache (M4); create-all-then-pay with
  cancel-on-failure (M5).
- `web/src/components/{bag/useBagWorkflow,checkout/useCheckoutWorkflow,
  bundle/BundleBuilder,bundle/BundleTray,bundle/BundleUpsellRow}` —
  seller min-items passed to `liveBundlePlan`.

## Residual concerns for the merge coordinator

- The anchor-order asymmetry (L11 notes) is a deliberate consequence of
  order-only evidence — under-discount is fail-safe, never seller-
  funded loss; the projector never over-claims.
- M5 residual: ambiguous creates can't be cancelled (id unknown) —
  bounded by reservation sweep + pay-time re-validation.
- L13/L14 stand as documented above.
