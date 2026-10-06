# Wave 18 — Task H: Orders + bag depth vs eBay/Vinted bar

Status: **DONE**
Scope honoured: only `web/src/components/orders/**`, `web/src/components/bag/**` (read-only), `web/src/app/orders/**`, `web/src/app/bag/**` (read-only), plus `web/src/lib/store/useStore.ts` (the bag's persisted store — required by the cross-tab DO item). `checkout/`, `offers/`, `wallet/` untouched.

## 1. Order lifecycle audit — contract findings per stage

The status rail is **not** a generic chip — `OrderTimeline.tsx` consumes the canonical `orderCapabilities` classifier (1:1 port of mobile) and renders real milestone truth:

| Stage | Real fields surfaced | Where |
|---|---|---|
| `created` | `checkoutExpiresAt` → ReservationCountdown; buyer primary = `pay` | OrderBannersRail, capabilities |
| `paid` | **`paidAt`** (now actually used — see changes), `shipByDate` → DispatchCountdown (seller, ticking, honest "Dispatch deadline unavailable" when absent), `fulfilmentSnapshot` (service/ETA/`trackingIncluded`), `dispatchExtension`, `slaBreach` | OrderBannersRail, DispatchExtensionBanner |
| `shipped`/`in transit`/`out for delivery` | `trackingNumber` + carrier/service, `shippedAt`, live parcel-events trail (`GET /orders/:id/parcel/events`), `estimatedDeliveryAt` + `etaWindow` (suppressed when stale — never a false promise), stale-tracking warning >48h | OrderTrackingSection, EtaBanner |
| `delivered` | `deliveredAt`, `inspectionDeadlineAt` + window → confirm-receipt only here (escrow honesty — never during transit) | InspectionBanner, timeline |
| `completed` | review flags (`hasReview`, auto-feedback labelled as such), receipt | OrderReviewCard |
| `cancelled`/`refunded`/`refunding` | single honest banner instead of a fake timeline | OrderTimeline early-exit |
| `delivery failed`/`returned` | CarrierFailureBanner; trail stays authoritative; timeline suppressed | CarrierFailureBanner |

Stage-appropriate next actions all resolve through `resolveCapabilities` (never local status-string re-parsing): buyer `pay`/`track_order`/`inspect`/`confirm_delivery`/`leave_review`/`report_issue`/`cancel` (created-only window); seller `dispatch` (guided DispatchSheet with tracking+carrier fields) / `propose_extension` / shipping-label open (`shippingLabelUrl` in More actions). Mobile ship-by grammar ported: "Post today / Post tomorrow / Post by Friday / Dispatch overdue — post now" in `OrderRow.shipByText`.

## 2. Orders list — already at parity, verified

Search (`OrdersSearchBar`), classification tabs with real counts (`all`/`needs_action`/`active`/`completed`/`cancelled` — deliberate web grammar chosen by an earlier wave), **role split present** via the filter sheet (`Role: All / Buying / Selling` — mobile uses tabs; web folds it into the sheet per its existing tab vocabulary), month grouping ("This month" / "September 2026"), Needs-attention lane sorted by rank + ship-by urgency, pagination with distinct load-more error, refresh, per-tab empty copy, row density = thumb + title + date + counterparty + caption + status pill + tnum price (lg upgrades to columnar eBay grammar). No changes needed.

## 3. Bag

- **Cross-tab sync was genuinely absent** — no zustand store in the app did it (only `lib/api/http.ts` syncs the auth session via `storage` events). Added the minimal fix per the DO: a `storage` listener on `useStore`'s persist key calling `useStore.persist.rehydrate()` (the `savedSearches` in-repo pattern). Key removal / `clear()` mirrors the `resetAccountSlices` account-owned reset rather than resurrecting stale state.
- Saved-for-later: present — `handleSaveForLater` moves to wishlist with honest sync-failure toast; `BagSellerGroup` renders "Save for later" per item.
- Per-seller grouping + bundle hint (wave 14): verified still surfacing — `sellerGroups(items)` + `BagBundleSuggestions` + sold-out/unresolved pruning copy.

## 4. Empty/error states in order-detail sub-panels — fixed the real gap

- **Tracking was the defect**: `showTracking` required evidence, so an in-transit order with no tracking rendered *nothing*; the live parcel-events fetch's `isLoading`/`isError` were dropped entirely (mobile surfaces `parcelError` as warning text above its timeline — parity gap). Now `trackingState` (`loading`/`error`/`ready`) flows workflow → `OrderMiddleSections` → `OrderTrackingSection`: loading line, error line + quiet Retry (real `refetch`), and three honest empty copies — untracked postage (`trackingIncluded === false` → "This delivery doesn't include tracking"), number issued awaiting first scan, or "No tracking reference yet". Delivered orders only mount the panel for evidence or an unresolved fetch.
- `paidAt` milestone stamp added to `OrderTimeline` (was `createdAt` echo; contract field existed but unused).
- Authentication (`isAuthenticationError` line), counterparty (`isLoading`), protection sheet (`isProtectionLoading`/`isProtectionError`) already differentiate. `useOrderReturnCase` failure stays silent — acceptable (absence ≈ no open case; mobile does the same).

## Files changed

- `web/src/lib/store/useStore.ts` — cross-tab storage listener (rehydrate + null-key reset)
- `web/src/components/orders/OrderTimeline.tsx` — `paidAt` on paid milestone
- `web/src/components/orders/detail/useOrderDetailWorkflow.ts` — expose `trackingState`, `trackingIncluded`, `retryTracking`
- `web/src/components/orders/OrderMiddleSections.tsx` — wider `showTracking` mount rules + prop pass-through
- `web/src/components/orders/OrderTrackingSection.tsx` — `eventsState`/`trackingIncluded`/`onRetryTracking` props; distinct loading/error/empty lines
- `web/src/app/orders/[id]/page.tsx` — wire the three new props

## Verify

- `npx tsc --noEmit`: **0 errors in my files**. Two pre-existing errors in `src/components/search/SearchClient.tsx:228,231` (`string | TrendingTerm`) belong to a **concurrent agent's in-flight search work** (also `OrdersSearchBar.tsx` has a 1-line width edit not mine — left untouched).
- `npx eslint` on all 6 touched files: **clean**.

## Notes for orchestrator

- Do not attribute the `SearchClient.tsx` tsc errors to this task; their owning agent should fix.
- `retryTracking` in the workflow is a fresh closure per render — fine for a page-level pass-through; memoise only if it ever lands in a memoised child's deps.
