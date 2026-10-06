# W26-B — Adversarial review: server-authoritative bundle discount

Scope reviewed: `backend/api/src/index.ts` (orders/checkout-pricing regions),
`routes/users.ts`, `routes/sellers.ts`, new `lib/orderPricing.ts`,
`db/migrations/346_bundle_discount_pct.sql` (+`_down`),
`__tests__/bundleDiscountPricing.test.ts`, `web/src/lib/commerce/bundlePricing.ts`,
and the web checkout/bag/bundle/settings/order-detail diffs.

Verdict: the core claim — "one shared function prices both paths" — is real and
correctly wired (`index.ts:33427-33438`, `33891-33903`), rounding is genuinely
half-up on integer pence, and escrow/refund/earnings are seller-funded by
construction via `subtotal_gbp`-as-net. The serious gaps are all in the
**evidence model**: the discount is granted on proof of *checkout intent*, not
proof of *purchase*, and the pay path never re-validates.

---

## Findings, ordered by severity

### HIGH

**H1. A buyer can claim the discount with no real siblings — evidence is
intent, not purchase.** `resolveBundleDiscountContext` (orderPricing.ts:233-271)
accepts three evidence channels, two of which cost nothing to fabricate:

- `commerce_shipping_quotes` evidence (orderPricing.ts:256-268): any
  authenticated buyer can mint a persisted, buyer-bound shipping quote for any
  listing for free (`POST /shipping/quotes`-style route at index.ts:32550-32749;
  up to 5 rows per call, 15-min TTL at index.ts:32685 — and renewable forever by
  re-requesting). A quote used as *evidence* keeps `used_order_id IS NULL`
  forever, so one minted quote for an expensive same-seller listing Y can
  justify discounts on unlimited cheap orders X while the buyer never buys Y.
- Reservation evidence (orderPricing.ts:241-246): a 'created' sibling order
  (itself needing only a free quote) keeps an `active` reservation for up to
  30 min — the buyer pays only the discounted target order and lets the
  decoy expire.

Attack: seller enables 50% → buyer quotes shipping for seller's £500 listing,
POSTs an order for the £10 listing declaring the £500 one → pays half price +
fee, seller eats the difference. Repeatable. The design comment ("the real
checkout flow quotes every bagged item") is true but conflates *priced* with
*purchased*; nothing requires the sibling to reach `paid` before the discount
settles, and there is no post-hoc clawback if siblings are cancelled/refunded
after this order pays.

**H2. Payment never re-validates the bundle — the PATCH re-resolution is
bypassable.** POST /orders accepts `addressId`/`paymentMethodId`/
`shippingQuoteId` upfront (index.ts:33032+ schema) and writes the discounted
`total_gbp`. `POST /payments/intents` charges `o.total_gbp` verbatim
(index.ts:29233) and `verifyReplayedOrderPayable` (index.ts:7973-8032) checks
only the order's *own* status/reservation — never sibling evidence. So: create
orders A+B (mutually discounted), cancel B, then pay A without any PATCH →
stale discount settles. The web client even skips PATCH when details are
unchanged (`alreadyBound`, useCheckoutPaymentExecution.ts:126-134), and the
own-reservation resume path returns the stale order untouched
(index.ts:33312-33328). The report's claim "a cancelled sibling drops out and
the discount recalculates rather than ghosting" is true **only when a PATCH
runs** — nothing enforces one before payment.

### MEDIUM

**M3. The platform-fee "parity" claim is false — a silent +1p buyer-protection
increase on ~252 subtotals.** The legacy formula `roundTo(subtotal*0.05+0.7, 2)`
and the new `Math.round(subtotalPence*0.05+70)` diverge whenever the true fee
lands on a half-penny and the float path lands below it (subtotal pence ≡ 10
mod 20, where the binary representation under-shoots). Verified empirically:
£1.30 → legacy £0.76 / new £0.77; £4.10 → £0.90/£0.91; £6.10 → £1.00/£1.01;
£10.30 → £1.21/£1.22 (252 divergences in the £0–£2000 sweep). The new value is
the *correct* half-up answer — the old code was undercharging by a penny — but
the report's "identical result"/"parity-tested" assertion is wrong, and the
change is a real buyer-facing fee increase. Worse, display surfaces still on
the old math now *understate* the charge: `GET /listings/:id`
buyerProtectionFee/estimatedTotal (index.ts:17740-17744, `.toFixed(2)` float
path) and web `protectionFeeFor` fallback (fixtures-commerce.ts:248, same float
formula, no pence conversion) — so PDP and the pre-write checkout projection
can show a fee 1p below what POST /orders charges. The test's "parity" coverage
(bundleDiscountPricing.test.ts:185-191) only asserts 4 convenient values.

**M4. Repriced totals from PATCH are discarded — display can lag the charge.**
In the bound-order resume flow, `completeOrderCheckout`'s response (which
carries the re-resolved `bundleDiscountGbp`/`totalGbp`,
index.ts:34029-34047) is ignored; `['order', id]` is invalidated only *after*
payment (useCheckoutPaymentExecution.ts:157-178). If a sibling dropped out and
the discount shrank, the buyer commits at a stale displayed total while the
intent charges the higher repriced one.

