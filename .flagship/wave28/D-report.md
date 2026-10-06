# W28-D — Boost Shop (Depop parity): whole-shop promotion toggle

Status: **implemented + verified**

## What shipped

A "Boost shop" scope on top of the existing flat-fee Sponsored-placement
system (migration 301). One seller toggle boosts every live listing under a
single per-listing daily budget and auto-boosts listings published while it
is on. The per-day budget billing model is unchanged — no fee-on-sale, no
shared-cap invention; each boosted listing is a real `listing_promotions`
row that bills its own `promotion_charges` day-fee through the existing
ledger path.

### Backend

- **`src/db/migrations/350_shop_boosts.sql` (+ `_down.sql`)**
  - `shop_boosts` table: `id`, `seller_id`, `per_listing_daily_budget_minor`
    (same £1–£500/day CHECK), `status` ('active'|'ended'), `ended_at`.
    Partial unique index = at most one active boost per seller (durable
    idempotency for re-tried enables).
  - `listing_promotions.shop_boost_id` FK → provenance + bulk-end target.
  - `listing_promotions.ends_at` → nullable; CHECK
    `ends_at IS NOT NULL OR shop_boost_id IS NOT NULL` so only boost-owned
    rows may be open-ended ("runs while the boost is on").

- **`src/lib/promotionServing.ts`**
  - `enrolShopBoostListings(db, boostId?)` — the durable sweep:
    `INSERT…SELECT` over active `shop_boosts` × seller's `active` listings,
    guarded by `NOT EXISTS (active promotion OR prior enrolment under THIS
    boost)`. Called inside `settlePromotionLifecycle`, which runs on every
    promoted-serving request — so enrolment is honest and durable across
    **every** create path (POST /listings, PATCH →active, catalog import,
    sync), not a front-end pretend. A listing the seller pulled out stays
    out for that boost; a *new* boost re-enrols.
  - `enrolListingInActiveShopBoost(db, sellerId, listingId)` — single-listing
    fast path used by the create hook; posts the day-1 fee immediately via
    `chargePromotionForToday` (same fail-closed path: unservable → paused
    with reason, unfunded → exhausted).
  - Serving clause `p.ends_at > NOW()` → `(p.ends_at IS NULL OR p.ends_at > NOW())`.

- **`src/routes/promotions.ts`** (additive; index.ts untouched for routes)
  - `GET /seller/shop-boost` — settles lifecycle first, then returns the
    honest rollup: boosted/paused/exhausted counts, `dailyTotalMinor`
    (budget × active enrolments — the "up to" figure), `chargedTodayMinor`,
    `totalSpendMinor`, `impressions`, `clicks`. `null` when off.
  - `POST /seller/shop-boost` — `{ perListingDailyBudgetMinor }`; 409 when a
    boost is already on (returns the live boost), 402 when the payable
    balance can't cover one listing-day (same fail-closed gate as the
    single-promotion create), then enrols + bills day 1 per listing and
    returns counted outcomes `{ enrolled, chargedToday, exhaustedToday,
    unservableToday }` — nothing hidden.
  - `POST /seller/shop-boost/end` — ends the boost and bulk-ends every
    non-ended enrolment; today's already-posted charges stand (same rule
    as ending a standalone promotion). 404 when off.
  - `promotion.ends_at` typed `string | null`; `shopBoostId` added to the
    promotion payload; resume route guards `ends_at != null`.

- **`src/index.ts`** — minimal additive hook (2 lines + comment + import):
  inside the existing "fresh activation" block of `POST /listings`,
  `enrolListingInActiveShopBoost` fires non-blocking so a newly published
  listing enrols and bills day 1 at publish. The sweep remains the durable
  backstop for every other path.

