# W26-B — Server-authoritative bundle discount (inert pref → real pricing)

## Status: DONE

The `postage_bundle_discount` toggle was persisted but consumed by nothing —
every checkout charged list price while fixture surfaces advertised "10% off".
It is now a real, server-priced, seller-funded discount end to end.

## Money convention (stated explicitly)

GBP is persisted as `NUMERIC(12,2)` major units (repo convention). All new
arithmetic runs in **integer pence, round-half-up** (`Math.round`), converted
at the boundary — identical in shape to `roundTo(…, 2)`/`lib/money.ts`.
The Buyer Protection fee keeps its legacy curve: `5% of net subtotal + £0.70`,
floored at `2%`, round-half-up (`platformChargePence` in lib/orderPricing.ts —
parity-tested against the replaced inline formula).

Discount rule: `discount_pence = round(listPence × pct / 100)` per order,
applied to the **item subtotal only**. `orders.subtotal_gbp` stores the **NET**
amount; `orders.bundle_discount_gbp` / `orders.bundle_discount_pct` persist the
applied amount and percent snapshot. Gross is recoverable as
`subtotal_gbp + bundle_discount_gbp` and is frozen into
`quote_snapshot.listSubtotalGbp`. Because escrow release, refunds and seller
earnings all read `subtotal_gbp` (index.ts:6283, 6397; refund ledger ~5411;
sellers.ts revenue sums), the discount is seller-funded **by construction** —
no settlement path needed a second edit, and Buyer Protection never reaches
the seller.

## What shipped

### Migration 346 (idempotent, up + down)

`backend/api/src/db/migrations/346_bundle_discount_pct.sql` (+`_down.sql`):

- `users.bundle_discount_pct SMALLINT NOT NULL DEFAULT 0`,
  `CHECK (0 <= pct <= 50)`.
- `orders.bundle_discount_gbp NUMERIC(12,2) NOT NULL DEFAULT 0` (CHECK ≥ 0)
  and `orders.bundle_discount_pct SMALLINT NOT NULL DEFAULT 0` (CHECK 0–50).
- All `IF NOT EXISTS` / `DROP … IF EXISTS` — safe re-run; down drops
  constraints then columns (net subtotals remain correct after rollback —
  only the audit trail is lost).

### Shared pricing — `backend/api/src/lib/orderPricing.ts` (new)

- `computeCheckoutOrderPricing({ listSubtotalGbp, postageFeeGbp,
  bundleDiscountPct, bundleItemCount })` — pure, deterministic, integer-pence.
  One function; **quote and order-write can never diverge**.
- `resolveBundleDiscountContext(db, …)` — reads the seller's
  `postage_bundle_discount` + `bundle_discount_pct`, then validates the
  client's *declared* `bundleListingIds` against durable checkout evidence
  (active `listing_checkout_reservations` for the buyer, a settled sibling
  order inside a 1-hour session window, or an unexpired buyer-bound
  `commerce_shipping_quotes` row on a still-active listing). Undeclared or
  unevidenced ids simply don't count — declaring extra ids can never
  manufacture a discount. `BUNDLE_DISCOUNT_MIN_ITEMS = 2`,
  `BUNDLE_DISCOUNT_MAX_PCT = 50`, quote version `commerce-gbp-2026-10-05.1`.

### Order write + quote paths — `backend/api/src/index.ts` (pricing region only)

- `POST /orders` accepts optional `bundleListingIds` (zod-validated,
  deduped+sorted into the idempotency `request_hash` — a replay that drops a
  sibling correctly mismatches instead of ghosting the discounted write),
  resolves the bundle context, prices through `computeCheckoutOrderPricing`,
  and INSERTs `bundle_discount_gbp`/`bundle_discount_pct`; the validated set
  is frozen into `quote_snapshot.bundleListingIds`.
- `PATCH /orders/:orderId/checkout` rebinds by **re-resolving** the same
  context from the snapshot's validated ids — a cancelled sibling drops out
  and the discount recalculates rather than ghosting. It now also writes back
  `subtotal_gbp` (net can change when eligibility changes) plus both discount
  columns.
- `serializeCheckoutOrder` and `GET /orders/:orderId` emit
  `bundleDiscountGbp`, `bundleDiscountPct`, `listSubtotalGbp` —
  `subtotalGbp` stays the net ledger amount.
- `calculateCommercePlatformChargeGbp` is now a wrapper over the lib formula;
  authentication `itemValue` uses the gross list price (a discount doesn't
  reduce what an item is worth). Rate-limit/webhook/listings hunks in the
  same file are pre-existing working-tree changes, not this task's.

### Seller preference + public pct

- `routes/users.ts` — `GET/PATCH /users/me/postage` read/write
  `bundle_discount_pct`; zod `int().min(0).max(50)` matches the DB CHECK.
