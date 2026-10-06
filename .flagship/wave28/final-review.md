# W28 — Final cross-cutting review

**Scope:** cross-wave issues only — index.ts integration, shared-file collisions,
web/mobile↔API contract drift, fixture/live boundary, money/billing, deps,
regressions. Individual agent reports are in this directory.

**Verification actually run this pass:** `tsc --noEmit` clean in backend/api, web,
frontend (all three — the transient cross-wave errors reported mid-flight by B/D/G
are resolved now that everything landed). `node --test` orderDropoff +
orderSaleReceipt **25/25**, promotions **27/27**; vitest
mediaEmbeddingEncoderSeam **19/19**; `eval:search` 16/16 PASS vs baseline;
`anti-patterns.mjs` **12/12 clean** (the ShopBoostSection `aria-busy` hit flagged
by B/C is fixed — `role="status"` present at ShopBoostSection.tsx:65-68).

---

## Findings (ordered by severity)

### M1 — Medium. Mobile promotion contract drift: `endsAt` is now nullable, mobile type/render weren't updated
Backend `toPromotionPayload` now emits `endsAt: null` + `shopBoostId` for
boost-owned enrolments (`backend/api/src/routes/promotions.ts:83,101-103` —
migration 350 made `ends_at` nullable). Mobile never adopted this:

- `frontend/src/services/promotionsApi.ts:37` — `endsAt: string` (non-null, no
  `shopBoostId` field at all).
- `frontend/src/components/promotions/SellerPromotionsPanel.tsx:141-143` —
  `formatDay(promotion.endsAt)` unconditionally. `new Date(null)` coerces to
  epoch → a boost enrolment row renders **"Ends 1 Jan"** on the mobile seller
  surface the moment a seller enables Boost shop on web and opens
  SellerPromotionsPanel on native.
- Same risk shape in `PromoteListingSheet.tsx:244` — `createdPromotion?.endsAt`
  is guarded, so the create path is safe; only the panel regresses.

Web handled this correctly (`SellerPromotion.endsAt: string | null`,
PromotionListRow "runs while Boost shop is on"). D's report explicitly scoped
mobile out — this is the drift that creates.

### M2 — Medium-low. `POST /seller/promotions/:id/resume` can 500 on the active-per-listing unique index
`promotions.ts:430-435` — the resume `UPDATE … SET status='active'` is not
wrapped, unlike the create route which catches `23505 /
listing_promotions_active_listing_idx` → 409 (lines 222-234). Reachable
sequence: seller pauses a standalone promotion on listing L → enables Boost shop
→ the sweep enrols L because its NOT EXISTS guard only blocks `status='active'`
or prior rows under *this* boost (`promotionServing.ts:484-488`) → seller taps
Resume on the paused row (web shows the button for status 'paused',
PromotionListRow.tsx:134) → UPDATE violates the partial unique index →
unhandled 500. Same shape for 'exhausted' standalone rows and for resuming a
paused boost row after a manual promo took the active slot. Response should be
a 409 like create, not an opaque error.

### M3 — Low-medium (money). Boost end→re-enable rebills the same listings the same UTC day
`POST /seller/shop-boost/end` ends enrolments; a fresh `POST /seller/shop-boost`
creates a *new* boost id and brand-new `listing_promotions` rows
(`promotions.ts:745-806`). `promotion_charges` idempotency is per
`(promotion_id, charge_day)` (migration 301:77) — new promotion ids mean the
day fee legitimately posts again for every re-enrolled listing. A seller
toggling the boost off/on charges the per-listing day fee twice for identical
same-day placement. Each charge is a real, auditable debit so nothing is
*fabricated*, but a same-day coverage overlap is billed twice. Consider a
per-listing-day dedup or an honest "today's fee already posted — re-enabling
bills again" line in the end-sheet.

### M4 — Low-medium. Unmigrated-schema window: boost routes 500, serving degrades
If code ships before migration 350 runs: `GET /seller/shop-boost` calls
`settlePromotionLifecycle` (promotions.ts:691) → `enrolShopBoostListings`
queries `shop_boosts` → throws → 500 (not wrapped). `POST /seller/shop-boost`
likewise. Serving paths are safe — `fetchPromotedListingsForQuery` callers in
searchExtended.ts:575-622 and feed.ts:528-558 catch and fall back to organic —
but all sponsored slots (standalone promotions included) silently stop serving
until the migration lands, since the settle's first statement runs before the
sweep. Deploy ordering note: run 349+350 with/before the API deploy. (A's
receipt route is already unmigration-tolerant via `to_regclass` check,
orderSaleReceipt.ts:122-127.)

### M5 — Low. Enrolment INSERTs don't absorb the unique-index race
`enrolShopBoostListings` / `enrolListingInActiveShopBoost`
(`promotionServing.ts:468-532`) rely on `NOT EXISTS` + the
`listing_promotions_active_listing_idx` index as "belt and braces". Two
concurrent enrollers (sweep vs POST /listings hook vs a second sweep) can both
pass NOT EXISTS; the loser gets 23505 → propagates. Fire-and-forget callers log
and the serving callers degrade to organic, so impact is a warn-level blip —
but `GET /seller/shop-boost`'s unguarded settle means a losing race can also
500 that read. An `ON CONFLICT` or targeted 23505 retry would close it.