**M5. Partial-failure path strands discounts.** The multi-item loop pays each
order immediately after creating it (useCheckoutPaymentExecution.ts:254-291).
If item 2's write/quote fails after item 1 already paid (`failed.push`,
lines 229/243/291), item 1 keeps a discount computed on siblings that were
never purchased — no unwind, no PATCH re-run. This is the accidental version
of H1; the seller funds a bundle that didn't complete.

### LOW

**L6. Reservation evidence omits `expires_at > NOW()`** (orderPricing.ts:243-
245) — the POST conflict check for the *same table* checks it
(index.ts:33300). An expired-but-unswept `active` reservation (~1 min sweep
lag, longer if the sweeper stalls, index.ts:8331+) still counts as bundle
evidence.

**L7. `request_hash` sorts but never dedupes `bundleListingIds`**
(index.ts:33087 — `[...(payload.bundleListingIds ?? [])].sort()`). The report
claims "deduped+sorted"; `["a","a","b"]` and `["a","b"]` hash differently →
false `IDEMPOTENCY_PAYLOAD_MISMATCH` on replay of a semantically identical
request.

**L8. `qualifyingListingIds` order is DB-nondeterministic** (no `ORDER BY`,
orderPricing.ts:233-271). It's hashed into `quote_snapshot.bundleListingIds`
→ `quoteHash` varies across identical PATCH rebinds → the
`checkout.completed:${quoteHash}` dedup key (index.ts:33985) fails to dedupe
→ duplicate `order_events` rows per rebind.

**L9. PATCH can only shrink, never grow, the bundle.** The snapshot freezes the
*validated* set (index.ts:33458, re-read at 33886-33890); a sibling that failed
evidence at POST (e.g. quote not yet minted) is permanently excluded even if
the purchase genuinely completes before a later rebind. Fails safe
(under-discount), but asymmetric.

**L10. Settled-sibling window anchors `o.created_at`, not `paid_at`**
(orderPricing.ts:254). A sibling created early and paid near the end of its
30-min window sees its evidence expire mid-checkout; a later PATCH rebind of
the surviving order drops a *genuinely purchased* bundle's discount.

**L11. Web projector counts bag membership, server counts evidence.**
`liveBundlePlan` qualifies on `groupItems.length >= 2` for any same-seller bag
group (bundlePricing.ts:88-96); the server requires per-item evidence
(reservation/settled order/quote). A bagged item whose quote fetch failed
(`failedQuoteIds`, useCheckoutDeliveryState.ts:79-99) still inflates the
displayed saving and is still declared — server excludes it → displayed >
charged. Also `bundleDiscountMinItems` is fetched from the seller payload but
never passed to `liveBundlePlan` (hardcoded 2 at bundlePricing.ts:26;
BundleBuilder.tsx:127 reads it only for label copy) — divergence latent if the
server ever changes it. `useSellerBundlePcts` `staleTime: 60_000` adds up to a
minute of stale-pct projection.

**L12. `GET /orders` list emits net `subtotalGbp` without the discount
columns** (index.ts:35271) — any list consumer rendering `subtotalGbp` as
"item price" silently shows the discounted figure. Detail surfaces are wired
correctly (`listSubtotalGbp` + `bundleDiscountGbp`, index.ts:34905-34912;
OrderPurchaseSummaryCard "You earned" = itemPrice − discount = net ✓).

**L13. Deploy ordering**: `CHECKOUT_ORDER_COLUMNS` unconditionally selects the
new columns (index.ts:32974-32975) — code deployed before migration 346 runs
breaks every order read/write. Standard migration-order caveat, worth a line
in the merge notes. (The 346 listing-templates collision the report worried
about is resolved — that file now lives at `347_listing_templates.sql`.)

