# W27-D — Per-order postage vs per-parcel display — REPORT

## Verdict on review-B L14: CONFIRMED (and worse than reported)

`commerce_shipping_quotes` rows are **per listing** (per item):
- `POST /shipping/quote` inserts one row per `listing_id` (`index.ts:32974–33004`).
- `POST /orders` binds exactly one quote per order and prices
  `postage_fee_gbp = shippingQuote.price_gbp` (`index.ts:33640–33713`);
  orders are single-listing. The web multi-item checkout creates **one
  order per item** (`useCheckoutPaymentExecution` phase 1), so an N-item
  same-seller checkout charges **N × per-item quote** while the ledger
  showed **1 × quote per seller parcel** (`checkoutTotalsWithDelivery`
  summed `parcelPostageWithSelection` once per group).

**Additional finding — `shipping_payer` is never honoured server-side:**
`sellerCovered` parcels (every item `shippingPayer === 'seller'`)
displayed "Free — seller pays" / "Free delivery", but the payment loop
binds a shipping quote for **every** item unconditionally and
`computeCheckoutOrderPricing` (lib/orderPricing.ts) always prices
`postageFeeGbp` from the bound quote — `shipping_payer` is read nowhere
in the order-write path. Seller-covered items were charged postage while
the UI claimed £0. Same for declared `shippingPrice === 0` claims.

Fixture mode is internally consistent and was left as the demo model:
`recordOrder` creates one order **per seller parcel** and charges one
postage per parcel, so per-parcel display is truthful there.

## What changed (display only — no server charge touched)

**Shared truth — `checkoutViewModel.ts`:**
- `pickItemShippingQuote(quotes, wantedCarrier)` — the exact pick the
  payment path binds (chosen carrier else first server-issued quote).
  Exported and reused by the payment hook so ledger and charge cannot
  diverge.
- `parcelPostageCharged(group, selection, {allowDefault, liveQuotes})` —
  with `liveQuotes` returns the real charge: Σ over **every item** of its
  own pick's price (integer-pence accumulation, `/100` at the boundary),
  `eachGbp` for the "N × £X" rollup, `itemCount`; `null` while any item
  is unresolved. Fixture (no `liveQuotes`) keeps per-parcel semantics.
- `postagePendingFor(items, selection, liveQuotes?)` — live pending is
  now per-item: any item without a pickable quote → "Calculating…"/"—".
- `checkoutTotalsWithDelivery(items, selection, {allowDefault,
  liveQuotes})` — `shippingFee`/`total` sum per-item charges in live;
  unchanged per-parcel in fixture.

**Checkout:**
- `useCheckoutDeliveryState` — live parcels are never `sellerCovered`
  (they are charged); `quotePending`/`quoteFailed` aggregate across all
  items in the parcel (previously first item only); VM gains
  `chargedItemCount` and `optionChargesGbp` (quoteId → the Σ-per-item
  charge that option bills, keyed on the carrier the payment path would
  actually bind). `liveQuotesReady` now requires every item to hold a
  pickable live quote — `canPay` stays off while the ledger can't show
  the true total.
- `useCheckoutPaymentExecution` — both order-create quote picks now call
  the shared `pickItemShippingQuote` (identical semantics, single source).
- `useCheckoutWorkflow` — totals now receive `liveQuotes`; `liveQuotes`
  returned for the surfaces.
- `DeliveryPicker` — row/option prices show the parcel's actual charge
  (`optionChargesGbp`), '—' while unresolved; multi-item parcels get
  "N items" caption context and the option sheet footer says
  "Postage is charged per item — N items in this parcel".
- `OrderSummary` — parcel postage line shows `formatPrice(charge.totalGbp)`
  with `· N × £X` / `· N items` suffix; "— combined"/"post together" copy
  is fixture-only; ledger line reads "Postage · N items" in live.
- `BreakdownSheet` — same per-item charge lines + rollup suffix.
- `CheckoutAside` / `checkout/page.tsx` — `liveQuotes` plumbed; pending
  check is per-item.
- `CheckoutSuccess`, order receipt, `OrderPurchaseSummaryCard`, order
  detail — **already truthful**: each renders that order's own
  `postageFeeGbp` (one order = one item), no change needed.