- **`src/routes/promotions.test.ts`** — fake DB extended for `shop_boosts`
  (insert/active-lookup/end), the INSERT…SELECT enrolment sweep (scoped,
  seller+single-listing, and unscoped variants), the rollup aggregates, and
  NULL `ends_at` semantics in the expired/serving filters. 5 new tests:
  enable enrols all live listings + bills each, honest GET rollup, sweep
  auto-enrols a listing activated later + it serves as Sponsored, end
  retires all enrolments + per-listing opt-out respected, and the gates
  (402 / 409 / 404). **27/27 pass.**

### Web (`web/`)

- **`lib/api/services/sellerHub.ts`** — `ShopBoostStatus`,
  `ShopBoostEnrolmentReport`, `fetchShopBoost`, `enableShopBoost`,
  `endShopBoost`; `SellerPromotion.endsAt` → `string | null` + `shopBoostId`.
- **`lib/data/fixtures-seller.ts`** — session-local demo boost
  (`sellerShopBoost` / `enableSellerShopBoost` / `endSellerShopBoost`)
  mirroring the sweep semantics (fresh boost id per enable; per-listing
  opt-out honoured). Demo rows carry `demo: true` — no fabricated spend.
  `SellerPromotionFixture.endsAt` → nullable + `shopBoostId`.
- **`lib/hooks/seller-queries.ts`** — `useShopBoost()` (live/demo union
  `ShopBoostRow`), `useShopBoostMutation()` (enable/end; invalidates
  promotions, shop-boost, my-listings, listings).
- **`components/seller/promotions/ShopBoostSection.tsx`** — flat hairline
  section on the promotions surface: off state explains the scope + opens a
  budget sheet quoting "N live listings — up to £X/day total"; on state
  shows Badge + tnum rollup (`N listings boosted · £X/day each · up to
  £Y/day`, charged-today/all-time/impressions/taps for live), "Turn off"
  confirm sheet stating that posted spend stands. Skeleton uses
  `role="status"`.
- **`useSellerPromotionsWorkflow.ts`** — exposes the boost query/mutation,
  live-listing count, enable/end handlers (`parseApiError` surfaces the
  backend's 402/409 copy verbatim).
- **`app/seller-hub/promotions/page.tsx`** — renders `<ShopBoostSection>`
  between the intro line and the list.
- **`PromotionListRow.tsx`** — open-ended rows show "runs while Boost shop
  is on" and `Boost shop` provenance instead of a blank ends date.

## Billing truth

- Per-day flat fee per listing — identical model to standalone promotions.
- UI copy always multiplies: "£X/day each · up to £Y/day" and "A listing
  your balance can't cover stops itself rather than serving free."
- No fee-on-sale or shared-cap language anywhere.

## Verification

- `backend/api npx tsc --noEmit` — clean for all touched files; the only
  project error is `src/search/evalFixturePool.ts` (untracked, owned by
  parallel agent B) — pre-existing, out of scope.
- `promotions.test.ts`: 27/27 pass (22 prior + 5 new).
- `web npx tsc --noEmit` — clean.
- `web eslint` on touched dirs — clean; repo-wide shows 1 pre-existing
  warning in `pdp-queries.ts` (not mine).
- `web/scripts/anti-patterns.mjs` — **12/12 clean**.

## Concerns / notes for parent

- `evalFixturePool.ts` tsc error (search agent B's untracked file) remains
  and will fail repo-wide `tsc` until they fix it.
- Enrolment sweep runs inside `settlePromotionLifecycle` on every serving
  request — one extra `INSERT…SELECT` per request; idempotent and indexed,
  proportional to the existing settle cost.
- Auto-boost on activation hooks `POST /listings` only; other activation
  paths (PATCH →active, catalog import, sync) are covered by the sweep on
  the next serving/status read — day-1 fee posts then, honestly.
- Mobile (`frontend/`) untouched — backend is shared, so the mobile
  SellerPromotionsPanel can adopt `GET/POST /seller/shop-boost` in a later
  wave.
- Not committed, per wave rules.
