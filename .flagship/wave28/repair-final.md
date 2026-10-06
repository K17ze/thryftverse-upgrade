# Wave 28 — Repair Report (final-review findings)

Repair of `.flagship/wave28/final-review.md` findings. The dispatched repair
agent (158e6bf2) applied the code fixes + tests, then hit the subagent rate
limit before writing this report; the orchestrator verified each fix against
source and completed cleanup + this file.

## M1 — mobile contract drift on `endsAt` — FIXED
- `frontend/src/services/promotionsApi.ts`: `SellerPromotion.endsAt` is now
  `string | null` with a doc note (NULL lawful only for boost-owned rows,
  migration 350); `shopBoostId?: string | null` added.
- `frontend/src/components/promotions/SellerPromotionsPanel.tsx:140-159`:
  `formatDay` only runs when `endsAt != null`. Null+boost → "Runs while
  Boost shop is on" / "Ran while Boost shop was on" (web parity with
  PromotionListRow); null without boost → guarded "Ongoing" fallback
  (unreachable via CHECK constraint, never an epoch date).

## M2 — resume 500 on 23505 — FIXED
- `promotions.ts:430-456`: the resume UPDATE is wrapped in try/catch; a
  `listing_promotions_active_listing_idx` violation returns the same
  409 `PROMOTION_ALREADY_ACTIVE` contract as create.

## M3 — end→re-enable same-day rebill — FIXED
- New migration `351_promotion_charges_listing_day.sql` (+down): adds
  `promotion_charges.listing_id` (backfilled, NOT NULL) and partial unique
  index `(listing_id, charge_day) WHERE status='charged'` — one paid
  coverage claim per listing per UTC day regardless of which promotion id
  paid it. `insufficient_balance` rows deliberately do not block.
- `promotionServing.ts:307-355`: charge insert carries `listing_id` with
  bare `ON CONFLICT DO NOTHING`; an absorbed insert disambiguates own-row
  replay vs another promotion's coverage and returns
  `'listing_day_covered'` (settled at £0, auditable). New outcome added to
  `PromotionChargeOutcome`; enable route handles it (promotions.ts:811).
- Deploy ordering: migration must run with/before the API deploy that
  inserts `listing_id` (column becomes NOT NULL).

## M5 — enrolment race — FIXED
- Both enrolment INSERTs (`enrolShopBoostListings` sweep and
  `enrolListingInActiveShopBoost` create-hook) now end in
  `ON CONFLICT DO NOTHING` — concurrent enrollers lose cleanly instead of
  propagating 23505.

## L1 — DropoffCodeSheet transport error copy — FIXED
- `web/src/components/seller/DropoffCodeSheet.tsx:52-122`: "no code — the
  label doesn't exist" now renders only for 409 `NO_SHIPPING_ARTIFACT`
  (`noArtifact` check); 409 retries disabled. Other failures get a generic
  error + "Try again" (network vs server copy distinguished).

## L3 — junk files — FIXED
- Deleted `nul`, `backend/api/nul`, `backend/api/src/nul`, `backend/nul`,
  `m[1]+'` (Windows NUL redirect accidents; would have polluted `git add -A`).

## Documented, not code-changed
- **M4 deploy ordering**: run migrations 349+350+351 with or before the API
  deploy; serving paths already degrade to organic pre-migration, only the
  seller-facing shop-boost routes 500.
- **L2**: `GET /seller/shop-boost` runs the global settle on read —
  accepted: lazy settlement is the documented billing model (no scheduler).
- **I1**: vitals `surface` tag semantic change noted; `platform:'web'`
  preserved for the old dimension.
- **I2**: fixture sweep guard divergence (`status !== 'ended'` vs backend
  `'active'`) is demo-only.

## Verification
- `npx tsc --noEmit` clean in backend/api, web, frontend.
- `node --import tsx --test src/routes/promotions.test.ts`: 30/30 pass —
  includes new coverage: "resume returns 409 (not 500) when a boost
  enrolment took the listing's active slot", "ending and re-enabling Boost
  shop the same UTC day never rebills a listing", "a concurrent enroller's
  active-slot claim is absorbed by ON CONFLICT, not raised".
