# UPX-3 — Commerce truth constants + offer/bundle honesty

Date: 2026-10 · Branch: `feat/product-detail-contract-media-device-closure` @ `05fddc78`
Scope owned: `web/src/lib/commerce/**`, `web/src/lib/data/fixtures-commerce.ts`, `web/src/components/bag/**`, `web/src/components/offers/**`, `web/src/app/offers/**`, `web/src/app/bag/**`
Sources: `docs/research/uiux-parity-2026-10/03-competitor-depop.md` §5.2/§5.4/§5.5/§5.8, `05-competitor-adjacent-set.md` §3/§4.

---

## 1. Backend findings — what is actually enforced

Audited `backend/api/src` (routes/services/config/migrations). The backend is **not** fixture-era: offer and dispute windows are server-enforced. Constants published on the web now mirror these exactly.

| Window | Backend enforcement site | Value | Status |
|---|---|---|---|
| Offer expiry (response window) | `routes/listingOffers.ts:28-33` — `expiryHours` zod-bound min 1 / max 168 / default 48 on create, counter and offers-to-likers; `expires_at = now + expiryHours` (lines 516, 792, 1655); lazy read-path expiry (`mapRow`), bulk sweep `expireOverdueOffers` (line 160), 410 on accept/counter past deadline (lines 696, 1142, 1319, 1418); counter depth capped at 10 (line 702) | **1–168 h (7 days), default 48 h** | **enforced** |
| Return/claim window | `routes/returns.ts:43` `RETURN_WINDOW_DAYS = 14` (CRA 2015 short-term rejection right), measured from `delivered_at`, gate at lines 515-528 answers `RETURN_WINDOW_EXPIRED`; only `delivered`/`completed` orders qualify (line 51) | **14 days from delivery** | **enforced** |
| Seller response → step-in | `routes/returns.ts:34` `SELLER_RESPONSE_WINDOW_HOURS = 72`; `computeStepInEligibleAt` publishes `stepInEligibleAt` (line 333); `POST /return-cases/:id/step-in` enforces the timing before flipping to `appealed`. Backend comment: *"never hard-code a different figure in UI copy"* | **72 h** | **enforced** |
| Buyer-protection escrow hold | `config.ts:432-438` `buyerProtectionHoldHours` (env `BUYER_PROTECTION_HOLD_HOURS`, default 48, clamp 0–168); on delivery escrow release is scheduled at `delivered_at + hold` (`index.ts:6241-6271`); release sweep (`index.ts:13236`) pays only when the hold elapsed **and** no dispute/return case is open (`index.ts:13301`, `34628`) | **48 h post-delivery** | **enforced** |
| Auto-feedback (buyer silence) | `config.ts:553` `autoFeedbackWindowDays = 14` | 14 days | enforced (review domain, out of UPX-3 scope) |
| Dispatch SLA | `config.ts:558` `dispatchSlaDefaultDays = 3` | 3 days | enforced (already canon via `web/src/lib/commerce/dispatch.ts`) |

**Depop-benchmark figures the backend does NOT enforce** (kept as `published-only`, never rendered as user-facing copy):

- **14-day offer windows** (Depop help 4412315779345): the backend caps offers at 168 h — a 14-day offer is a state the API rejects with 400. Publishing 14 days would be fabrication.
- **Issue raiseable only after 5 days** (Depop help 4417835938577): the backend allows raising a return **immediately** on delivery inside the 14-day window. Publishing the 5-day wait would tell buyers to wait when they can raise now — the inverse lie.
- **30-day SNAD claim window**: the enforced claim window is **14 days** (`RETURN_WINDOW_DAYS`). No 30-day window exists.
- **Auto-refund on seller silence** (Depop: no response in 48 h → auto-refund): this backend never moves money on a timer. Silence behaviour = escrow hold (48 h) keeps funds un-releasable while any dispute is open; after 72 h seller silence the **buyer gains the step-in right** (`appealed`); the platform's ruling — not a timer — issues the refund. Modelled as `AUTO_REFUND_ON_SELLER_SILENCE = false` (`published-only`).

