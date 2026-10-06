# W29-A — Boost Shop on mobile (seller-facing) — REPORT

Scope held: `frontend/` only. `web/` and `backend/` untouched.

## Host surface

`SellerPromotionsPanel` is a full-screen `Modal` mounted by two hosts:
`frontend/src/screens/MyListingsScreen.tsx:433` and
`frontend/src/screens/InventoryManagementScreen.tsx:309`. Both share a
`useSellerPromotions` controller. The Boost shop section was mounted inside
the panel (header section above the promotion list) so both hosts inherit it
— the same placement web uses (ShopBoostSection above the seller-hub
promotions list).

## Files changed

- `frontend/src/services/promotionsApi.ts` — added the W28-D contract:
  `ShopBoostStatus`, `ShopBoostEnrolmentReport`, `ShopBoostEnableResult`,
  `fetchShopBoost()` (GET /seller/shop-boost → `{ ok, shopBoost | null }`),
  `enableShopBoost({ perListingDailyBudgetMinor })` (POST; 402
  INSUFFICIENT_BALANCE / 409 SHOP_BOOST_ALREADY_ACTIVE payloads surfaced via
  `code`/`error`), `endShopBoost()` (POST /seller/shop-boost/end →
  `{ ok, shopBoost, endedListings }`; 404 NO_ACTIVE_BOOST).
- `frontend/src/components/promotions/ShopBoostSection.tsx` — NEW. Self-
  contained section: fetches status when `active` flips on, owns the enable
  BottomSheet (variant="form") and the end ConfirmationSheet, notifies the
  host via `onChanged` so the promotions list refetches (boost enrolments
  are real listing_promotions rows). Live-listing count for the honest
  "up to £X/day" estimate comes from `fetchSellerInventoryTotals().active`
  (uncapped server total), fetched lazily when the sheet opens — omitted
  entirely when unknown, never fabricated.
- `frontend/src/components/promotions/SellerPromotionsPanel.tsx` — mounts
  `<ShopBoostSection>` above the list states; `handleBoostChanged` refetches
  the controller; new optional `onOpenWallet` prop forwarded to the 402 path.
- `frontend/src/components/promotions/index.ts` — barrel export.
- `frontend/src/screens/MyListingsScreen.tsx`,
  `frontend/src/screens/InventoryManagementScreen.tsx` — wire
  `onOpenWallet` (close panel → navigate('Wallet')), matching the
  PromoteListingSheet pattern.
- `frontend/src/__tests__/sellerPromotionsShopBoost.test.tsx` — NEW, 9 tests.

## States handled

- **loading**: slim skeleton row (icon + line + action block) — `busy` a11y.
- **load error**: muted error copy + 44pt "Try again" — only on first-load
  failure; a failed refresh never masks known state (`hasLoadedRef` keeps
  `load` stable so the `active` effect can't refetch-loop).
- **off**: explainer copy (web wording verbatim) + "Turn on" (primary, sm).
- **on**: "On" status word + "N listings boosted · £X/day each · up to
  £Y/day" + charged-today/all-time/impressions/taps meta + "N stopped —
  balance ran out" tail when `exhaustedListings > 0` + auto-boost note.
  Every figure is a real payload field; non-finite values render nothing.
- **enable**: budget field bounded to backend min/max (£1–£500/listing/day),
  inline estimate "N live listings — up to £X/day total", submit POSTs
  `perListingDailyBudgetMinor`; success → toast + section + list refresh.
  402 → backend insufficient-balance copy verbatim in-sheet + "Top up in
  Wallet" escape hatch. 409 already-active → sheet closes, status refetched,
  backend message toasted as `info`, list refreshed — not an error.
- **end**: ConfirmationSheet ("N boosted listings leave Sponsored
  placements…"), POST /end, optimistic off-state + list refresh; 404
  NO_ACTIVE_BOOST reconciles the same way as 409.

## Verification

- `npx tsc --noEmit -p tsconfig.json` — clean (0 errors).
- `npx vitest run src/__tests__/sellerPromotionsShopBoost.test.tsx` —
  9/9 pass: off state, on-state honest cost lines, exhausted tail, null-
  `endsAt` enrolment row ("Runs while Boost shop is on", never "Ends 1
  Jan"), enable-sheet estimate, enable POST payload + refresh, 402 verbatim
  copy + wallet hatch, 409 reconcile (refetch + info toast), end flow
  confirm + POST + refresh.

## Notes

- The null-`endsAt` boost-row copy in `PromotionRow` was already in place
  ("Runs while Boost shop is on"); the test now locks it.
- `onOpenWallet` is additive — hosts that don't pass it simply don't render
  the wallet button on the 402 path.