- `routes/sellers.ts` — `GET /sellers/:id` emits `bundleDiscountPct`
  (0 when the switch is off — clients can only advertise what the server
  will price) and `bundleDiscountMinItems`.

### Web

- `lib/commerce/bundlePricing.ts` (new) — the live-mode projection: same
  integer-pence/half-up math, per-item discount (one order per listing),
  protection fee on the net. `liveBundlePlan`, `liveBundleLedgerLabel`,
  `protectionFeeOnNetGbp`, `bundleRuleLabel`.
- `lib/hooks/pdp-queries.ts` — `useSellerBundlePcts` (sellerId → server pct,
  live-only; missing/0 pct never enters the map).
- Contracts/services: `mappers.ts`, `services/commerce.ts`
  (`OrderCheckoutConfirmation` + order fields), `services/checkout.ts`
  (`bundleListingIds` on `createCheckoutOrder`), `services/users.ts`,
  `services/sellers.ts`, `contracts/domain.ts` (`CommerceOrder` bundle fields).
- Checkout: `useCheckoutWorkflow` projects the saving from server pcts (and
  reads the persisted figure verbatim when resuming a bound order);
  `useCheckoutPaymentExecution` declares `bundleListingIds` per same-seller
  order write; `useCheckoutDeliveryState` uses the gross price for declared
  value; `OrderSummary`/`BreakdownSheet`/`CheckoutAside` render the
  "Bundle saving −£X" line itemised before the total, labelled with the
  seller's real pct.
- Bag: `useBagWorkflow` fetches per-seller pcts and prices the same plan;
  `BagOrderSummary`/`BagSellerGroup` show the saving/unlock state only when
  a positive server pct qualifies — "post together" chrome otherwise, never
  a claimed saving.
- Bundle surfaces: `BundleBuilder` + `BundleTray` + PDP `BundleUpsellRow`
  advertise the seller's real pct (previously live mode suppressed all
  savings copy — it now shows the actual offer, or nothing).
- Settings: `PostageView` + `usePostagePrefs` — percent chips (5–25%) under
  the existing toggle, optimistic PATCH with revert-on-failure.
- Order detail/receipt: `OrderDetailInfo` carries the persisted
  `bundleDiscount`/`bundleDiscountPct`; `OrderPurchaseSummaryCard` and
  `OrderReceipt` render the line (seller view's "You earned" shows net).
  `offerAcceptance` order-detail rows get zeroed fields (single-item orders
  can never bundle). `recordOrder` fixture writes gross `itemPrice` +
  discount lines consistently. Fixture `BUNDLE_RULE.minItems` aligned 3→2 to
  match server canon.

## Verification

- `cd backend/api && npx tsc --noEmit` — clean.
- `npx tsx --test src/__tests__/bundleDiscountPricing.test.ts` — **16/16
  pass**: qualified pct discount, quote ≡ order-write equality, half-up penny
  rounding, single-item exclusion, missing/zero pct, 0–50 bounds + clamp
  normalisation, fee on discounted subtotal, legacy fee parity, seller switch
  off (no evidence query), insufficient declared items, evidenced vs
  unevidenced siblings, both write paths sourcing the shared lib, settings
  bound == CHECK bound.
- `cd web && npx tsc --noEmit` — clean.
- `git diff --check` — clean for all touched files (pre-existing trailing
  whitespace in unrelated `lib/auth.ts`/`lib/compliance.ts` hunks is not
  this task's). All changes uncommitted.

## Concerns / notes for parallel agents

- **Schema is one-listing-per-order.** "The bundle" is the evidenced set of
  same-seller listings in one checkout: each `POST /orders` prices its own
  item's discount and declares siblings via `bundleListingIds`, validated
  server-side (reservation / settled sibling order / live shipping quote).
  This fits the existing sequential per-item checkout writes — there is no
  multi-line order row; a true multi-item order table remains out of scope.
- **Migration numbering collision:** `346_listing_templates.sql` (W26-H,
  parallel task, uncommitted) also claims 346. Migrations are name-keyed and
  filename-sorted, and the two are schema-independent, so both apply safely —
  but the merge coordinator may want to renumber one for tidiness.
- `index.ts` carries unrelated pre-existing hunks (rate-limit allowList,
  /listings page anchor, listingTemplates import, auction fee projection) —
  untouched by this task; only the order-create/checkout/serializer region
  is W26-B.
- Public seller pct is published for any seller with the switch on; every
  saving line is gated on an actual positive priced discount, so no eligible-
  but-undiscounted surface overclaims.
- `GET /orders/:id` now emits `listSubtotalGbp`; `subtotalGbp` semantic is
  net — any future consumer summing gross should use `listSubtotalGbp`.
