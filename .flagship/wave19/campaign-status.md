# Wave 19 — Campaign Status

Date: 2026-10-02. Workflow: research → validation → 6 parallel implementers → parallel review council (3 lenses) → council-fix integration → verification gate.

## Implementation (6 agents, disjoint ownership)

| Agent | Scope | Landed |
|---|---|---|
| A | Focus grammar sweep | 136 `focus:outline-none` scanned across 117 files; 100 bare suppressions fixed, 15 weak rings normalized to `focus-visible:ring-2`; 4 ambiguous focus-within cases deferred to council |
| B | Vinted tile wishlist | `TileQuickActions`/`ProductTile` — heart hidden until hover/focus-within unless already saved; invisible controls don't intercept tile clicks; reduced-motion respected |
| C | Optimistic rollback | Item-scoped conditional rollback across follows, notification cursor, queries, coown-queries, auction watchlist/bid-dock, live reminders, pulse, follow button, look client, buy panel. Money mutations audited and kept pessimistic |
| D | Images + cross-tab | `images.formats: [avif, webp]`; `Container.sheet` token shared; `INBOX_TOPIC_CAP` shared; `crossTabSync` helper wired into 10 persisted stores (notificationCursor deliberately excluded — per-device cursor) |
| E | Review evidence | `ReviewPhotoStrip` (real `photoUrls`, reserved-geometry thumbs, media lightbox, honest overflow), seller responses, `autoReason` only when supplied, 5→1 histogram only when data provably covers count, list windowing |
| F | Co-Own restraint | Redundant eyebrow pills removed, nested `<dl>` card → hairline band, semantics/money behavior preserved |

## Council review (multi-lens, in place of /council-multi-model external adapter — codex CLI path documented, external critique absent: no consent packet sent; findings were mechanical fixes, not an ambiguous decision)

3 reviewer lenses: data-truth, accessibility/UX semantics, anti-AI design (council-3 environment returned empty — partially covered by F's surface-budget pass; noted absent).

### Findings applied post-council

- `RouteErrorView` + `global-error` → `role="alert"` (propagates to all 28 route boundaries).
- `rovingTabindex` — ArrowUp/ArrowDown no longer hijacked in horizontal groups; fall through to page scroll (APG horizontal grammar).
- `BidPanel` — `bidOutcome` cleared + honest "check My bids" copy when the hammer drops mid-check; `['auctions']` board invalidation on acknowledged bid/buy recovery.
- `useTradeWorkflow` — `OFFLINE_WRITE_NOT_SUBMITTED` excluded from response-lost classification.
- `auction-queries` — fixture overlay stamps `extensionCount` (runtime ledger) + `antiSniping` so close-policy copy can't claim spent capacity.
- `useCheckoutPaymentExecution` — dropped shipping-quote *read* no longer masquerades as a lost payment *write* (per-item `failed` + continue); live success now uses `invalidateListingSurfaces` (was missing `['feed']` + coupled roots); fixture path wrapped in try/catch/finally so `payStage` can't stick on `'opening_payment'`.
- `useBuyPanelWorkflow` — `['offers']`/`['conversations']` invalidation on send + recovery; key rotated after definitive refusal (prevents next-attempt payload mismatch).
- `parseApiError` — machine-enum messages (`IDEMPOTENCY_PAYLOAD_MISMATCH`, `ORDER_STILL_PROCESSING`, etc.) mapped to honest user copy instead of leaking raw codes.
- Residual focus sites — `OrdersSearchBar`, `BagPromoCodeInput`, `ReviewComposer`, `TagField`, `OfferSheet`, `ComposerInputBar`, `ListingManageSheets`, `CropOverlay` → `focus-visible:ring-2`/`focus-within:ring-2` grammar.
- `ssr:false` fallbacks added: `VisualSearchRefinementBar`, `EditableMoodboardGrid` (OrderBook depth chart + candles already had reserved-geometry fallbacks).

## Verification gate (fresh, post-integration)

- `npx tsc --noEmit` — **clean**
- `npx eslint src/` — **clean** (0 errors, 0 warnings)
- `npm run build` — **clean**, 112 routes
- Route smoke — **20/20** (200s; `/coown`→`/co-own` was a script typo, not a regression)
- Playwright functional QA (`.flagship/wave19/w19-verify.js`) — **9/9**: roving Up/Down fall-through verified live, designed 404, orders-search focus indicator, explore tiles, auction sort+watch, checkout pay flow, no highlights rail, inbox tabs
- Console/page errors: 0 (one 404 resource = env-blocked remote image, pre-existing)

## Honest residuals

- `global-error.tsx` hardcodes `lang="en"` — server-safe locale derivation deferred.
- Fixture reviews lack `photoUrls`/seller-response/listing-context fields — documented, not fabricated.
- Backend contract additions still needed: typed PDP colour/material/measurements, seller rating on tiles.
- `notificationCursor` intentionally not cross-tab synced (per-device badge cadence).
- Council-3 (anti-AI design lens) produced no report — wave-19 already included F's restraint pass; flagged absent, not counted as a pass.
