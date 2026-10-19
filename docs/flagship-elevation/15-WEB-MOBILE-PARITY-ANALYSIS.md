# 15 — Web ↔ Mobile parity analysis (Co-Own deep dive)

Date: 2026-10-19. Scope: `frontend/` (Expo/RN), `web/` (Next.js), `backend/api` (Fastify).
Question: why do web and mobile co-own "look like two different products" while sharing one backend?

## Executive summary

Co-own is **not** two different feature sets — it is **two independently authored product
implementations** of the same capability family against one backend. Feature coverage is close
(both ship trading, order book, portfolio, governance, distributions, DRIP, alerts, issuance,
buyouts, recourse). What actually diverges:

1. **Product metaphor** — mobile is a brokerage app; web is a prediction-market/exchange surface.
2. **Data provenance** — web defaults to a bundled fixture dataset (`DATA_MODE='fixture'`) and only
   touches the real backend with `NEXT_PUBLIC_DATA_MODE=live`; mobile is always live (mocks are a
   failure fallback only).
3. **Realtime transport** — mobile uses WebSocket `/realtime/ws`; web uses SSE `/realtime/stream`
   (browser WS cannot send `Authorization: Bearer`). Same topic/event contract underneath.
4. **A small set of real feature deltas** in both directions (below).

The "two different things" impression is therefore a design-language + fixture-data artifact more
than a capability gap — but several genuine divergences still need reconciliation.

---

## 1. Backend capability surface (the shared contract)

55 co-own endpoints (`routes/coOwn.ts` 53 + `routes/coOwnDepth.ts` 2) plus adjacent
(`users.ts` tax documents, `index.ts` ops sweep, `payment_intents` channel `co-own`).

| Domain | Endpoints (summary) |
|---|---|
| Assets/issuance | `GET/POST /co-own/assets`, `GET .../:id` (full dossier), `.../by-listing/:id`, `.../issues`, `GET /co-own/issuer-verification/:userId` |
| Order flow | `.../orders/preview` → `.../orders/reserve` (60 s TTL) / `DELETE reserve/:id` → `POST .../orders` (`limit`/`protected_market`, `GFD`/`GTC90`, requires reservationId, idempotencyKey) → `.../orders/:orderId/cancel`; `lookup-by-key/:key` → acknowledged / 202 processing / 404 safe_to_retry |
| Market data | `orderbook` (L2, own-level marks, `snapshotSequence`, `stalenessThresholdSeconds:15`), `depth`, `trades`, `executions` (per-asset + global `/co-own/executions`), `price-history` (OHLCV, guest-readable) |
| Portfolio | `GET /co-own/portfolio` (bounded projection, `partial` flag), `.../:id/holdings` (aggregate count) |
| Orders/settlements | `.../orders`, `.../my-orders`, `/co-own/my-orders`, `/co-own/settlements` |
| Distributions/DRIP | `GET /co-own/distributions` (auth=per-recipient, anon=aggregates), `GET/POST /co-own/drip/enrollments|enroll` |
| Recurring orders | `GET/POST/DELETE /co-own/recurring-orders` — **CRUD only; no execution worker exists** |
| Governance | `GET /co-own/corporate-actions` (+ per-asset), `GET .../votes`, `POST .../vote` (record-date enforced) |
| Watchlist / alerts | `GET/POST/DELETE /co-own/watchlist`, `GET/POST/PATCH/DELETE /co-own/price-alerts` (+60 s evaluator worker, re-arm via `activation_seq`) |
| Buyouts | `GET/POST .../buyout-offers`, `POST /co-own/buyout-offers/:id/accept` (partial fills, AML-monitored) |
| Recourse/trust | `GET .../recourse`, `POST .../recourse-agreement` (preview→listed promotion), `.../promote`, `.../trust/refresh-appraisal`, `.../trust/review-claim` (admin), `.../verification-demand`, `.../verification-demand/:id/respond`, `GET /co-own/seller/:id/liability`, `GET /co-own/seller/:id/verification-demands` |
| Policy/eligibility | `GET /co-own/policy`, `GET /co-own/eligibility/:assetId` (typed denial reason codes, 5-min TTL) |
| Misc | `GET /users/me/co-own/tax-documents` (UK tax-year statement) — **no client consumes this** |