## 2. Constants published

**New file: `web/src/lib/commerce/marketplaceWindows.ts`** (no prior windows constants existed — verified against `offerRules.ts`, `dispatch.ts`, `capabilities.ts`, `payments.ts`).

Enforced (each doc-commented with its backend citation):
- `OFFER_EXPIRY_MIN_HOURS = 1`, `OFFER_EXPIRY_MAX_HOURS = 168`, `OFFER_EXPIRY_DEFAULT_HOURS = 48`, `OFFER_MAX_COUNTER_ROUNDS = 10`
- `RETURN_WINDOW_DAYS = 14`
- `SELLER_RESPONSE_WINDOW_HOURS = 72`
- `BUYER_PROTECTION_HOLD_HOURS = 48`

Published-only (Depop benchmark, explicitly marked not-enforced):
- `DEPOP_BENCHMARK_OFFER_RESPONSE_DAYS = 14`
- `DEPOP_BENCHMARK_ISSUE_RAISEABLE_AFTER_DAYS = 5`, `DEPOP_BENCHMARK_SNAD_CLAIM_WINDOW_DAYS = 30`
- `AUTO_REFUND_ON_SELLER_SILENCE = false`

Render helpers so prose never re-inlines a number: `BUYER_PROTECTION_HOLD_LABEL` ("48 hours"), `RETURN_WINDOW_LABEL` ("14 days"), `SELLER_RESPONSE_WINDOW_LABEL` ("72 hours"). Type `EnforcementStatus = 'enforced' | 'published-only'`.

## 3. Fixture changes — `web/src/lib/data/fixtures-commerce.ts`