**Bag / bundle / discovery surfaces (live-mode honesty):**
- `useBagWorkflow` — `postageDeferred` now covers any live bag with items
  (a seller-covered bag no longer shows a £0.00 postage line).
- `BagSellerGroup`, `bag/page.tsx`, `BagBundleSuggestions`, `BundleTray`,
  `BundleBuilder` — "post together" / "Posts as one parcel" / "Combined
  shipping" / "one postage" copy is now fixture-only; live gets neutral
  copy (postage is not combined).
- `PdpShippingInfo`, `PdpSignalRow`, `PdpBuyDock`, `TileMetadata` —
  "Free postage — the seller covers delivery" / "Free delivery" chips
  render only in fixture mode; live PDP falls back to the declared
  shipping price or "Postage calculated at checkout".

## NOT changed (deliberate)

- Server charge semantics — combined-parcel pricing (one parcel per
  seller, one postage charge) is a **product + carrier-quote-model
  decision**: `commerce_shipping_quotes` is keyed per listing and the
  order schema is single-listing; real combined shipping needs a parcel
  quote model (per-seller order grouping or a multi-item quote row) and
  seller fulfilment semantics. Flagged as follow-up.
- The fixture model keeps per-parcel postage (matches `recordOrder`).

## Concerns / follow-ups for the parent agent

1. **`shipping_payer` is decorative server-side** — sellers can set
   "Free shipping" (sell flow sells them on "buyers see Free delivery"),
   but the buyer is still charged the bound quote and the postage_fee
   leg is credited (index.ts:5297+). Either the server must zero
   `postage_fee_gbp` for seller-paid listings or the sell option should
   be removed — product decision, charge-side. Sell-flow copy
   (`sellDraftTypes.ts:174`, `SellPreview`, `PostageSection`) still
   promises the feature in fixture/demo mode; left unchanged.
2. **Per-item quotes can differ within a parcel** (declaredValue differs
   per listing) — display now sums each item's own pick, and payment
   falls back to a fresh quote fetch when the cached list lacks a
   server id, so the displayed figure is the best available projection;
   a refetched quote could still shift the final charge (pre-existing).
3. Agent A note: `AuctionEndedState` uses `checkoutTotals` (flat
   SHIPPING_FEE) for a single-item payable projection — verify the
   auction-win checkout binds a real quote, or its postage estimate may
   diverge from the charge.
4. Mobile (`frontend/`) is single-item checkout — no parcel model; the
   same "seller covers postage" claim may exist there (owned by agent E).

## Files changed (web only — no backend edits)

- `web/src/components/checkout/checkoutViewModel.ts`
- `web/src/components/checkout/useCheckoutDeliveryState.ts`
- `web/src/components/checkout/useCheckoutPaymentExecution.ts`
- `web/src/components/checkout/useCheckoutWorkflow.ts`
- `web/src/components/checkout/CheckoutAside.tsx`
- `web/src/components/checkout/OrderSummary.tsx`
- `web/src/components/checkout/BreakdownSheet.tsx`
- `web/src/components/checkout/DeliveryPicker.tsx`
- `web/src/app/checkout/page.tsx`
- `web/src/components/bag/useBagWorkflow.ts`
- `web/src/components/bag/BagSellerGroup.tsx`
- `web/src/components/bag/BagBundleSuggestions.tsx`
- `web/src/app/bag/page.tsx`
- `web/src/components/bundle/BundleTray.tsx`
- `web/src/components/bundle/BundleBuilder.tsx`
- `web/src/components/pdp/PdpShippingInfo.tsx`
- `web/src/components/pdp/PdpSignalRow.tsx`
- `web/src/components/pdp/PdpBuyDock.tsx`
- `web/src/components/cards/TileMetadata.tsx`

## Verification

- `backend/api`: `npx tsc --noEmit` — clean (exit 0). No backend files touched.
- `web`: `npx tsc --noEmit` — clean (exit 0).
- `npx eslint` on all touched dirs/files — clean.
- `npx tsx --test src/__tests__/bundleDiscountPricing.test.ts` — 21/21 pass.
- No commits made.