**L14. Pre-existing but amplified by this feature — postage is charged per
order, displayed per parcel.** Each per-item order binds its own shipping
quote (useCheckoutPaymentExecution.ts:219-264; index.ts:33475+) so an N-item
same-seller bundle pays N × postage, while OrderSummary/bag render one quote
per seller parcel (`parcelPostageWithSelection`,
checkoutViewModel.ts:50-63). On multi-item bundles — exactly the flow this
feature incentivises — the displayed payable total understates the sum of
charged order totals by (N−1) × postage. Not introduced by W26-B, but the
"Bundle saving −£X" line now sits inside a ledger whose total can exceed
what's displayed.

---

## Explicit answers to the hunt list

1. **Quote≡write divergence**: shared function holds for POST/PATCH writes, but
   see H2 (pay path skips re-resolution), M4 (PATCH response discarded), M3
   (fee display surfaces still on old math), L11/L14 (projector vs evidence).
2. **Rounding**: discount `Math.round(listPence*pct/100)` is exactly half-up —
   listPence×pct is an exact integer and /100 lands on representable .5
   boundaries only when remainder=50 (verified by exhaustive sweep: 0 failures
   across pence 1–100000 × pct {1,5,7,15,25,33,50}); `toPence` is error-free
   for all 2dp inputs. BUT see M3 — the *fee* formula is not parity-identical
   to what it replaced.
3. **Escrow/refund/earnings**: correct. Escrow releases `subtotal_gbp`
   (index.ts:5557-5619 via 6283); refund recovery claws back only the net
   subtotal (index.ts:5479-5484); revenue sums read `subtotal_gbp`
   (sellers.ts:738,803; sellerHub.ts:727,743). Discount is seller-funded by
   construction. Caveat: fee-on-net is a deliberate platform-revenue reduction
   (~5% of each discount) — documented, so not "silent" in the report, though
   M3's +1p shift *is* silent. Item-verification `itemValue` correctly uses
   gross (index.ts:33623, 34014, 33143-33146).
4. **Idempotency**: sorted `bundleListingIds` correctly enters `request_hash`
   (index.ts:33087) → a replay with a dropped sibling 409s ✓ — but not deduped
   (L7), and unstable `qualifyingListingIds` ordering weakens the
   checkout.completed dedup (L8).
5. **Evidence validation**: YES, a buyer can claim a discount without real
   siblings (H1) — quotes are free and reusable as evidence while `used_order_id
   IS NULL`; reservations prove a 'created' order, not a paid one. TOCTOU: the
   resolver runs inside the write transaction, but sibling rows aren't locked;
   a sibling can be cancelled between evidence-check and payment (H2). Also
   POST without `addressId` accepts quotes minted for *any* address
   (orderPricing.ts:266, `$5::bigint IS NULL` branch).
6. **PATCH re-resolution**: re-resolves correctly and can only shrink the
   discount (good), but it's opt-in — see H2; and it can drop a *real* bundle
   via the `created_at`-anchored window (L10).
7. **0 vs NULL**: consistent — all columns `NOT NULL DEFAULT 0`; zod `.int().
   min(0).max(50)` (users.ts PATCH) == CHECK bound; public pct gated on the
   boolean flag (sellers.ts:296-301). "Switch on, pct 0" = no discount
   everywhere. No NULL semantics exist to get wrong.
8. **Web projector parity**: math is identical (per-item pence, half-up, fee on
   net, min 2, clamp 0–50). Divergences: eligible-set is bag-membership not
   evidence (L11), non-qualifying items' fee uses the legacy float formula via
   `protectionFeeFor` (M3), `bundleDiscountMinItems` fetched but unused (L11).

## Non-findings confirmed

- Migration 346 up/down are idempotent and correctly ordered (constraints
  dropped before columns on down).
- offerAcceptance/auctions/liveLotEngine INSERTs rely on column defaults —
  never bundle; their quote snapshots carry no `bundleListingIds`, so PATCH
  can never discount them.
- Double-apply is impossible: PATCH recomputes from gross =
  `subtotal + bundle_discount_gbp` (index.ts:33884-33885).
- `min 2%` fee floor is dead code in both old and new formulas
  (5%·s+70p > 2%·s ∀s>0) — harmless parity, noted only for completeness.
- No new findings in users.ts/sellers.ts settings surface — bounds aligned,
  flag-gating correct.
