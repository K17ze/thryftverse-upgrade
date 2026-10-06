# Wave 16 — flagship research-driven depth pass (2026-10-02)

Method: flagship-autopilot loop — fresh live research → gap registry → 8 parallel
leaf implementers (disjoint file ownership) → orchestrator integration →
deterministic verification → functional QA → adversarial review.

## Research inputs (all retrieved 2026-10-02, ledger: research-ledger-2026-10-02.md)

- eBay VI signal placement research (arxiv 2510.01198, A/B tested): urgency over
  media, conversational signals below CTAs.
- Baymard checkout research: payment-field encapsulation, completed-step value
  summaries + inline edit (68% of sites fail this), review ≠ confirmation.
- Whatnot Help: standard vs sudden-death clocks, next-bid clarity, max-bid,
  pre-bid.
- Polymarket docs + trading teardowns: book row click → limit autofill, size
  flash, open orders below book, spread/midpoint.
- Vinted case studies: seller-page/bundle filtering is their known weakness;
  messaging lacks triage.
- Etsy/eBay listing guidance: photo guidance at upload, category suggestion,
  comparable pricing, draft autosave.

## Landed

| Agent | Deliverable |
|---|---|
| A (PDP) | `PdpSignalRow` conversational placement (free delivery/returns/protection — real fields only, self-omitting); `collectionSaveCount` demand line; reserved/paused urgency badge; gallery Home/End keys + aria-live announcer; hover/visited title grammar on PDP rails |
| B (Checkout) | Completed sections collapse to pressable value summaries with in-place Edit (Baymard #1 fix); payment wrapped in the page's only filled+bordered panel + honest microcopy; "Review order"/"Place order" grammar |
| C (Profile/bundle) | Shared `ClosetFilterControls` extracted; bundle builder gets the same filter set (facets from eligible inventory); condensed identity condensing into sticky tab rail via `useHeroScrolledOut` (mobile parity) |
| D (Auctions) | `auctionTiming.ts` — per-auction close-policy resolver (fixed = sudden-death copy, capped = "ends on time", default = platform constants); extension-aware `LiveLotDock` countdown (`· ext n×` / `· final`, role=timer); bid-extension toasts gated on real policy; 44px targets |
| E (Co-Own) | Order-book size-change flash (live only, reduced-motion off); midpoint+last in SpreadBand; pickLevel stops spawning a duplicate sheet ≥768px |
| F (Inbox) | `?tab=` two-way URL sync (share/reload/Back restore); deal-context chip on rows (`title · price · Sold`) — live-mapped via existing attachMarketplaceMeta |
| G (Search) | Fixed 3 real races (PriceFacetGroup mid-typing wipe, per-keystroke fetch stacking → 250ms debounce, dormant `?category=` revival); duplicate h1 on zero-result; SortMenu listbox/aria-selected; aria-haspopup on Filters; desktop Save search (was sheet-only) |
| H (Sell) | Count-driven shot hints (1→back view, 2→label/flaw); measured-dims low-res line; `suggestCategoryFromTitle` one-tap chip (never auto-applies); comparable-pricing hint from real listing pool; persistent "Draft saved · HH:MM" (aria-live) |
| Integration | `antiSniping`/`extensionCount` now on `AuctionMarketItem` + `mapAuction` (detail serve emits them); `placeholderData: keepPreviousData` on `useListings` — facet changes keep tiles instead of skeleton-flash |

## Verification

- `npx tsc --noEmit`: 0 errors
- `npx eslint` on all touched files: 0 errors (5 pre-existing MoodboardViewArea warnings)
- `next build` (clean, `.next` rebuilt): 112/112 routes, 0 errors
- Route smoke on fresh `next start :3010`: 18/18 → 200
- Functional QA (`.flagship/wave16/w16-verify.js`, Playwright prod build):
  11/11 — incl. condensed profile header, bundle filters, PDP signals,
  checkout review grammar (verified with seeded bag), book midpoint,
  close-policy copy, filtered-empty single-h1, sell guidance, inbox
  `?tab=unread` sync. Zero console/page errors.
- Adversarial review: `.flagship/wave16/adversarial-review.md`

## Honest residuals

- Pre-bid on scheduled auctions: backend 409s `AUCTION_NOT_STARTED` — correctly skipped.
- Board list doesn't emit `antiSniping` — rows resolve to platform default (real behavior); detail rows are precise.
- Sell pricing comps only cover categories the fixture dataset covers; live mode needs a comps endpoint.
- Owner-profile wardrobe-value meta: `User` contract lacks the fields — deferred.
