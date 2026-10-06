# Wave 26 — Final Cross-Cutting Review

Date: 2026-10-05. Review-only pass over all eight Wave 26 bundles after the
scoped reviews and repairs (review-B/AH/CDF/G + repair-B/AH/CDF/G). Hunt list:
cross-agent integration in `backend/api/src/index.ts`, web↔API wire drift,
fixture/live boundary honesty, the end-to-end money path, named regression
surfaces, and git-status/report consistency. **No source code was modified.**

Verified during this pass: `tsc --noEmit` clean in `backend/api` and `web`;
`vitest run src/__tests__/visualSearchRoute.test.ts` → 29/29 pass;
`node --import tsx --test src/__tests__/bundleDiscountPricing.test.ts` →
21/21 pass (node:test dialect — picked up by `npm test`'s
`run-unit-tests.mjs`, deliberately not by `test:vitest`; vitest.config.ts
auto-includes only files importing `vitest`).

---

## Findings (severity order)

### F1 — MEDIUM. Live checkout postage under-reads on multi-item same-seller parcels; the W27-D per-item plumbing exists but is half-wired, and the "Calculating…" pending state is dead code.

The server charges postage **per item** (one `POST /orders` per listing, each
binding its own `shipping_quote_id` → `postage_fee_gbp`). The live order
summary still displays postage **per parcel** (one quote per seller), and the
pending/"Calculating…" state can never fire:

- `web/src/components/checkout/useCheckoutWorkflow.ts:176–179` — calls
  `checkoutTotalsWithDelivery(items, effectiveDelivery, { allowDefault })`
  **without** `liveQuotes`, so `parcelPostageCharged` takes the fixture branch
  (`checkoutViewModel.ts:114–122`) and `shippingFee` = one quote per seller.
- `web/src/components/checkout/OrderSummary.tsx:196` and
  `BreakdownSheet.tsx:93` — call `postagePendingFor(items, delivery)` without
  `liveQuotes`; the non-live branch falls back to `defaultParcelQuote()`
  (`checkoutViewModel.ts:46`), so `postagePending` is **always false** in live
  mode and the "Calculating…" postage line / "—" total
  (`OrderSummary.tsx:238–242`, `263–267`) are unreachable.
- `checkoutViewModel.ts:103–145` (`parcelPostageCharged`) already implements
  the correct live model — Σ per-item bound quotes, null while any item is
  unresolved — and `useCheckoutDeliveryState.ts:140–151` computes the same
  per-item charge for the picker's `optionChargesGbp`. The plumbing exists;
  only the two ledger call sites above were not threaded.
- Consequences: the "Place order · £X" button and Total
  (`CheckoutAside.tsx:103,247` ← `payableTotal` ← `totals.total`) understate
  the real charge by (N−1)× per-item postage for an N-item same-seller
  checkout — the exact shape Wave 26's bundle saving encourages — and the
  `onezeRequired` wallet-sufficiency gate reads the same under-read total.
  The charge itself is server-correct; this is a display/gating under-read.
  This is the documented review-B L14 residual; what is new is that the
  W27-D fix partially landed, leaving the pending state dead and the
  divergence still live.

### F2 — LOW. Payment-intent `platformFeeAmountGbp` metadata re-implements the fee with literals and diverges from `orders.buyer_protection_fee_gbp`.

`backend/api/src/index.ts:29706–29711` hard-codes `0.05`/`0.70`, derives the
base as `amountGbp / 1.05` (folding postage into the fee base), and skips the
`COMMERCE_PLATFORM_CHARGE_MIN_RATE` floor that `lib/orderPricing.ts:43–90`
owns. A £100 net + £3.50 postage order yields metadata fee ≈ £5.90 vs the
persisted £5.70. Bounded impact — the value is provider metadata only
(`createGatewayPaymentIntent`, index.ts:6592); settlement/escrow reads
`orders.buyer_protection_fee_gbp` (index.ts:6410, 7749, 7807, 34416). Still
drift on a money field in the same file that now imports the shared lib;
aligning it to `orderRow.buyer_protection_fee_gbp` (post-reprice) would
remove it.

### F3 — LOW. Orphaned import in `backend/api/src/index.ts`.

