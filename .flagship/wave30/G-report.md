# W30-G — Seller bundle-discount settings control — report

## Verdict: write route + web UI already existed (uncommitted W26-B work in the
## tree); mobile got the parallel control; route validation tests added.

Server canon read from `backend/api/src/lib/orderPricing.ts`:
`BUNDLE_DISCOUNT_MIN_ITEMS = 2` (line 49), `BUNDLE_DISCOUNT_MAX_PCT = 50`
(line 51). Migration 346 (`src/db/migrations/346_bundle_discount_pct.sql`)
already carries `users.bundle_discount_pct` with `CHECK (>= 0 AND <= 50)` —
no 355_* migration was needed.

## What already existed (report per brief — not rebuilt)

- **Write route.** `PATCH /users/me/postage` —
  `backend/api/src/routes/users.ts:604-666`. Owner-scoped by construction:
  `WHERE id = $1` binds `request.authUser.userId` (line 644); there is no
  caller-supplied user id. Zod schema line 616:
  `bundleDiscountPct: z.number().int().min(0).max(50).optional()` — additive
  optional field merged at line 625. `GET /users/me/postage` returns
  `bundleDiscountPct` (lines 563-602).
- **Web UI.** `web/src/components/settings/PostageView.tsx`:
  toggle `Bundle discount` (lines 288-296) gates a preset-rate chip
  radiogroup {5,10,15,20,25}% (lines 301-335) with the honest copy
  "Reward buyers who take 2+ items in one order" (2 = the real
  minItems) and "Pick a rate — 0% discounts nothing" when unset. Save →
  `updatePostagePreferences` → PATCH (`web/src/lib/api/services/users.ts:717`),
  optimistic with revert + error toast (PostageView.tsx:178-205); hydrates
  from GET (lines 150-161). Type field at services/users.ts:695.
- **Note:** the web control exposes presets 5–25 only — the top of the
  validated 0–50 range (30/40/50) is not reachable from chips. Brief's
  "UI already exists" branch applied; flagged here rather than silently
  expanding product surface area.

## Added

### Backend — route validation tests (the gap the brief's Verify step named)

- `backend/api/src/routes/users.postage.test.ts` (new) — node:test dialect
  (picked up by `scripts/run-unit-tests.mjs`), real `registerUserRoutes` on
  bare Fastify + fake `pg.Pool`, production ZodError→400 error handler
  mirrored (index.ts:1945). 8 tests:
  - GET returns `bundleDiscountPct`
  - PATCH valid pct → 200; asserts `WHERE id = $1` binds the SESSION user
    (`params[0] === authed userId`) — owner-scope is structural
  - boundary 0 and 50 accepted
  - -1 / 51 / 100 → 400 and zero UPDATE statements issued
  - 10.5 / "15" / "high" / null / true → 400, no UPDATE
  - unauthenticated → 401, no UPDATE
  - empty body → 400 "No fields provided to update"
  - additive PATCH (bundleDiscount + pct + freeShipping in one call)

### Mobile — parallel control (seller settings surface exists: PostageScreen)

The mobile surface had the `bundleDiscount` toggle but no pct field —
plumbed end-to-end:

- `frontend/src/services/accountApi.ts:231-246` — `PostagePreferences` and
  `UpdatePostagePreferencesInput` gained `bundleDiscountPct` (GET wire
  already returns it).
- `frontend/src/store/useStore.ts:298-306` — store interface field;
  default `bundleDiscountPct: 0` (line 1628). Optimistic-update + rollback
  plumbing (`updatePostagePreferences`, lines 1629-1638) now carries the
  field to PATCH automatically; `hydratePostagePreferences` rehydrates it.
- `frontend/src/screens/PostageScreen.tsx` — same control as web: when the
  switch is on, a labelled "Discount per item in a bundle" row with preset
  chips {5,10,15,20,25}% (lines 295-336), radio a11y roles, "Pick a rate —
  0% discounts nothing" guidance. Copy now honest and minItems-sourced:
  the toggle read "Bundle discount on postage / Save on multi-item orders"
  (wrong — the discount prices off the ITEM subtotal, orderPricing.ts:29);
  now "Bundle discount / Reward buyers who take 2+ items in one order"
  with `BUNDLE_DISCOUNT_MIN_ITEMS = 2` stamped as a mirror constant
  (lines 54-62, same convention as web/src/lib/commerce/bundlePricing.ts:35).
  Persisted pre-upgrade prefs may lack the field — screen reads `?? 0`
  until mount-time hydrate lands (line 164).

### Not touched (per constraints)

`orderPricing.ts`, `promotions.ts`, checkout files — untouched. Web
PostageView — untouched (UI existed). No migration (346 covers it). No
backend route code changes — the write path already shipped.

## Files

- new: `backend/api/src/routes/users.postage.test.ts`
- edited: `frontend/src/services/accountApi.ts`,
  `frontend/src/store/useStore.ts`, `frontend/src/screens/PostageScreen.tsx`

## Verify

- `node --import tsx --test src/routes/users.postage.test.ts` — 8/8 pass
- `backend/api` `tsc --noEmit` — clean
- `web` `tsc --noEmit` — clean
- `frontend` `tsc --noEmit` — clean