### L1 — Low. DropoffCodeSheet reports "no code" on any fetch failure
`DropoffCodeSheet.tsx:61-90` — a transient 5xx/network failure leaves
`liveCode.data` undefined → renders the honest-absence copy ("the shipping
label creates the tracking reference"), which asserts a label doesn't exist.
Should distinguish 409 NO_SHIPPING_ARTIFACT (honest absence) from transport
errors (retry/error state). `retry: 1` softens it but doesn't eliminate it.

### L2 — Low. `GET /seller/shop-boost` runs the global settle on every read
`promotions.ts:691` — every status read enrols all sellers' boosts and charges
all due promotions globally, not just this seller's. Correct but heavier than a
read implies; consistent with the existing lazy-billing model. Same applies to
the sweep inside every promoted-serving request (D already flagged: one extra
INSERT…SELECT per search/feed request).

### L3 — Hygiene. Zero-byte junk files pollute the tree
Untracked `nul`, `backend/api/nul`, `backend/api/src/nul`, `m[1]+'` (0 bytes —
Windows `>nul` redirect artifacts). Not wave-28's doing, but a blind
`git add -A` will commit them; `backend/api/nul` can't even exist on Windows
checkouts of a committed tree.

### I1 — Informational. Vitals `surface` semantic changed
`web/src/lib/vitals.ts:44-56` — `payload.surface` went from the platform label
`'web'` to the product surface (`home`/`discovery`/…), with `platform:'web'`
added for the old semantics. Verified nothing reads `surface='web'` today
(`routes/analytics.ts:124` lifts it into a column; no query/report consumes
vitals yet — G-report item 3). Contract is self-consistent; the only loss is
that pre-existing rows in `analytics_events` carry the old meaning — acceptable
drift, worth a footnote for whoever writes the reporting query.

### I2 — Informational. Fixture sweep guard diverges slightly from backend
Backend NOT EXISTS skips listings with `status='active'` promotions or prior
enrolment under this boost (`promotionServing.ts:484-488`). The fixture mirror
skips `status !== 'ended'` (`fixtures-seller.ts:1167-1171`) — paused fixture
promos block enrolment where the backend wouldn't. Demo-only divergence, no
money at stake; noted so the mirror doesn't get cited as the spec.

---

## Section verdicts

### 1. index.ts integration — CLEAN
- Single registration each: `registerOrderFulfilmentRoutes` index.ts:34819,
  `registerOrderSaleReceiptRoutes` :34822, `registerOrderDropoffRoutes` :34825.
  Grep confirms no duplicates; `routeRegistration.smoke.test.ts` passes.
- Ordering: all three register after the global `preHandler` auth hook
  (index.ts:1873) — every route is auth-gated unless in `isPublicRoute`
  (index.ts:1434-1503); none of the new paths are listed there. The per-route
  `request.authUser` checks in orderSaleReceipt.ts:174-201 and
  orderDropoff.ts:99-137 are the second layer, correct.
- No route shadowing: `/orders/:orderId/{sale-receipt,dropoff-code,
  parcel-recommendation}` are distinct suffixes beside existing
  `/events`, `/parcel/events`, `/ledger`, `/protection` siblings — Fastify
  radix matching, no collision.
- Boost enrol hook (index.ts:17795) sits inside the fresh-activation block
  (post-COMMIT, `effectiveStatus === 'active' && prior !== 'active'`),
  fire-and-forget with error logging — correct placement; failures retry via
  the sweep.

### 2. Shared-file collisions — CLEAN
- `EmptyState.titleAs` is optional, defaults `'h2'` (EmptyState.tsx:16,21) —
  all pre-existing callers unaffected; the three h1 opt-ins are
  whole-page states (bag/page.tsx:46, CheckoutStates.tsx:168,180,192 — each is
  the page's only heading in that branch).
- `PromotionListRow` after D+F edits is consistent: `endsAt` null-safe on both
  live and demo paths (:49-54), `shopBoostId` provenance handled (:52,87-93),
  no `fmtDay(null)` call remains.
- `MasonryBand` carries `role="list"` on both branches (:310,:343) — the
  `aria-required-parent` fix is present.
- `saleListingTaxonomyFor` exported once (fixtures-seller.ts:391), used only by
  fixtures-dropoff.

### 3. Contract drift — MOSTLY CLEAN (M1 is the exception)
- Sale receipt: backend emit (orderSaleReceipt.ts:350-374) matches web
  `OrderSaleReceipt` (domain.ts:722-751) and mobile `OrderSaleReceipt`
  (commerceApi.ts:699-720) field-for-field — clip union, nullable bounds,
  optional `issuedAt`, `isPreview` correctly client-side only.
- Dropoff: backend emit (orderDropoff.ts:148-161) matches web fetcher mapping
  (commerce.ts:1178-1209) and fixture `DropoffCode` (fixtures-dropoff.ts:22-32).
- Shop boost: backend payload (promotions.ts:661-681) matches web
  `ShopBoostStatus` (sellerHub.ts:645-667) exactly; enable/end shapes match.
- Encoder disclosure: additive fields (`queryVectorSource`, `encoderStatus`,
  `encoderRegistered/Lineage/Match`) — web types simply don't declare them;
  `embedderConfigured` stays `boolean` (visualSearch.ts:71), now live
  (backend visualSearch.ts:932). No break; clients just don't surface the new
  fields yet.
- **M1 above**: mobile `SellerPromotion.endsAt` non-null vs now-nullable wire.

### 4. Fixture/live boundary — CLEAN
- Demo receipt: `ord-1042` fixture stamps `clip.status:'no_recording'` (honest
  — fixtures have no capture), hook adds `isPreview`, UI renders a "Preview"
  chip + "Simulated receipt" footnote (OrderSaleReceiptSection.tsx:174-192,
  order-queries.ts:117-118).
- Demo boost: session-local store marks every row `demo: true`, UI shows a
  "Demo" badge and "Demo boost on — session-local, no spend" toast
  (ShopBoostSection.tsx:94, workflow:82); no fabricated spend/impressions.
- Fixture drop-off always `codeSource:'platform_reference'`, `live:false`,
  demo caption rendered (fixtures-dropoff.ts:50-58,
  DropoffCodeSheet.tsx:80-84, label page:380-385).
- Fixture parcel mirror is a verbatim copy of the backend module — tables,
  regexes, floor logic identical (verified side-by-side).

### 5. Money/billing — CLEAN with M2/M3 caveats
- No double-billing within a day: `(promotion_id, charge_day)` UNIQUE +
  ON CONFLICT DO NOTHING (promotionServing.ts:305-317); balance read under
  `FOR UPDATE` on the seller_payable account row (:328-333) serializes
  concurrent debits.
- Fail-closed preserved: insufficient balance → `insufficient_balance` charge
  row + status 'exhausted', never serves unbilled (:334-349); serveability
  re-check inside the charge transaction (:273-302).
- Opt-out persists: `p.shop_boost_id = sb.id` (any status) in the NOT EXISTS
  guard means a seller-ended/paused boost enrolment never re-enrols under that
  boost (:487). New boost id → re-enrolment is explicit seller action.
- End-boost bulk-ends all non-ended enrolments; posted charges stand —
  disclosed in the end sheet copy (ShopBoostSection.tsx:231-232).
- 402 gate before boost creation; 409 on already-active (handled incl. the
  concurrent-enable race via `shop_boosts_active_seller_idx` catch, :756-772).
- QR/dropoff ownership: `seller_id !== userId && !isAdmin` → 403 on both new
  orderDropoff routes (:122-128, :196-203); the code encodes only the seller's
  own order's tracking reference — no cross-user leak path. Sale receipt is
  buyer/seller/admin gated; clip URL never served past `receiptExpiresAt`.
- Caveats: M2 (resume 500), M3 (same-day re-enable rebilling) above.

### 6. Deps — CLEAN
`qrcode@^1.5.4` in web dependencies + `@types/qrcode@^1.5.6` in devDependencies
(package.json:23,35); lockfile carries qrcode 1.5.4 / @types 1.5.6 — identical
pins to frontend/package.json:142,175. `QRCode.create` resolves from the web
install (smoke-tested, 25-module matrix). Playwright + axe-core already
devDeps for F's harness.

### 7. Regression — CLEAN
- `PriceFacetGroup` deleted with zero dangling imports; `setPrice` fully
  removed from `useFilterSheetWorkflow`; RefinementRail:440 and
  FilterSheet:217 both consume `PriceRangeField`.
- Vitals beacon change is additive (`platform` preserves the old column
  semantics — I1). No backend consumer filtered on `surface='web'`.
- Migration prefixes 349/350 unique; the 325/325b "duplicate" is intentional
  and pre-existing (documented inside 325b's header — sorts between 325 and
  326); `check-migration-prefixes` isn't wired into ci-gates.yml, so no CI
  breakage.
- Prebid/earlier-wave surfaces untouched by this wave's diffs.
- All three packages `tsc --noEmit` clean; 25/25 + 27/27 + 19/19 tests pass;
  `eval:search` 16/16 PASS; anti-patterns 12/12.

## Deferred-but-known (not new — recorded for the tracker)
- No CI job runs `a11y:triage` or `check-migration-prefixes`; perf budget job
  is `continue-on-error: true` until burn-in.
- Field-side CWV budget enforcement needs a reporting query over
  `analytics_events` — taxonomy + tagging are in place.
- No real image encoder exists; the E seam activates on
  `VISUAL_EMBEDDING_*` env the moment one lands.
- `web/.next` in this workspace is stale — `perf:budget` needs a fresh build.
