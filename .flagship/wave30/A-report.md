# W30-A — Postage model v2: shipping_payer honoured + seller combined-postage opt-in

Brief: `.flagship/wave30/briefs/A-postage-model-v2.md`
Branch: `feat/product-detail-contract-media-device-closure`
Status: implemented. **No commit was made.**

## What changed

### Source of truth — `backend/api/src/lib/orderPricing.ts` (new postage section)

Shared, integer-pence postage pricing used by every write path so quote ≡
order-write ≡ payment charge can never diverge:

- `PostageModel` — `per_item | seller_covered | combined_payer | combined_member`.
- `PostageGroupMember` / `PostageGroupContext` / `PostageChargeDecision`.
- `decidePostageCharge(ctx)` — pure decision:
  - `shipping_payer === 'seller'` → `seller_covered`, buyer charge `0` (wins
    over everything, including a combined group).
  - combined opt-in + ≥2 validated same-seller members → the group bills the
    MAX single-item quote: the max-quote listing's order is `combined_payer`,
    siblings are `combined_member` at £0. Ties break by ascending listing id.
  - settled sibling postage (`orders.postage_fee_gbp` on paid/shipped rows)
    counts toward the group — the live payer bills only the residual, so
    Σ charged across the group is always exactly the max single-item quote.
  - opt-out / single member → `per_item` (historical summation).
- `resolvePostageGroupContext(db, input)` — reads `users.combined_postage`,
  then validates declared sibling listings against REAL order evidence (a
  'created' sibling order holding a live reservation, or a settled sibling
  inside the bundle session window). Client-declared ids alone never form
  a group; different sellers are priced independently because membership is
  scoped `o.seller_id = $3`.
- `postageBreakdownSnapshot(decision, self)` / `postageBreakdownFromSnapshot(qs)`
  — the audit block frozen into `orders.quote_snapshot.postage` (model,
  frozen shipping_payer, item postage, groupListingIds, groupPostageGbp,
  payerListingId) and read back for receipts/re-binds.

### Migration — `354_combined_postage.sql` (+ `_down.sql`)

- `users.combined_postage BOOLEAN NOT NULL DEFAULT FALSE` — the seller opt-in
  (the brief's `seller_settings.combined_postage`; this repo keeps seller
  settings on `users`).
- `orders.postage_model TEXT NOT NULL DEFAULT 'per_item'` + CHECK allowing
  the four models. Down migration drops the constraint and both columns.
- Both idempotent (`IF NOT EXISTS` / `DROP … IF EXISTS`).

### Order write paths — `backend/api/src/index.ts`

- `POST /orders`: resolves `resolvePostageGroupContext` (fresh
  `listings.shipping_payer`, bound quote price, declared `bundleListingIds`),
  prices via `computeCheckoutOrderPricing` with `decidePostageCharge` output,
  persists `postage_model`, `postage_fee_gbp`, the `quote_snapshot.postage`
  audit block and the quote hash (which now covers the postage policy).
- `PATCH /orders/:orderId/checkout`: same resolution on re-bind; the frozen
  snapshot `shipping_payer` keeps a covered line free across re-binds.
- `repriceStaleOrderPostage` + `verifyReplayedOrderPayable`: after a
  combined-group write, sibling 'created' orders are repriced (residual
  math) inside the same transaction; parked payment intents are released
  and provider-cancelled post-commit; a stale combined intent replay fails
  closed with `POSTAGE_REPRICED` instead of charging a stale amount.
- `serializeCheckoutOrder` and the order GET/list serializers emit
  `postageModel` + `postage` (from `quote_snapshot.postage`); pre-v2 orders
  serialize `postage_model` default `'per_item'` and `postage: null`.
- `POST /shipping/quote`: resolves `listings.shipping_payer`, returns
  `shippingPayer` + `buyerPostageGbp` (0 when seller-covered) per quote row;
  `shipping_payer` rides inside the quote hash so a re-flag mints a
  different quote.

### Seller settings + public seller payload

- `GET|PATCH /users/me/postage` (routes/users.ts): `combinedPostage`
  boolean, owner-scoped write (`WHERE id = $1`), zod-validated.
- `GET /sellers/:id` (routes/sellers.ts): public `combinedPostage` so the
  bag/checkout projection can name "Combined postage" only off
  server-published truth.

### Web (`web/`)

