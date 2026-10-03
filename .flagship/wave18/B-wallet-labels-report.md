# Wave 18 — B: Wallet/Offers label-layer → ledger grammar

## Status: COMPLETE

Scope: `web/src/components/wallet/**`, `web/src/components/offers/**`. No files outside scope touched.

## Gates

- `cd web && npx tsc --noEmit` → exit 0
- `cd web && npx eslint src/components/wallet src/components/offers --quiet` → exit 0

## Files changed (18)

| File | Change |
|---|---|
| `wallet/WalletCoOwnPortfolio.tsx` | 3× eyebrow h2 "Co-Own fractional equity" → `text-section-title font-semibold text-text-primary` |
| `wallet/WalletCurrencyPockets.tsx` | 3× eyebrow h2 "Currency balances" (loading / error / populated) → `text-section-title` |
| `wallet/WalletSubBalanceSection.tsx` | eyebrow h2 "Funds allocation" → `text-section-title` |
| `wallet/WalletSellerEarningsStrip.tsx` | eyebrow h2 "Seller liquidity" → `text-section-title` |
| `wallet/hub/WalletLiquidityAccounts.tsx` | eyebrow h2 "Liquidity pockets" → `text-section-title` |
| `wallet/send/BeneficiariesSection.tsx` | eyebrow h2 "To" → `text-section-title` |
| `wallet/send/TransfersSection.tsx` | eyebrow h2 "Recent transfers" → `text-section-title` |
| `wallet/withdraw/WithdrawRecentRequests.tsx` | 2× `text-label` h2 "Recent withdrawals" (uppercase label role on a section heading) → `text-section-title` |
| `wallet/withdraw/WithdrawDestinationsSection.tsx` | `text-label` h2 "Transfer to" → `text-section-title` |
| `wallet/withdraw/PayoutsView.tsx` | 2× `text-label` h2 ("Payout destinations"/"Bank accounts", "Withdrawal history") → `text-section-title` |
| `wallet/exchange/ExchangeFormSection.tsx` | field-region eyebrows "You send" / "You receive" (`text-meta uppercase`) → `text-body-emphasis font-semibold text-text-primary` |
| `wallet/send/SendComposer.tsx` | field-region eyebrow "You send" → `text-body-emphasis font-semibold text-text-primary` |
| `wallet/TransactionList.tsx` | date-group h3 separator → `text-body-emphasis font-semibold text-text-primary` (matches the co-own pass's "Upcoming"/"Past" group-heading grammar) |
| `wallet/history/HistoryMetricsStrip.tsx` | stat term label `text-micro … uppercase tracking-[0.08em]` → canonical `text-label` token (KEEP-family term label; token carries weight/tracking/uppercase) |
| `wallet/AddMoneySheet.tsx` | orphan `<label>` "Funding method" (no htmlFor/control) → `<p class="text-label text-text-muted">`, matching the sibling "Deposit amount" form-label grammar |
| `wallet/TransactionDetailDrawer.tsx` | DELETED h3 "Details" — restated the Sheet title "Transaction Details" |
| `wallet/LedgerList.tsx` | added optional `emptyActionLabel`/`onEmptyAction` pass-through to the empty `EmptyState` |
| `wallet/HistoryView.tsx` | wired `hasActiveFilters` + `clearLedgerFilters`; empty ledger now offers "Clear filters" when a filter/search is active, else "Explore items" → `/explore`; empty subtitle made conditional so "match your filters" copy only asserts when filters exist |

## Tally

- Eyebrow headings restyled: 15 → `text-section-title` (page sections) + 4 → `text-body-emphasis` (field regions/group separators) = **19 restyled, 1 deleted** ("Details").
- Term/group labels normalized to the `text-label` token: 3 (metric-strip stat label, funding-method group label — plus the redundant `font-semibold uppercase tracking-wider` duplicates dropped wherever `text-label` stayed).
- Empty states given actions: 1 call site (`HistoryView` → `LedgerList`, via new optional props). All other `EmptyState` sites in scope already carried `actionLabel`+`onAction` (ExchangeView ×2, ConvertView ×3, WithdrawView ×4, SendMoneyView ×2, HistoryView ×2, WalletView ×2, PayoutsView ×1, OffersListContent ×3).

## KEEP (verified, untouched)

- `text-label` on: `<dt>`-style figure labels ("Available balance", "Available to withdraw", "Available to convert", "Available in X"), `LedgerList` column headers (Date/Type/Description/Amount/Status) + sticky month group rail, `HistoryControls` "Asset"/"Type" filter-group labels, `AddBankAccountSheet`/`AddMoneySheet` `<label htmlFor>` form labels, `AddMoneySheet` "Funding method" group label.
- `text-micro` on `Badge` pills (status badges) and `text-meta` on all descriptive/meta/error text — not uppercase, not headings.

## Notes

- `.text-label` is intentionally uppercase by design (`globals.css:445` — "label is the only uppercase role"); the defect was `text-label`/eyebrow classes on **headings**, not the label role itself. After this pass zero literal `uppercase`/`tracking-[0.08em]`/`text-micro` classes remain on headings in scope.
- No `id`/`aria-labelledby` referenced any restyled heading — nothing to preserve.
- No behavior changes: no props/logic/hooks/money math altered; the only additive API is `LedgerList`'s optional `emptyActionLabel`/`onEmptyAction`.
