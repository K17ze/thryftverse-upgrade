# Wave 18 — Co-Own label-layer restyle (ledger grammar)

Scope: `web/src/components/coown/**` only. 110 `text-label`/`uppercase` hits audited;
25 eyebrow section headings restyled, 4 restating eyebrows deleted, 1 stat-row label
normalised, ~40 arbitrary-value literals converted to Tailwind v4 spacing tokens.
Everything else was already correct ledger grammar and left untouched.

Validation: `npx tsc --noEmit` → exit 0. `npx eslint src/components/coown --quiet` → exit 0.

## Eyebrows restyled → `text-section-title font-semibold text-text-primary`

Genuine section headings; element, copy and `id`/`aria-labelledby` wiring preserved.

| File | Heading | Notes |
|---|---|---|
| `PriceAlertsView.tsx` | Active / Triggered / Paused (3× h2) | ids `alerts-active`, `alerts-fired`, `alerts-paused` kept; `mt-8` kept |
| `asset/ActivityTab.tsx` | Distributions / Corporate actions / Market notices (3× h3) | ids `distributions-heading`, `actions-heading`, `notices-heading` kept |
| `asset/OverviewTab.tsx` | About / Key stats (2× h3) | |
| `asset/OwnershipTab.tsx` | Allocation / Holder rights / Issuer (3× h3) | `mt-8` on Holder rights kept |
| `asset/TradeLedger.tsx` | Trade ledger (h3) | id `ledger-heading` kept; right-hand meta caption unchanged |
| `asset/AssetRestingOrders.tsx` | Your resting orders (h2) | id `resting-heading` kept; order-count meta kept |
| `asset/DueDiligenceSection.tsx` | Market rules (h3) | id `diligence-heading` kept |
| `actions/CorporateActionDetailView.tsx` | Tally (h2) | id `tally-heading` kept |
| `actions/CorporateActionVoteView.tsx` | Tally so far (h2) | id `vote-tally-heading` kept |
| `buyout/BuyoutFormSection.tsx` | Make a buyout offer (h2) | id `buyout-form` kept |
| `buyout/BuyoutView.tsx` | Active buyout offers (h2) | id `buyout-offers` kept; count `<span>`'s now-redundant `normal-case tracking-normal` overrides dropped |
| `hub/HubPositionsRail.tsx` | Your positions (h2) | was `text-label` (uppercase role); Portfolio link kept |
| `distributions/DripSection.tsx` | Reinvest income (DRIP) (h2) | id `drip-heading` kept |

## Eyebrows restyled → `text-body-emphasis font-semibold text-text-primary`

Headings inside a card/section body (per task's second grammar).

| File | Heading | Notes |
|---|---|---|
| `distributions/DistributionCalendar.tsx` | Upcoming / Past (2× h3) | sub-groups under the `Calendar` section title |
| `asset/trading/TradePositionHeader.tsx` | Your position (h3) | label inside the bordered position stat block |
| `asset/trading/TradeReviewCard.tsx` | Review order (h3) | heading of the in-card review `<dl>` |
| `CoOwnOnboardingGate.tsx` | What you'll learn (`<li>` group label) | inside the checklist box on slide 1 |

## Eyebrows deleted (the object is the label)

- `asset/OrderBookPanel.tsx` — h3 "Order book" above the Book/Depth/Trades
  switcher; the section already carries `aria-label="Order book"`. The levels/
  source meta line kept, row switched `justify-between` → `justify-end`.
- `CoOwnGuideView.tsx` — "Guide" crumb span beside the back button; the h1
  "How Co-Own works" follows immediately. Matches house grammar elsewhere
  (back button + screen title, no muted crumb).
- `actions/CorporateActionDetailView.tsx` — "Corporate action" crumb span;
  the header below carries status Badge + kind label + action title h1.
- `actions/CorporateActionVoteView.tsx` — "Vote" crumb span; the action title
  h1 and the ballot options make the context obvious.

## Other label normalisation

- `actions/CorporateActionVoteView.tsx` — "Your voting power" stat-row label:
  `text-meta … uppercase` → `text-body text-text-secondary`, matching the
  `dt`/`dd` ledger-line grammar used by the sibling detail view.

## Kept as-is (correct ledger/form grammar)

- All `<dt>` term labels: `FeaturedHero`, `PortfolioSummary`, `PricePanel`,
  `OverviewTab` provenance rows, all `asset/diligence/*` accordions,
  `diligenceTypes` `DossierRow`/`DossierText`/`LABEL_CLASS`.
- Table/column headers: `DistributionsTable`, `DistributionsView`,
  `MarketList`, `OpenOrders`, `MarketTapeView`, `PricePanel` (`<tr>`/`<th>`),
  `PortfolioSettlementsSection`, `AlertRow` `HEAD_CELL`,
  `orders/CoOwnOrdersPrimitives` `HEAD_CELL`, `OrderBookPanel` ladder header,
  `LeaderboardView` header + sort buttons, `PositionSortControls` header +
  `SortHead` + mobile "Sort" control label.
- `<label htmlFor>` / `<legend>`: `CreateAlertSheet`, `TradeFormComposer` (5),
  `BuyoutFormSection` (2), `ListingStep`, `ReportIssueView` (2), and the
  `AuthenticityStep` "Appraisal" group label (`text-label` is the canonical
  uppercase role).
- Categorical badges/tags: brand pills in `CoOwnGuideView` /
  `CoOwnOnboardingGate`, `EducationBand` step ordinals, `SpreadBand`
  Bid/Ask and `BookSide` Bids/Asks side labels (side-toned labels on tinted
  cells — trading figure grammar, not muted eyebrows).

## Arbitrary values → tokens (Tailwind v4 dynamic spacing)

- `h-[52px]` → `h-13`: `CorporateActionDetailView`, `CorporateActionVoteView`,
  `AssetDetailSkeleton`, `TradeReviewCard`
- `min-h-[52px]` → `min-h-13`: `diligenceTypes`
- `h-[72px] w-[72px]` → `h-18 w-18`: `AssetDetailSkeleton`, `MarketHeader`
- `h-[260px]` → `h-65`: `AssetDetailSkeleton`, `PricePanel`
- `max-h-[260px]` → `max-h-65`: `PricePanel`
- `h-[60px]` → `h-15`: `ReviewStep`
- `min-w-[240px]` → `min-w-60`: `RelatedAssets`
- `max-w-[720px]` → `max-w-180`: `CreateCoOwnView` (×2)
- `lg:max-w-[1440px]` → `lg:max-w-360`: 18 sites across
  `CorporateActionDetailView`, `AssetDetailSkeleton`, `AssetDetailView`,
  `BuyoutPrimitives`, `BuyoutView`, `CoOwnHubView`, `DistributionsView`,
  `LeaderboardView`, `MarketTapeView`, `PortfolioView`
- `lg:max-w-[1100px]` → `lg:max-w-275`: `CoOwnGuideView`, `PriceAlertsView` (×3)
- `lg:max-w-[1200px]` → `lg:max-w-300`: `CoOwnOrdersView`
- `z-[1]` → `z-1`: `LeaderboardView` (×2), `MarketRow` (×2), `PositionTableRow` (×2)

Left untouched (no token equivalent): `h-[45px]` (not a 4px multiple),
`max-w-[60%]`, `aspect-[4/3]`, all `grid-cols-[…]` track templates,
`tracking-[0.08em]` (part of the sanctioned column-header label class),
`has-[:focus-visible]`.

## Behaviour

No logic, hooks, props, contracts, DATA_MODE branches or product strings
changed. All `aria-labelledby` ids preserved on restyled headings.
