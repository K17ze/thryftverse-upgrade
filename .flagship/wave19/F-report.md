# Wave 19 — Task F: Label-density + surface-budget pass (coown / pools / wallet)

Source: audit §2.5/§2.6 + deferred addendum item #19 ("coown/wallet label reduction").
Scope enforced: `components/coown/**`, `components/pools/**`, `components/wallet/**` — display structure only.
No money-workflow logic, orderbook interaction logic, or SSE wiring touched. `ShopSection.tsx` untouched.

## Measured counts (grep `text-label|uppercase` per department)

| Department | Before (this pass) | After | Delta |
|---|---|---|---|
| coown | 80 | 78 | −2 |
| pools | 13 | 13 | 0 |
| wallet | 17 | 17 | 0 (16 real + 1 code-comment false positive in `BeneficiaryForm.tsx:139`) |
| **Total** | **110** | **108** | **−2** |

Context note: the audit's 115/59 figures pre-date wave 18's label-grammar pass and wave-19
tokenization (`tracking-[0.08em]` → `tracking-label`, `max-w-*` → container tokens — those
changes were already in the working tree from concurrent wave-19 agents; I did not make or
revert them). The residual inventory is structurally different from what the audit measured:
nearly every remaining site is a load-bearing table header, `<dt>`, `<label>`, or `<legend>`.

## Classification of every remaining site

### (a) Eyebrow-on-self-evident-object → REMOVED (2 sites)

1. `coown/CoOwnGuideView.tsx:58` — `rounded-full bg-brand-subtle` pill reading "Co-Own
   investing" directly above `<h1>How Co-Own works</h1>`. The h1 restates the product
   name; the pill was decorative chrome (a pill *and* an eyebrow — two tells at once).
   Removed the span; dropped the now-orphaned `mt-4` on the h1 so the header's own
   `mt-6 lg:mt-10` carries the rhythm.
2. `coown/CoOwnOnboardingGate.tsx:164` — identical "Co-Own investing" pill on slide 0.
   The slide body already opens "Co-Own lets you buy units…" and the dialog carries
   `aria-label="Co-Own introduction"` — the pill was redundant for sighted and SR users
   alike. Removed.

### (b) Section/column-header — KEEP (load-bearing; ~48 sites)

Dense data grids that only read as tables with a header row — removing these would break
the Stripe-ledger grammar the audit asks for. All are hairline-separated, several
`aria-hidden` where the group is a `ul` not a `table`:

