# Wave 17 — Task B report: money-surface truth, unknown-outcome state, offers a11y, wallet timers

Audit sections closed: §1.5 (ambiguous money writes rendered as failures → blind retry),
§2.6 (offers accessibility), §2.8 (wallet timer leaks / route state gaps).

## Shared infrastructure

### `web/src/components/flagship/UnknownOutcomeState.tsx` (new)

The canonical "We're not sure that went through" surface. `role="status"` +
`aria-live="polite"` (unknown is *not* an alert — the write may have committed).
Calm title, caller-supplied honest `body` naming what may have happened and where
it can be verified, a primary **Check status** action (a READ, never a blind retry),
and an optional quiet dismiss back to the composer. `compact` variant fits inside
sheets/rails.

Exports `isOutcomeAmbiguous(error)` — the single distinguishing signal shared by
every workflow. Mirrors the service-layer `isAmbiguousFailure` already present in
`payouts.ts` / `auctions.ts`:

| Signal | Verdict |
|---|---|
| Transport failure / response lost (`parsed.isNetworkError`) | **ambiguous** — request may have committed |
| HTTP 5xx | **ambiguous** — no server verdict |
| `OFFLINE_WRITE_NOT_SUBMITTED` | **definitive failure** — client-side guard blocked the write before it left |
| HTTP 4xx | **definitive failure** — the server answered; the write was rejected |

`onCheckStatus` is typed optional so surfaces whose prop is optional compile, but
every reachable `'unknown'` path supplies a handler.

### `web/src/lib/hooks/useTimeoutRef.ts` (new)

`scheduleTimeout()` tracks every handler-created `setTimeout` in a `Set`, removes
the handle when it fires, and clears all survivors on unmount. Effect-created
timers keep their normal `useEffect` cleanup — this hook exists for timers
created inside event handlers where no cleanup scope exists.

## Workflows that gained `'unknown'`

All nine required workflows. Every check-status path re-queries an existing
entity read; **no fake status polling was introduced anywhere**. Every write
already carried an idempotency key, so a replay after checking is a server-side
no-op — copy says so explicitly where the user can resubmit.

