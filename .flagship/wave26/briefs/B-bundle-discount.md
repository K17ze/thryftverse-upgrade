# W26-B — Server-authoritative bundle discount (inert pref → real pricing)

Evidence: audit — `postage_bundle_discount` boolean persists (backend/api/src/routes/users.ts:562-652; toggles web PostageView.tsx:285-290 + mobile PostageScreen.tsx) but nothing consumes it; BundleBuilder suppresses savings in live (web/src/components/bundle/BundleBuilder.tsx:186-191,283-287); OrderSummary omits the line in live.

## Requirements

1. Money paths are sacred: read the checkout quote/order-creation path first (backend/api/src — find where order totals are computed for multi-item/bundle purchases; likely lib/orderPricing* or routes/checkout*/orders*) and web/src/components/checkout/OrderSummary + bag pricing. Understand exactly where a discount can apply with idempotent, server-computed truth.
2. Seller setting: extend the existing postage_bundle_discount boolean with a percent — e.g. `bundle_discount_pct` integer 0-50 (CHECK constraint, default null/0). Migration NNN in backend/api/src/db/migrations/ following the existing up/_down convention (next free number after 345). Wire it into the same settings read/write path as the boolean (users.ts) and the seller settings UI (PostageView) — seller picks the %, server owns it.
3. Pricing application: when an order contains 2+ items from the same seller AND that seller has a pct set, apply `pct` off the item subtotal for that seller's items — computed server-side in the quote AND the order write path (single source of truth — compute in one shared function both call). Persist the discount amount on the order (line/field per existing schema conventions). Never trust client-computed totals.
4. Web display: OrderSummary/bag shows a real "Bundle saving −£X" line only when the server quote carries it (un-suppress the honest live path); BundleBuilder may advertise the saving when the seller's pct is known from a real field. No fixture-only savings leaks into live.
5. Tests: add/extend a backend test covering: discount applies at quote=order-write, single-item orders excluded, missing/zero pct = no discount, pct bounds enforced. Match existing test conventions (fake-pool fastify pattern — see routes/__tests__/moodboardRelated.test.ts for the newest example).

## Constraints
- Migration must be idempotent-safe per repo convention; number it after 345.
- Do NOT touch feed.ts, moodboards.ts, visualSearch.ts, sellerHub.ts (parallel agents), or auction/live bid paths.
- Verify: backend tsc + new test pass; web tsc clean.
- Report: .flagship/wave26/B-report.md; return status, files changed, verification summary, concerns — including the exact math/rounding rule chosen (state it explicitly: round-half-up pence or whatever the codebase's money convention is — find it).
