# Wave 16 — Agent B report: /checkout vs Baymard checkout research

Date: 2026-10-02 · Scope: `web/src/app/checkout/**`, `web/src/components/checkout/**`, `web/src/components/bag/**` (read-only context: `pdp/BuyPanel.tsx`, layout chrome).

## Audit result (what already existed)

The tree carried substantial in-flight work matching this brief — I preserved it and filled the real gaps:

- **AddressPicker** already collapsed to an entered-values summary with "Edit" + `useEditFocus` (in-flight `SelectionSummary` grammar).
- **PaymentPicker** had just gained the same collapse grammar (`PaymentRowBody`/`WalletRowBody`) and the payment encapsulation (`rounded-lg border border-border bg-surface p-4` + "Secure payment — we never store full card details" lock line).
- **CheckoutAside** CTA already re-labelled `Place order · £X` / `Place order · N 1ZE`; **OrderSummary** retitled "Review order"; **CheckoutFormRail** hairline before payment already removed.
- **DeliveryPicker** rows are already value summaries ("Royal Mail Tracked 48 · 2–3 days · Tracked · Estimated · £3.49") with an in-place Sheet edit affordance — the Baymard "Change" affordance for delivery. Seller-covered parcels honestly render no affordance (nothing to change).
- **Review shows knowns only** — verified: every ledger line (items, per-parcel postage from the buyer's chosen quote, buyer-protection fee, verification "Free/Included", bundle discount) derives from upstream selections; nothing appears for the first time at review. No change needed.
- Failure data preservation was already true (all selections are React state; nothing resets on a failed `handlePay`).

## What I changed

### `web/src/components/checkout/SelectionList.tsx`
- **Collapse only chargeable selections.** `PaymentPicker` previously collapsed whenever *any* selection existed — including an expired card or an underfunded 1ZE wallet, which would have rendered a "complete-looking" summary while Pay stayed disabled. Now `collapsed = (selectedChargeable || walletComplete) && !editing` where `walletComplete` requires `available >= needed`. An unchargeable pick stays expanded where its Expired badge / "Not enough 1ZE" warning is actionable. The "Done" affordance still keys off `hasSelection` so users can re-collapse manually. Maps to: *edit at review, not back-nav* + *accordion summaries must be review-true*.

### `web/src/components/checkout/CheckoutAside.tsx`
- **Failure recovery (#5):** `payErrorRef` + effect — when `payError` appears, the alert scrolls into view (`block: 'center'`) and takes programmatic focus (`tabIndex={-1}`), so keyboard/AT users land on the error and its "Try again" action instead of hunting for it. `role="alert"` already announces it.
- **Shared commit label:** extracted `ctaContent` so the aside CTA and the new commit bar can never diverge.
- **Sticky small-screen commit bar (#2):** below `lg` the summary column falls under the rail and Place order would sit below the fold at review. A `fixed` hairline-topped flat strip (`z-sticky`, `lg:hidden`) now pins "Total £X" + the same `Place order · £X` button at the viewport bottom — offset `calc(68px + env(safe-area-inset-bottom))` below `md` to clear `MobileTabBar`, `bottom-0` on `md`–`lg`. `z-sticky` (20) < `z-modal` (50): Sheets/toasts still layer above it. Flat `bg-surface` + hairline — no shadow/glass, consistent with the surface budget.

### `web/src/components/checkout/AddPaymentSheets.tsx`
- **Autofocus first failing field (#5):** both `submit()`s now `requestAnimationFrame`-focus the first invalid input (`addr-*` / `card-*` ids) after `setErrors` — keyboard users start the fix at the error, entered values preserved.
- **`aria-invalid` + `aria-describedby`** wired on all 8 sheet inputs to `SellField`'s existing `${id}-error` alert nodes.
- **In-sheet save failure:** `AddAddressSheet` async (live) save rejection previously surfaced only via `addressSaveError` in the rail — *behind the still-open sheet*. Added `saveError` state + `role="alert"` line inside the sheet (same copy the page uses), cleared on open/submit. The page-level banner remains as fallback after the sheet closes.

## Research mapping

| Baymard finding | Status | Where |
|---|---|---|
| Edit at review, not back-nav (68% fail) | ✅ existed for address/delivery; payment collapse existed; I tightened collapse to chargeable-only | `SelectionList.tsx` |
| Place Order prominent + above fold at review; review ≠ confirmation | ✅ label + "Review order" existed; I added the small-screen commit bar (the aside drops below the fold <lg) | `CheckoutAside.tsx` |
| Payment-field visual encapsulation | ✅ existed — single bordered region, flat, reserved for payment; hairline before payment removed upstream | `SelectionList.tsx`, `CheckoutFormRail.tsx` |
| Review shows knowns only | ✅ verified — no change needed; ledger derives from upstream selections | — |
| Failure recovery: preserve data, autofocus/autoscroll, inline messages | ⚠️→✅ data preservation existed; I added alert focus+scroll, first-field focus in both sheets, in-sheet save error | `CheckoutAside.tsx`, `AddPaymentSheets.tsx` |
| Accordion summaries as order review | ✅ existed (address, payment, per-parcel delivery values); chargeable-gating keeps them honest | `SelectionList.tsx` |

## Verification

- `npx tsc --noEmit` (from `web/`): **clean, exit 0**.
- `npx eslint` on all touched files: **clean, no output**.
- No dev server / `next build` run per wave rules.

## Honest limitations

- The sticky commit bar shows whenever `!lg`, including while `canPay` is false — intentional (disabled state communicates readiness), but it does persist during scroll; no IntersectionObserver hide-when-aside-visible logic was added to keep the pattern simple.
- `payError` is a single order-level message; there is no per-field server error mapping for the *place-order* submit (the contract surfaces a string, not field errors) — field-level inline recovery exists only in the capture sheets, which do have per-field errors.
- No visual regression pass was possible (no dev server allowed); the encapsulation and commit bar were verified by typecheck/lint and token reuse only.
- Delivery section has no explicit "Change" link in its header — each parcel row *is* the edit affordance (pressable row → quote Sheet). Non-switchable parcels have nothing to change, so no affordance renders. Judged compliant.

## Integration requests (out-of-scope shared files — NOT edited)

1. **`web/src/components/sell/SellField.tsx`** (shared): inputs rendered via `children` slot can't get `aria-invalid`/`aria-describedby` from the field chrome itself — I wired it at each callsite instead. A cleaner fix is `SellField` cloning its child input to inject `aria-invalid={!!error}` + `aria-describedby`, which would propagate to sell/auth forms too.
2. **`web/src/components/layout/AppShell.tsx` / `MobileTabBar.tsx`**: checkout might merit `immersive`-style chrome (no tab bar) — pushed screens like `/inbox/*` already do this. A commitment flow arguably shouldn't offer one-tap exit to Explore mid-pay. Left alone per scope; flagging as a product decision.
3. **`web/src/app/checkout/page.tsx` `pb-24`**: the mobile commit bar + tab bar consume ~145px of viewport bottom; current padding (96px page + 76px main) clears it, but a `pb-28 lg:pb-24` bump would add margin if the bar grows. Not needed today.