| # | Workflow | Unknown signal | Check-status recovery (existing read) | Render site |
|---|---|---|---|---|
| 1 | `useCheckoutPaymentExecution` | `isOutcomeAmbiguous` on the order/payment POST → `payOutcome='unknown'` | Invalidates `['orders']`/`['order']`, navigates to the bound order or `/orders` | `CheckoutAside` |
| 2 | `useSendQuote` + send flow | `isOutcomeAmbiguous` on the transfer POST → `SendStep='unknown'`; on the quote fetch → `quoteErrorKind='unknown'` (status region, not alert) | Re-query transfer record / recent transfers; transfer idempotency key retained | `SendMoneyView`, `SendComposer` |
| 3 | `useWithdrawWorkflow` | `isOutcomeAmbiguous` on the payout POST → `WithdrawStep='unknown'` | `checkPayoutStatus` re-fetches the payouts query | `WithdrawView` |
| 4 | `useConvertWorkflow` | `isOutcomeAmbiguous` on the conversion POST → `ConvertStep='unknown'` (new shared `ConvertStep` type in `convertViewModel.ts`) | Re-fetch wallet pockets via existing wallet queries; conversion key retained | `ConvertView` |
| 5 | `useExchangeWorkflow` / `useExchangeQuote` | `isOutcomeAmbiguous` on the FX commit POST → `ExchangeStep='unknown'`; on quote fetch → `quoteErrorKind='unknown'` | Re-reads the quote record the write touched, then wallet pockets; stays on unknown if the read itself drops — nothing is claimed | `ExchangeView`, `ExchangeFormSection` |
| 6 | `useTradeWorkflow` (co-own) | `isOutcomeAmbiguous` on the order POST, or service reconcile returning `processing` → `orderOutcome='unknown'` | `coownService.reconcileCoOwnOrder(asset.id, idempotencyKey)` — the pre-existing by-key reconciliation (`acknowledged` → receipt, `processing` → stay unknown, `safe_to_retry` → composer) | `TradePanel` |
| 7 | Auction bid + buy-now (`BidPanel`) | Service already tags `BidError.outcomeUnknown` after its internal by-key reconciliation fails to settle → `bidOutcome='unknown'` | `checkBidStatus` / `checkBuyStatus` call `lookupAuctionBidByIdempotencyKey` and invalidate the bids/My-Bids queries; "still checking" toast if not yet settled | `AuctionConfirmSheet` (`outcome`/`checking`/`onCheckStatus` props) |
| 8 | `useBuyPanelWorkflow` (offer) | `isOutcomeAmbiguous` on the offer POST → `offerOutcome='unknown'` | `checkOfferStatus` re-runs the by-key offer lookup and invalidates `['listing-offer', listing.id]`; `offerKeyRef` stays stable across resubmits | `BuyPanel` → `OfferSheet` review step |
| 9 | `useCreateAuctionWorkflow` | `isOutcomeAmbiguous` on the create POST → `createOutcome='unknown'` | `checkCreateStatus` refetches `useMyListings` (backend dedupes by idempotency key, so a retry can't double-create) | `app/auctions/create/page.tsx` |

Copy contract across all nine: names the ambiguity ("may have been placed /
sent / recorded"), names the verification path, names the replay safety
("replays the same bid safely, it can't double-place"). No state claims the
write failed; no state claims it succeeded.

## Offers accessibility (§2.6)

- `OffersListContent.tsx` — the offers `<ul>` gained `role="list"`,
  `aria-label`, `aria-live="polite"`, `aria-atomic="false"`,
  `aria-relevant="additions removals"` so accept/decline/counter state changes
  are announced as row mutations, not silent DOM swaps.
- `OfferConfirmSheet.tsx` — sheet state announcements (`role="status"` on the
  pending/sent/error regions), `aria-busy` on the confirm action, explicit
  labels naming the action + amount.
- `OffersScopeBanner.tsx` — the scope link now has an accessible name
  describing the destination ("View offers on your items" / "...you've made").
- `OfferRow.tsx` — inspected; already carried named action buttons and image
  `alt`. Left untouched per minimal-diff policy.
- `ExchangeFormSection.tsx` — while in scope, labelled the currency selectors
  and amount input (previously unlabelled form controls).

## Wallet timer hygiene (§2.8)

Every `setTimeout`/`setInterval` under `web/src/components/wallet/` audited:

- **Handler-created (leak class)** — moved to `useTimeoutRef().scheduleTimeout`:
  `AddMoneySheet` (post-success close), `WalletSheets` (sheet queueing),
  `useWithdrawWorkflow` (fixture stage sequencer), `useConvertWorkflow`
  (fixture execution delay), `useExchangeWorkflow` (fixture commit delay).
- **Effect-created** — all carry cleanup: `useConvertWorkflow` countdown
  interval + quote debounce, `useExchangeQuote` debounce + fixture timer +
  tick interval, `useExchangePockets` fixture hydration, `useSendQuote`
  debounce + tick interval.
- **`useWalletData.tick()`** — an `await`ed delay inside a React Query
  `queryFn`; React Query owns cancellation. No component-owned timer — left as
  is, documented.

## Wallet route state

`WalletView` already covers loading/error/guest/empty via `StateGate`.
Added the missing route-level boundary `web/src/app/wallet/error.tsx` using
the existing `RouteErrorView` pattern (same shape as `offers/error.tsx`), so a
route segment throw lands on an authored recovery screen with retry.

## Files changed

**New:** `components/flagship/UnknownOutcomeState.tsx`, `lib/hooks/useTimeoutRef.ts`, `app/wallet/error.tsx`

**Edited:** `app/checkout/page.tsx`, `app/auctions/create/page.tsx`,
`components/checkout/{useCheckoutPaymentExecution,useCheckoutWorkflow,CheckoutAside}.{ts,tsx}`,
`components/wallet/send/{useSendQuote,SendMoneyView,SendComposer}.{ts,tsx}`,
`components/wallet/withdraw/{withdrawViewModel,useWithdrawWorkflow,WithdrawView}.{ts,tsx}`,
`components/wallet/{convertViewModel,useConvertWorkflow,ConvertView,ConvertFormSection,ConvertReviewSheet,ExchangeView,AddMoneySheet,WalletSheets}.{ts,tsx}`,
`components/wallet/exchange/{exchangeModel,useExchangeWorkflow,useExchangeQuote,useExchangePockets,ExchangeFormSection}.{ts,tsx}`,
`components/auctions/{BidPanel,AuctionConfirmSheet}.tsx`,
`components/auctions/create/useCreateAuctionWorkflow.ts`,
`components/coown/asset/TradePanel.tsx`,
`components/coown/asset/trading/useTradeWorkflow.ts`,
`components/trading/useCoOwnTrading.ts`,
`components/pdp/{useBuyPanelWorkflow,BuyPanel,OfferSheet}.{ts,tsx}`,
`components/offers/{OffersListContent,OfferConfirmSheet,OffersScopeBanner}.tsx`

## Verification

- `npx tsc --noEmit` → exit 0 (three union/ARIA errors found and fixed during
  verification: `aria-relevant` value, two optional `onCheckStatus` mismatches).
- `npx eslint <all 39 touched files>` → exit 0, no warnings.

## Integration requests

- None blocking. `useCoOwnTrading.ts` was touched only where the trade-flow
  outcome propagates; orchestrator may want a co-own owner review on that file.
- Fixture/live dual-mode preserved throughout — all unknown-outcome logic sits
  on the live path; fixture paths use tracked timeouts and can't reach
  `unknown` (deterministic outcomes).