`offerExpires(hours)` (hour-scale: 26/20/22/30) → `offerExpiresInDays(days)`, day-scale and inside the enforced 1–168 h bounds (a >7-day fixture would be a state the live API 400s; an hour-scale one demos a flash-sale the product doesn't have):

| Offer | Was | Now |
|---|---|---|
| `of-1` received, pending | 26 h | **2 days** — kept as the near-expiry row for urgent-countdown UI testing |
| `of-2` received, countered | 20 h | **3 days** |
| `of-4` sent, countered | 22 h | **5 days** |
| `of-5` sent, pending | 30 h | **7 days** (`OFFER_EXPIRY_MAX_HOURS / 24`) — exercises long-countdown rendering |

`recordSentOffer` / `counterOffer` defaults `48` → `OFFER_EXPIRY_DEFAULT_HOURS` (same value, now sourced).

## 4. Bundle decision + evidence

**Backend truth:** the only bundle shape server-side is the seller preference **flag** `postage_bundle_discount` (`routes/users.ts:572-650`, migration `049`, default TRUE) — a postage-preference toggle that **no checkout/order pricing path ever reads**. Grep across `backend/api/src` for bundle logic in orders/checkout returns nothing else. There is no server-applied percentage bundle discount.

**Decision: option (a)** — hide the discount claim in live mode, keep the suggestion rail (the suggested listings are real). **Already implemented** in the working tree; verified rather than rebuilt:
- `useBagWorkflow.ts` — live payable total subtracts `0` bundle discount (line ~76); comment now cites the backend evidence.
- `BagOrderSummary.tsx` — live renders "Bundle posts together — no checkout discount" (informational), never a −£ line; the −£ `BUNDLE_RULE_LABEL` line is fixture-only.
- `BagSellerGroup.tsx` — all % off / savings chrome gated `DATA_MODE !== 'live'`.
- `BagBundleSuggestions.tsx` — live copy: "More pieces from @user — they post together" (no saving claim); fixture copy keeps `BUNDLE_RULE_LABEL`.
- Checkout (`useCheckoutWorkflow.ts` `bundleDiscount = DATA_MODE === 'live' ? 0 : …`, `bundleCharged={DATA_MODE !== 'live'}`) — consistent.

No contradiction remains between what the bag advertises and what the server honours.

## 5. Trust-copy canon result

Grep of `web/src` for "Buyer Protection" / "Protection" / "buyer-protection" across PDP trust block (`PdpPriceBlock`, `PdpSignalRow`, `BuyPanel`), checkout (`CheckoutAside`, `OrderSummary`, `BreakdownSheet`), receipt (`OrderReceipt`), help, terms, `/buyer-protection`, bag, auth walls, auctions:

**Canon = "Buyer Protection", one name everywhere. No competing name exists** (no "Depop Protection"-style split, no "Purchase Protection"/"Thryft Protection"/money-back variants). Sentence-case "Buyer protection fee" appears only as ledger-row labels — same name, no drift. **Zero files changed** for the name; the Depop §5.8 anti-pattern is already avoided.

## 6. Window copy bound to constants

- `BagTrustBadges.tsx` — trust-modal "Sellers do not receive payment until **48 hours** after delivery" now renders `BUYER_PROTECTION_HOLD_LABEL` (was a magic literal).
- `BagSellerGroup.tsx` — seller header "Dispatches in **24–48h**" was the only surface contradicting the dispatch canon (PDP/checkout read `DISPATCH_SLA_DAYS` = 3, backend `dispatchSlaDefaultDays`). Now `groupDispatchLabel(items)`: the listing's own `dispatchSlaDays` when present, else `DISPATCH_SLA_DAYS` — "Dispatches within N days", PDP grammar.
- `OfferRow.tsx` countdown — verified already timestamp-derived (`formatTimeLeft(expiresAt)`), no magic window numbers; fixtures now feed it day-scale deadlines.
- Orders surfaces render `stepInEligibleAt` / `inspectionDeadlineAt` / `returnWindowDeadline` from server timestamps — no local re-derivation found.

## 7. Cross-surface contradiction found (NOT mine — flagged for owners)

The enforced return window is **14 days**, but three non-owned surfaces tell buyers **2 days**:
- `web/src/app/help/page.tsx` — "report it within 2 days of delivery" (×2 FAQs)
- `web/src/app/buyer-protection/page.tsx` — "Report it within 2 days", "within 2 days of the delivery scan"
- `web/src/app/terms/page.tsx` — "you then have 2 days to report an item that isn't as described"

The "2 days" figure appears to conflate the escrow hold (48 h) with the claim window (14 days). `CheckoutAside.tsx`/`BreakdownSheet.tsx` correctly say 14 days. This is the exact two-names-for-one-promise defect class UPX-3 exists to kill — the owning team should unify on `RETURN_WINDOW_DAYS` from `marketplaceWindows.ts`. (Also noted: `BidPanel.tsx` "Funds released 48h after delivery" is correct vs the backend but hard-coded.)

## 8. Files changed

| File | Change |
|---|---|
| `web/src/lib/commerce/marketplaceWindows.ts` | **new** — enforced + published-only window constants with backend citations |
| `web/src/lib/data/fixtures-commerce.ts` | offer fixtures hour-scale → day-scale (2/3/5/7 d); defaults sourced from `OFFER_EXPIRY_DEFAULT_HOURS` |
| `web/src/components/bag/useBagWorkflow.ts` | live-bundle honesty comment now cites backend evidence (behaviour unchanged — already correct) |
| `web/src/components/bag/BagTrustBadges.tsx` | escrow-hold copy bound to `BUYER_PROTECTION_HOLD_LABEL` |
| `web/src/components/bag/BagSellerGroup.tsx` | dispatch promise bound to SLA canon (listing SLA → `DISPATCH_SLA_DAYS`); "24–48h" removed |

Untouched per brief: globals.css, search/, feed/, pdp/, scripts/ui-contract.mjs, DESIGN-SYSTEM.md.

## 9. Verification

`cd web && npx tsc --noEmit` → **clean (exit 0, zero errors)**. (One transient `PdpGallery.tsx` error during the run belonged to a concurrent pdp/ edit by another agent; settled clean on re-run and is outside UPX-3 ownership.)