`BUNDLE_DISCOUNT_MIN_ITEMS` is imported at index.ts:479 and referenced
nowhere else in the file (grep count = 1). Dead import in the hot file —
drop it or use it; tsc does not flag it.

### F4 — LOW. Stale contract comment on the web bundle field.

`web/src/lib/api/services/checkout.ts:190–194` says declared bundle ids are
validated against "reservation, settled sibling order, unexpired shipping
quote". The backend deliberately dropped shipping quotes as evidence
(`lib/orderPricing.ts:196–198`; quote version `.2` = "real-order evidence
only"). Behaviour is correct; only the comment overstates the evidence model.

### F5 — LOW / boundary note. Fixture bundle semantics differ from live policy in two documented ways — internally consistent, but worth naming.

- `web/src/lib/data/fixtures.ts:1378–1380` — fixture `BUNDLE_RULE` discounts
  the whole seller group (10% of `subtotal`); live anchors the first
  `minItems−1` items at list price (`bundlePricing.ts:116–134`), so a fixture
  2-item bundle shows a larger saving than live would charge.
- `web/src/lib/data/fixtures-commerce.ts:451–453` — fixture `recordOrder`
  prices Buyer Protection on the gross price per item while live charges the
  fee on the discounted net. The fixture comment states the rule openly
  ("Buyer Protection and shipping are untouched"), and fixture display =
  record = charge — self-consistent demo semantics, not a defect.

Also observed: `GET /seller-hub/programme` still runs the
`persistSellerMetrics` write pipeline on a cold cache
(`sellerHub.ts:1052–1061`) — the repair removed the *warm-path* write/double
evaluation; cold-path lazy materialization is deliberate but means the GET is
not strictly read-only. No action required; recorded for honesty.

---

## Hunt-list verdicts

### 1. Cross-agent integration (`backend/api/src/index.ts`) — CLEAN (aside from F2/F3).

- Imports correct; `registerListingTemplateRoutes` at index.ts:42879;
  `lib/orderPricing.js` imports (index.ts:469–480) all used except
  `BUNDLE_DISCOUNT_MIN_ITEMS` (F3).
- `CHECKOUT_ORDER_COLUMNS` (33260) carries `bundle_discount_gbp` /
  `bundle_discount_pct`; `serializeCheckoutOrder` (33265–33284) emits
  `bundleDiscountGbp`/`bundleDiscountPct`/`listSubtotalGbp`. Detail
  (35180–35193) and `/users/:userId/orders` list (35559–35564) serializers
  emit the same fields; auction/live-lot orders flow through the same
  serializers and emit `0`, which the optional web fields accept.
- POST /orders (33716–33814), PATCH /orders/:orderId/checkout
  (34167–34245), and payment-intent re-validation (29658–29672) all call the
  shared lib; `repriceStaleBundleOrderDiscount` (8144–8269) locks the row,
  shrinks-only reprices, updates `buyer_protection_fee_gbp`/`total_gbp`,
  releases parked intents, writes `bundle.discount_repriced`, and is invoked
  from both `verifyReplayedOrderPayable` (8083–8111) and POST
  /payments/intents (29658). Bound-intent re-serve happens only after the
  reprice (29674–29694). Semantically coherent, not just tsc-clean.

### 2. Contract drift — CLEAN (aside from F4's stale comment).

- `bundleDiscountGbp`/`bundleDiscountPct`/`listSubtotalGbp`: backend
  serializers ↔ `CommerceUserOrderApi` (mappers.ts:1320–1324) ↔
  `mapCommerceUserOrder` (1393–1395) ↔ `CommerceOrder` (domain.ts:789–791) ↔
  `OrderCheckoutConfirmation` (commerce.ts:279–286) — aligned.
- Visual search: `categories`/`brands`/`facets.colors`/`regions` accepted and
  OR-unioned server-side (visualSearch.ts:55–125); web sends plural fields
  exactly when >1 value (visual-search-queries.ts:136–154); region cap 4 on
  both sides (`MAX_REGIONS`/`MAX_OBJECT_REGIONS`); response
  `refinementGuides {categories,brands,colors}`, `facets {colors,styles}`,
  `matchCount`, `retrievalMeta`, `embeddingRanking`, `objectIndex` →
  `objectIndexById` preserved end-to-end to the results grid.
- `page`: `/listings` treats it as OFFSET and ignores `cursor` when the
  anchor applies (index.ts:17040, 17131–17140); the web hook sends `page`
  only on the first fetch (queries.ts:60–69) so the two never collide;
  `/search/listings` page support predates Wave 26 (`searchExtended.ts`
  itself is unmodified — only its test file is).
- `SellerProgramme`: wire shape matches `web/src/lib/api/services/sellerHub.ts:387–447`
  field-for-field, including the `criteria` sub-shape
  (`sellerPerformance.ts:55–61`) and lower-cased tier ↔ `SellerStandardsTier`.

### 3. Fixture/live boundary — CLEAN with F5's documented divergences.

Listing-template fallback is restricted to transport failure/404/405
(`useListingTemplates.ts:57–59`, 137–161) — semantic refusals surface.
Fixture visual search mirrors live union semantics and discloses heuristic
ranking (`visualSearchEngine.ts:169–218`). Live bundle savings read only
server-published pcts (`pdp-queries.ts:161–174` → `bundlePricing.ts`).
Fixture order recording is internally consistent.

### 4. Money path — CLEAN for the bundle leg; postage diverges per F1.

Bag projection (`useBagWorkflow.ts:57–91`) → checkout totals
(`useCheckoutWorkflow.ts:176–204`, bound-order branch reads
`listSubtotalGbp`/net subtotal correctly) → per-item `POST /orders` with
`bundleListingIds` (useCheckoutPaymentExecution.ts:303–317) → PATCH re-bind
writes repriced values into the order cache (177–201) → payment-time
re-validation → receipt via wire-first `commerceOrderDetailFor`
(fixtures-commerce.ts:1096–1140). The anchor model (first `minItems−1`
items at list price) matches the server's evidence window — displayed never
exceeds charged. The divergences are F1 (postage display vs per-item
charge) and F2 (metadata fee drift); F5's fixture fee-on-gross is a
documented demo rule.

### 5. Regression surface — CLEAN.

- `parseTagInput` still splits pasted comma lists at commit
  (`tagTaxonomy.ts:86–90`); typed commas stay literal (`TagField.tsx:7–9,37`).
- `useResultsChips` `context` is consumed solely by `ActiveFilterChips`
  (aria-describedby sr-only text, chips:ActiveFilterChips.tsx:35,99–119) —
  no stale `ariaLabel` consumers remain.
- `BulkActionBar` props match its sole consumer
  (`ListingManagementTable.tsx:237–250`); no phantom header row.
- `ActiveFilterChips` per-chip removal with focus handoff and index-keyed
  unique ids (52–69, 99–101).
- `SearchField` combobox: `aria-owns` + `aria-controls` + `aria-activedescendant`
  consistent (83–100).
- Scope changes drop `?page` (BrowseClient.tsx:67, CategoryClient.tsx:140);
  `ResultsPagination` clamps to the known total and the out-of-range anchor
  gets a recovery state (RefinedResults.tsx:233–240, 359–365, 411–425).

### 6. Git-status / report consistency — CONSISTENT.

`.flagship/**/*.md` is gitignored (.gitignore:108), so the Wave 26 reports
(and this file) never appear in `git status` — not an inconsistency. Every
code file the reports claim is dirty or untracked as expected: modified
(`index.ts`, `mediaEmbeddings.ts`, `sellerPerformance.ts`, `sellerHub.ts`,
`sellers.ts`, `users.ts`, `visualSearch.ts`, `visual-search`, pagination,
bundle, template, and a11y web files) and new (`orderPricing.ts`,
`listingTemplates.ts`, migrations 346/347 + downs, `bundleDiscountPricing.test.ts`,
`useListingTemplates.ts`, `listingTemplates.ts` service, `listingTemplateStore.ts`,
`listingTemplate.ts` model, `ResultsPagination.tsx`, `SellerProgrammeCriteria.tsx`,
`bundlePricing.ts`, `DataTable.tsx`). `searchExtended.ts` is unmodified —
its page param predates the wave; only the test file changed. The remaining
~800 dirty/untracked entries are prior-wave and unrelated work; the tree is
cumulatively dirty, which the reports never contradicted.