- Contracts/mappers: `postageModel`, `postage` breakdown, quote
  `buyerPostageGbp`/`shippingPayer` (`lib/contracts/domain.ts`,
  `lib/api/mappers.ts`, `lib/api/services/commerce.ts`, `sellers.ts`,
  `users.ts`, `lib/hooks/pdp-queries.ts` builds `combinedBySeller` from
  `GET /sellers/:id`).
- Checkout view model (`checkoutViewModel.ts`): `parcelPostageCharged`
  prices seller-covered items £0, projects the group MAX under the
  server-published opt-in, returns null while a buyer-paid quote is
  unresolved ("Calculating…" never a fabricated figure).
- `SELLER_COVERED_POSTAGE_LABEL` hoisted to `lib/commerce/postage.ts`
  (`'Free delivery — covered by seller'`, exact) and re-exported from the
  view model; used by `DeliveryPicker`, `OrderSummary`, `BreakdownSheet`,
  `OrderReceipt`, and now the PDP/tile surfaces (`PdpBuyDock`,
  `PdpSignalRow`, `PdpShippingInfo`, `TileMetadata`, `SellPreview`) — W27-D's
  live-mode suppression of the covered claim is lifted ONLY for
  `shippingPayer === 'seller'`, which the order write now honours.
- "Combined postage" labels render only when `combinedPostage` is
  server-published (checkout) or persisted `postageModel` is `combined_*`
  (receipt). No UI line is labelled free when the buyer is charged.
- Seller settings: `PostageView` + `usePostagePrefs` combined-postage
  toggle persisted via `PATCH /users/me/postage`.

### Mobile (`frontend/`)

- `services/commerceApi.ts`: `PostageModel`, `PostageBreakdown`,
  `CommerceOrder.postageModel/postage`, quote `buyerPostageGbp`/
  `shippingPayer`, order-list fields.
- `utils/checkoutFlow.ts`: `SELLER_COVERED_POSTAGE_LABEL` (same exact
  string); `CheckoutPostageOption.buyerPostageGbp`/`sellerCovered` mapped
  from the quote.
- `CheckoutScreen` + `useCheckoutPaymentFlow`: buyer-facing postage is
  `boundOrder.postageFeeGbp ?? quote.buyerPostageGbp ?? priceFromGbp` —
  the order signature, bound-order equality check, gross totals, 1ZE
  estimate and delivery row all bill the £0 seller-covered figure, and the
  row/breakdown render the exact covered-by-seller copy.
  `CheckoutDeliverySelector` shows the buyer postage per quote.
- `TransactionBreakdown` + `OrderReceiptScreen` + `OrderDetailScreen`:
  postage row labels `Combined postage` for `combined_*` models and the
  exact seller-covered wording for `seller_covered`.
- PDP detail surfaces (`CommerceActionDock`, `CommerceTrustDossier`,
  `ShippingReturnsInfo`, `ItemDetailSheets`) render the exact label for
  seller-covered listings.
- `PostageScreen` + `accountApi` + `useStore`: seller combined-postage
  toggle persisted via `PATCH /users/me/postage` with optimistic rollback.

## Per-item status

- `shipping_payer='seller'` → buyer postage £0 — Done (`decidePostageCharge`, orderPricing.ts)
- Exact copy "Free delivery — covered by seller" — Done (web + mobile shared constant; checkout rows, breakdown, receipts, PDP/tile)
- Never label a buyer-paid line free — Done (label renders only for `seller_covered` / `shippingPayer==='seller'`)
- Mixed seller/buyer lines honest — Done (covered items contribute 0 to the group max; per-line truth preserved)
- `users.combined_postage` opt-in, default false — Done (migration 354 + GET/PATCH /users/me/postage)
- One seller + opt-in → max single-item quote — Done (payer = max-quote listing)
- Multiple sellers priced independently — Done (evidence query scoped `o.seller_id = $3`)
- Opt-out → per-item summation — Done (`per_item` path unchanged)
- Grouping persisted for audit — Done (`orders.postage_model` + `quote_snapshot.postage`)
- Checkout shows truthful "Combined postage" — Done (server-published flag / persisted model only)
- Sibling repricing + settled residual — Done (`repriceStaleOrderPostage`, in-tx UPDATE, released intents cancelled post-commit)
- Stale payment replay protection — Done (`verifyReplayedOrderPayable` → `POSTAGE_REPRICED`)