- `MarketList.tsx:82–89` (Market/Price/7d/Holders/24h vol/Allocated), `OpenOrders.tsx:79–85`
  (Asset/Side/Type/Price/Units/Placed/Status), `MarketTapeView.tsx:202–216` (Time/Market/Side|Tick/Price/Units),
  `DistributionsTable.tsx:38`, `DistributionsView.tsx:221`, `LedgerList.tsx:213–218` (Date/Type/Description/Amount/Status),
  `PoolHubView.tsx:31–43` (Pool/Members/Pooled/Your share), `PortfolioSettlementsSection.tsx:76–81`,
  `OrderBookPanel.tsx:204` (Price/Units/Total), `AlertRow.tsx:16 HEAD_CELL` + `AlertsTableHead`,
  `orders/CoOwnOrdersPrimitives.tsx:37 HEAD_CELL`, `positions/PositionSortControls.tsx:31,62,99–122`
  (sortable heads + mobile "Sort" strip label — prevents sort chips misreading as filters),
  `LeaderboardView.tsx:218,272,278` (interactive sort heads, "#", "Trend"),
  `asset/orderbook/BookSide.tsx:120` ("Bids"/"Asks" half-book delimiters),
  `asset/orderbook/SpreadBand.tsx:44,89` ("Bid"/"Ask" — colour alone doesn't disambiguate),
  `asset/PricePanel.tsx:276` (`<thead>` for the candle table).
- True section headings that are `aria-labelledby` targets, not eyebrows:
  `PoolDetailView.tsx:138,190,203,213` ("Target"/"Members"/"Order history"/composer head),
  `PoolHubView.tsx:187,204` ("Your pools"/"Open pools" — two lists that are indistinguishable
  without headings), `OpenOrders`/`OrderHistory`/`DistributionsTable` `text-section-title` h2s.
- `LedgerList.tsx:229` sticky month rail — the group header IS the row's date context.
- `StepRail.tsx:41` — wizard step names (Target/Rules), `aria-current` carriers.

### (c) Metadata-role — KEEP (~35 sites)

`<dt>`/stat labels where the value is an ambiguous bare figure without them:

- `PortfolioSummary.tsx:62–81` (Cost basis / 24h move / Realized profit / Income YTD),
  `FeaturedHero.tsx:87` (Holders/24h vol/Available/Units + "24h"/"1W" micro markers),
  `PricePanel.tsx:59` Stat dt, `OverviewTab.tsx:64` provenance dl,
  `asset/diligence/*` — `diligenceTypes.tsx:62,71,109`, `CustodyConditionAccordion.tsx:43`,
  `FeesRightsRisksAccordions.tsx:50,58,67,92`, `RecourseLiabilityAccordion.tsx:89–168`
  (Agreement/Max liability/Settled/Custodian/Insurance/Appraisal/Escrow/Safeguarding —
  legal dossier fields, uninterpretable unlabelled).
- Wallet hero captions that state *which* balance: `WalletBalanceHero.tsx:64` "Available
  balance" (disambiguates vs the pending-clearance notice), `ConvertBalanceSection.tsx:70`
  "Available to convert", `ExchangeView.tsx:112` "Available in {currency}" (names the pocket),
  `WithdrawAmountSection.tsx:31` "Available to withdraw" (inline label+figure constraint row).
- `HistoryMetricsStrip.tsx:33` stat cells (Money in/out/Net movement/Transactions),
  `HistoryControls.tsx:96,117` ("Asset"/"Type" rail labels — two unlabeled chip stacks at lg
  would be indistinguishable), `EducationBand.tsx:34` (01/02/03 sequence markers on an `ol`
  of ordered steps), `AddMoneySheet.tsx:193` "Funding method" (names a radio-like group).

### (d) Form-field labels — KEEP (a11y-required; ~25 sites)

All `<label htmlFor>` and `<legend>` sites: `TradeFormComposer.tsx:86,124,142,205,243`,
`CreateAlertSheet.tsx:97,129`, `BuyoutFormSection.tsx:67,83`, `ReportIssueView.tsx:215,265`,
`create/ListingStep.tsx:96`, `create/AuthenticityStep.tsx:116` (group label),
`ContributionComposer.tsx:175`, `create/PoolRulesStep.tsx:26`, `AddMoneySheet.tsx:152`,
`withdraw/AddBankAccountSheet.tsx:44` (`labelClass` shared by 4 labelled inputs),
`diligenceTypes.tsx:109 LABEL_CLASS` (diligence forms).

## Surface budget

Audit of every `rounded-*` + `border`/`bg-surface` site in scope:

- **Flattened (1):** `CreateAlertSheet.tsx:81` — price-context `<dl>` was a `rounded-lg
  border p-3` card *inside* the Sheet panel (card-in-card). Now `border-y
  border-border-subtle py-3` hairline band; dl/dt/dd semantics unchanged.
- **Kept (documented):**
  - `PoolDetailView.tsx:212` composer rail — the *one* dominant non-media panel on the
    surface (charter allows one above the fold); contents are field + button, no nesting.
  - `send/SendComposer.tsx:209`, `ConvertFormSection.tsx:141`, `exchange/ExchangeFormSection.tsx:216`
    — quote/fee breakdown panels: a distinct receipt-preview unit (grouping unclear without
    it); rows inside are flat.
  - `BuyoutOfferCard.tsx:43` — each `li` is a composite interactive unit (price header +
    fact rows + inline accept form), not decorative nesting.
  - `asset/PricePanel.tsx:270` — border bounds a `max-h-65` scroll viewport (functional).
  - `TradePanel.tsx:75` — wave-17-owned unknown-outcome container; out of scope.
  - `ReportIssueView.tsx:205,289`, `create/PreflightStep.tsx:27` — contextual notice
    groupings (status semantics).
  - `WithdrawDestinationsSection.tsx:52,66`, `PayoutsView.tsx:142` — error/empty states
    only; populated destination rows are already hairline `border-b` list rows.
  - `HistoryMetricsStrip.tsx:32` — boxed stat cells exist only below lg by design; lg is
    already a flat `divide-x` hairline strip.

## Wallet pending/transactions verification (item 4)

Already conformant — no changes needed:
- `LedgerList.tsx` — `tnum` on amount, running balance, day column and month nets;
  one consistent status column at lg (`Pending` warning `Badge` or `—`); pending rows
  carry a warning (not danger) badge + `animate-pulse` dot and an em-dash running
  balance — reads pending, never failed.
- `TransactionList.tsx` — `tnum` signed amounts, warning `Badge icon="clock"` "Pending".
- `hub/WalletActivityHub` reuses `LedgerRow` — same grammar in the home preview.

## aria / reduced-motion check

No `aria-label`, `aria-labelledby`, `role`, `aria-hidden`, or `aria-current` removed or
altered. Removed spans carried no aria. No animation/transition classes touched
(`useReducedMotion` sites untouched).

## Files changed (mine — 3)

1. `web/src/components/coown/CoOwnGuideView.tsx` — removed eyebrow pill.
2. `web/src/components/coown/CoOwnOnboardingGate.tsx` — removed eyebrow pill (slide 0).
3. `web/src/components/coown/CreateAlertSheet.tsx` — flattened nested `<dl>` card → hairlines.

## Verification

- `npx tsc --noEmit` — exit 0.
- `npx eslint` on the 3 edited files — clean, no output.
- Label count: coown 80→78; pools 13; wallet 17 (unchanged — all load-bearing).

## Honest assessment for the orchestrator

The audit's "115 labels" no longer exists in the tree — waves 18/19 already removed the
pure-eyebrow layer. The residual 110 sites are ~95% column headers, `<dt>` dossier fields,
form labels, and disambiguating captions, i.e. classes (b)/(c)/(d) that the task instructs
to keep. Only 2 true class-(a) sites remained. Removing the ledger/table headers to hit a
percentage target would destroy the Stripe-ledger grammar the same audit cites as the
benchmark — conservative is correct here. If a deeper cut is desired later, the only
remaining borderline candidates are `EducationBand` ordinals and the `PositionSortControls`
mobile "Sort" strip label — both kept this pass on the disambiguation rationale above.