Realtime: topic `co-own.asset:{assetId}` (public to authed users) emits `order.*`,
`trade.executed`, `co-own.book-delta` (sequence'd), `co-own.book-updated`,
`buyout.offer.opened|accepted`. Recovery via `/realtime/seq` + `/realtime/replay`.

Workers: order-expiry sweep (~30 s), price-alert evaluator (60 s), DRIP reinvestment (~5 min).
Known backend limits (docs/KNOWN_GAPS_COOWN.md): alerts poll-based & one-shot per arming;
distribution settlement originates outside the API; `reinvest_failed` terminal.

**Dead server capability on both clients:** recurring orders, tax documents, syndicate endpoints
(do not exist — "syndicate" is the legacy name for co-own; mobile's syndicate API calls 404 into
`SyndicatesUnavailableError`).

## 2. Mobile co-own inventory (`frontend/`)

~19 routes in `AppNavigator.tsx` (cluster L281–303 + 357/420/438/458), ~75 components in
`components/coown/`, all data via `services/marketApi.ts` + `services/coOwnPortfolio.ts` +
`platform/server/useCoOwnQueries.ts`.

Screens: `CoOwnHub`(SyndicateHubScreen) → `AssetDetail` → `AssetDueDiligence`,
`Trade`→`TradeConfirm` (modal, hold-to-submit, biometric), `Portfolio`, `CoOwnOrderHistory`,
`MarketLedger`, `AssetLeaderboard`, `Buyout`, `CorporateActionDetail`/`Vote`,
`DistributionHistory`, `CoOwnOnboarding`, `CoOwnIssue`, `CoOwnPriceAlerts`,
`VerificationResponse`, `SellerVerification`, `CreateCoOwn` (CreateSyndicateScreen).

Signature mechanics: WS order-book stream w/ seq-gap → resnapshot + reconciliation banner;
server preview → 60 s reservation → commit → `lookup-by-key` unknown-result resolution;
eligibility probe; mark provenance/staleness; offline banner on every surface; 11 skeleton
variants; feature flags (`paper` mode etc.) — several flags defined but unconsumed, local-only.

Unshipped-on-mobile: pooled syndicates (API + components exist, zero screen wiring; endpoints
don't exist server-side), `fetchCoOwnAssetByListingId` defined-but-uncalled.

## 3. Web co-own inventory (`web/`)

19 routes under `/co-own` (hub, `[id]`, actions/[actionId](/vote), buyout, issue, alerts,
create, distributions, guide, leaderboard, ledger, orders, portfolio, pools×4), ~105 files in
`components/coown/` + `components/pools/` (16) + `components/trading/` (5).

Views: `CoOwnHubView` (Offerings/Trading/Watchlist tabs, Polymarket-style flat rows, featured
hero), `AssetDetailView` (PricePanel line↔OHLC↔table, OrderBookPanel book/depth/trades, sticky
right-rail `TradePanel` w/ reservation countdown, tabs), `PortfolioView`, `CoOwnOrdersView`,
`DistributionsView`, `LeaderboardView`, `MarketTapeView`, `PriceAlertsView`,
`CreateCoOwnView` (7-step wizard incl. recourse signing), `BuyoutView`,
`CorporateActionDetail/Vote`, `ReportIssueView`.

Trading: identical state machine to mobile — `prepareOrder` (preview→reserve) → `placeOrder`
(reservationId + idempotencyKey) → ambiguous-failure reconcile via `lookup-by-key`;
2-tap cancel; halted/preview/delisted gates; first-trade gate; AML flag passthrough.

Realtime: SSE `/realtime/stream?topics=co-own.asset:{id}` — delta patch + resnapshot + seq-gap
reconciliation; guests fall back to 5 s REST polling.

## 4. The divergences that matter

### 4.1 Fixture vs live (biggest)
- Web: `DATA_MODE` (`web/src/lib/api/client.ts:47-56`) defaults to **fixture** — bundled dataset
  (`lib/data/fixtures-coown.ts` ~1040 lines) with client-side simulated settlement in
  react-query/zustand. Only `NEXT_PUBLIC_DATA_MODE=live` hits the shared backend.
- Mobile: always live; `ENABLE_RUNTIME_MOCKS` is a failure fallback only.
- Consequence: a reviewer comparing the two apps may literally be comparing real data vs authored
  demo data — different prices, different states, different latency.

### 4.2 Product metaphor
- Mobile = brokerage: dossier-first asset detail, modal trade ticket, hold-to-submit + biometric,
  provenance-marked marks, per-position action sheets.
- Web = exchange/prediction market: screener rows, sparkline table, sticky trade rail,
  dedicated `/leaderboard` + `/ledger` (tape) routes.
- Same endpoints, different information architecture — expected per-platform grammar, but
  terminology and visual hierarchy should still share one vocabulary (they currently don't fully).

### 4.3 Naming legacy
- Mobile screens are still internally named `Syndicate*` (SyndicateHubScreen,
  CreateSyndicateScreen) while product copy says Co-Own; web uses "pools" for the syndicate
  concept. Deep-link schemes differ (`asset/:id` vs `/co-own/[id]`).

### 4.4 Confirmed feature deltas

| Capability | Mobile | Web |
|---|---|---|
| Order preview→reserve→place + idempotent recovery | ✅ | ✅ |
| Order book: ladder + depth chart + tape | ✅ | ✅ (ladder capped at 6 levels/side) |
| Candles/OHLC + price history | ✅ | ✅ |
| Portfolio w/ partial-projection banner | ✅ | ✅ (+ settlements, issuances, activity sections) |
| Governance ballots | ✅ | ✅ |
| Distributions + DRIP | ✅ | ✅ (live-only) |
| Price alerts CRUD | ✅ (+ dedicated screen, evaluator push→notification) | ✅ (server-persisted live; **no fired-alert delivery surface** — only "Triggered" list) |
| Issuance wizard + recourse signing | ✅ | ✅ |
| Buyout offers | ✅ | ✅ (no withdraw/counter either side) |
| Due diligence / verification demands / appraisal refresh | ✅ (standalone screens + seller inbox) | ✅ (embedded `DueDiligenceSection` + `/verification/demands`) |
| Offline/reconciliation/staleness banners | ✅ pervasive | ✅ (detail-level) |
| Biometric trade confirm, hold-to-submit | ✅ | n/a platform |
| Onboarding/education | ✅ modal slides | ✅ `/co-own/guide` route |
| Pools/syndicates | implemented-but-unwired (endpoints don't exist) | 4 routes, **fixture-only** (live → honest notice) |
| Movers sort | n/a | fixture-only client sort (no server ordering) |
| Global cross-asset activity | MarketLedger screen | bounded fan-out (first 12 assets only) |
| Recurring orders UI | ❌ | ❌ (backend CRUD exists, no worker) |
| Tax documents UI | ❌ | ❌ (endpoint exists) |
| Holder list/cap table | count only | count only (no endpoint) |
| Order modify | ❌ cancel-only | ❌ cancel-only |

### 4.5 Contract enforcement asymmetry
- Mobile ships `services/coownV2Contract.ts` (`assertV2` throws unless `contractVersion===2`,
  exact-decimal `*Str` fields) — but it has **no production callers** (dead assertion).
- Web's `lib/contracts/coown.ts` parses exact-decimal strings → JS numbers at the boundary without
  version assertion. Backend does not emit `contractVersion`.
- Risk: v2 contract is aspirational on both sides; web's number conversion can lose precision on
  large exact decimals. Align on one boundary library (or make backend actually version the
  payload and both clients assert).

### 4.6 Realtime transport (legitimate divergence)
WS on mobile vs SSE on web is forced by browser Bearer limitations; the topic/event/sequence
contract is shared. Keep — but document it as intentional.

## 5. Beyond co-own — app-level parity notes

- Web-only: `/wallet/send`, `/wallet/payouts` (+`payouts.ts`), `/galleria/desk`, public legal
  routes, `/co-own/guide`, department-flyout desktop nav.
- Mobile-only: KYC/age/passkey/biometric flows, Stripe PaymentSheet + `onezeQuoteApi`,
  6-step catalog-import concierge (web = 1 page), messaging management screens (requests,
  mute/archive, chat outbox), AI transparency suite (ModelRegistry/YourAlgorithm/AIPreferences),
  native creator-studio module.
- Bag model differs structurally: web = global `/bag` cart; mobile = seller-scoped `BundleBag`.
- Navigation: tab bars are 1:1 ports, but desktop web elevates Pulse/Co-Own/Auctions/Live/
  Galleria to top-level departments while mobile keeps them behind Home/Explore discovery.

## 6. Recommendations (priority order)

1. **Decide web's data contract**: either make `live` the production default (fixture is a dev
   mode) or clearly label the fixture build. Today "same backend" is conditional.
2. **Kill or ship pools**: pick one — implement syndicate endpoints backend-side, or remove the
   fixture pool routes (web) and dead syndicate API+components (mobile). Currently web demos a
   feature the backend cannot do.
3. **Unify the money contract**: single source for exact-decimal parsing + `contractVersion`
   enforcement (either both assert or neither); web should not silently downcast to `number`.
4. **Close the small real gaps**: web alert-delivery surface; a server-side global activity/
   movers endpoint (removes the 12-asset fan-out + fixture-only sort); expose recurring orders +
   tax documents on both clients or mark endpoints internal.
5. **Keep the metaphor split, unify the vocabulary**: per-platform IA is fine (brokerage modal on
   mobile, exchange rail on web) but status vocabulary, lifecycle tags, capability naming and
   empty/error copy should come from shared definitions — currently each app authors its own.
6. **Rename mobile's `Syndicate*` internals** to Co-Own to stop the concept drift.

## 7. Copy & terminology deviation catalog (second pass)

Method: extracted every user-facing string from mobile (`frontend/src/screens/*` co-own
screens + `components/coown/**` + `en.json` `coOwn`/`stateCopy` subtrees) and web
(`components/coown/**` + `components/pools/**` + nav/metadata). Findings below.

### 7.1 "Start a pool" and the whole pool vocabulary — web-only *rendered*, mobile dead code
- Web renders a complete pool vocabulary: `Start a pool`, `Join the pool`, `Contribute`,
  `Add funds`, `Withdraw commitment`, `member cap`, `pooled buy`, `co-fund the buy`,
  `Organizer`, `Your share`, `committed`, `Dissolved` — but only in fixture mode
  (`pools/page.tsx` → `PoolLiveNotice` in live).
- Mobile contains the **same vocabulary in dead code**: `components/coown/syndicate/`
  (`View {name} pool`, `Pool buy executed`, `% of pool`, `members`, `Organizer`,
  `committed`, `Fully funded`, `Member cap reached`, `Dissolved`) — unmounted, not
  exported from `coown/index.ts`. Web pools were clearly ported from this dead mobile
  package. **Neither platform has a real pools feature; web merely surfaces the ghost.**
- Naming collision *within web*: the issuance wizard calls an issuance a pool —
  `Split it into a Co-Own pool`, `Fraction Pool`, `How your pool is sliced`
  (`create/ListingStep.tsx`, `EconomicsStep.tsx`, `ReviewStep.tsx`) — so "pool" means
  both issuance and group-buy on web.

### 7.2 Same backend enum → different display labels
| Server concept | Mobile renders | Web renders |
|---|---|---|
| `marketStatus` lifecycle | `Offering` / `Trading` / `Trading paused` / `Allocated` / `Closed` / `Available to trade` / `Funding ended` | `Initial offering` / `Secondary market` / `Trading paused` / `Exit underway` |
| order `rejected` | `Rejected` | `Refused` (orders table) **and** `Rejected` (portfolio cards) — inconsistent even inside web |
| `partially_filled` | `Partially filled` / `Partial` | `Part filled` (table) vs `Partially filled` (receipt) |
| `market` order type | `Protected instant` | `protected` / `protected_market` label |
| corporate-action types | `Distribution`, `Operating cost`, `New issuance`, `Split`, `Consolidation`, `Buyback`, `Compulsory buyout`, `Revaluation`, `Insurance proceeds`, `Liquidation`, `Vote` | `Sale offer`, `Insurance renewal`, `Authentication`, `Exit vote`, `Governance vote`, `Buyback`, `Dividend`, `Unit split` — **a different type vocabulary for the same enum** |
| ledger/tape surface | `Market activity` (MarketLedger), `Orders and executions` | `Market tape` (/ledger), `Trade ledger` |
| income surface | `Distributions` title everywhere | route `Distributions`, h1 + nav `Income` |
| leaderboard | `Market overview` / `Issued supply and recency` | `Leaderboard` / `Every Co-Own market ranked` |
| portfolio tabs | `Positions` / `Insights` | `Positions` / `Activity` / `Orders` / `Income` |

### 7.3 Vocabulary only on web (rendered)
`Take your market live`, `Sign and take live`, `Your market is unsigned` (publish wording —
absent on mobile, which says `Sign & finish`/`Issuing…`); `Pools`, `Tape`, `Guide`,
`Issue` as CoOwnNav destinations; `There's no push delivery — fired alerts land under
Triggered` (admits a gap mobile fills via push); `Pools run in preview…commitments are
disabled` (feature-flag text rendered to users); `single-price settlement`/`one price,
one clearing`; `prints`/`Nothing has printed yet` (trading slang); fixture names
(`Birkin Circle`, `Archive Grail Pool`, `Nike Mag Consortium`); `Co-Own fractional
equity`, `Archival asset value`, `Rental dividends & secondary royalties` (fixture
wallet copy); `Initial offering`/`Secondary market` lifecycle labels; `Exit underway`.

### 7.4 Vocabulary only on mobile (rendered)
`Book Profit` (legacy card CTA vs `Sell`); `Protected instant`; `Contact concierge`/
`Request quote`, `call auction`, `RFQ` market modes; `Asset dossier`, `prospectus`,
`Due diligence` as a standalone screen; `Stale mark`, `Mark`/`Reference`/`NAV` mark
provenance; `Order executed on CO-OWN engine` (engine name leaks); `Enter Co-Own`,
`Co-Own investing` badge; rights-sheet rows (`Title holder`, `Insolvency priority`,
`If costs exceed reserves`); `Favourite`/`Favourited` alongside `Watch` (two
save-metaphors on one screen); `Shares` leaking next to `units` (`shares available`,
`Share price` in `CoOwnAssetCard` + en.json); casing leaks `Co-own`/`co-own`; legacy
`tradeHub.*` i18n surface (`Markets`/`Open orders`/`History`) still shipped.

### 7.5 Same copy on both (the good news)
`Press and hold to confirm` hold-to-submit pattern; `1ZE` settlement vocabulary;
`Buy units`, `Distributions`, `Watchlist` tab, `Report an issue`, `Vote For/Against/
Abstain` options, risk disclosure intent. The trade-confirm UX was genuinely ported.

### 7.6 Copy deviations that are defects (not style)
- Web `Refused` vs `Rejected` for one enum — inside the same app.
- Web `/co-own/distributions` = "Co-Own Distributions" in metadata but h1 `Income`.
- Web issuance wizard "pool" = issuance, pools "pool" = group-buy — one word, two objects.
- Mobile `shares` vs `units` coexist on the same card surface.
- Mobile `Syndicate*` file/type names vs Co-Own product copy (dev-facing drift).
- Web `syndicates` leaks: `WalletDisclosureSection.tsx:99` "used for Co-Own syndicates
  and checkout" renders in ALL builds (not just fixture).
- Both render different labels for the same server enums → a status chip can say
  `Initial offering` on web and `Offering` on mobile for identical data.

### 7.7 Root cause
Both apps were built from the same backend contract but each authored its own
presentation layer — including enum→label maps (`web/.../format.ts` `LIFECYCLE_LABEL`/
`INCOME_KIND_LABEL` vs mobile inline labels), empty-state copy, and education text.
There is **no shared vocabulary/copy package** (only `packages/tokens` for design
tokens). Fixture pools on web amplified it by reviving vocabulary that mobile had
already abandoned mid-rename (syndicate→co-own).

### 7.8 Fix direction
1. Shared **enum→label registry** in `packages/` (lifecycle, order status, action
   types, distribution states) consumed by both apps — kills §7.2 wholesale.
2. Shared **copy deck** for feature vocabulary (unit, market, offering, distributions,
   position, watch, alert) — one term per concept, enforced in review.
3. Decide pools once: backend implementation or delete web routes + mobile dead package.
4. Mobile cleanup: `shares`→`units`, `Co-own`→`Co-Own` casing, remove `Book Profit`,
   `tradeHub.*` dead i18n surface, rename `Syndicate*` internals.
5. Web cleanup: `Refused`→`Rejected`, h1 `Distributions`, rename issuance "pool"→
   `issuance`/`offering`, strip `syndicates` from `WalletDisclosureSection`.

## 8. Verdict

The two co-own surfaces are **capability-level near-parity** against one backend; the visible
"two different products" effect comes from (a) web running authored fixtures by default,
(b) deliberately different product metaphors, and (c) legacy naming + a few one-sided features.
The fixes are mostly contract/provenance alignment, not re-implementation.