## Tests / checks (actual results)

- `node --import tsx --test src/__tests__/postageModelV2.test.ts` — **26 pass, 0 fail**
  (seller-covered £0, payer precedence, per-item default, max-quote billing,
  deterministic tie-break, opt-out, residual after settled siblings, covered
  members in a group, evidence gate, snapshot round-trip, migration + write-path
  source locks).
- `node --import tsx --test src/routes/users.postage.test.ts` — **12 tests pass**;
  the process-level 90s timeout is the known ioredis reconnect under no local
  Redis (the repo runner uses `--test-force-exit`; not a test failure).
- `node --import tsx --test src/__tests__/bundleDiscountPricing.test.ts src/__tests__/checkoutMoneyPathGuards.test.ts` — **43 pass, 0 fail**.
- `npx tsc --noEmit` backend/api — **exit 0, no output**.
- `npx tsc --noEmit` web — **exit 0, no output**.
- `npx tsc --noEmit` frontend — **exit 0, no output**.

## Files changed (this task)

Backend:
- `backend/api/src/db/migrations/354_combined_postage.sql` (new)
- `backend/api/src/db/migrations/354_combined_postage_down.sql` (new)
- `backend/api/src/lib/orderPricing.ts` (postage model v2 section)
- `backend/api/src/index.ts` (POST /orders, PATCH checkout, shipping quote
  endpoint, serializers, sibling repricing, payment re-validation)
- `backend/api/src/routes/users.ts`, `backend/api/src/routes/sellers.ts`
- `backend/api/src/__tests__/postageModelV2.test.ts` (new)
- `backend/api/src/routes/users.postage.test.ts`

Web:
- `web/src/lib/commerce/postage.ts`, `web/src/lib/contracts/domain.ts`,
  `web/src/lib/api/mappers.ts`, `web/src/lib/api/services/commerce.ts`,
  `web/src/lib/api/services/sellers.ts`, `web/src/lib/api/services/users.ts`,
  `web/src/lib/hooks/pdp-queries.ts`
- `web/src/components/checkout/checkoutViewModel.ts`,
  `useCheckoutDeliveryState.ts`, `useCheckoutWorkflow.ts`,
  `useCheckoutPaymentExecution.ts`, `OrderSummary.tsx`,
  `BreakdownSheet.tsx`, `DeliveryPicker.tsx`, `CheckoutAside.tsx`,
  `web/src/app/checkout/page.tsx`
- `web/src/components/orders/OrderReceipt.tsx`
- `web/src/components/settings/PostageView.tsx`, `usePostagePrefs.ts`
- `web/src/components/pdp/PdpBuyDock.tsx`, `PdpSignalRow.tsx`,
  `PdpShippingInfo.tsx`, `web/src/components/cards/TileMetadata.tsx`,
  `web/src/components/sell/SellPreview.tsx`,
  `web/src/components/sell/model/sellDraftTypes.ts`

Mobile:
- `frontend/src/services/commerceApi.ts`, `frontend/src/services/accountApi.ts`,
  `frontend/src/store/useStore.ts`
- `frontend/src/utils/checkoutFlow.ts`,
  `frontend/src/hooks/checkout/useCheckoutPaymentFlow.ts`,
  `frontend/src/screens/CheckoutScreen.tsx`, `PostageScreen.tsx`,
  `OrderReceiptScreen.tsx`, `OrderDetailScreen.tsx`
- `frontend/src/components/checkout/CheckoutDeliverySelector.tsx`,
  `frontend/src/components/orders/TransactionBreakdown.tsx`,
  `frontend/src/components/itemdetail/ItemDetailSheets.tsx`,
  `frontend/src/components/commerce/detail/CommerceActionDock.tsx`,
  `CommerceTrustDossier.tsx`, `ShippingReturnsInfo.tsx`

## Notes / known limits

- Orders remain single-listing rows; combined postage lands as
  `combined_payer` (max-quote listing, residual charge) + `combined_member`
  (£0) siblings — Σ across the group equals the max single-item quote.
- Mobile checkout is single-item (never declares `bundleListingIds`), so it
  cannot itself form a combined group; receipts still render `combined_*`
  truthfully for web-created orders.
- The worktree contained ~1000 unrelated modified files before this task;
  none were overwritten or conceptually included — **no commit was made**.
