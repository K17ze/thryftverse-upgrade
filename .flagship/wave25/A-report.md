# W25-A report — BidContractLegend + extension budget display

## Status: complete

## What shipped

### New component: `web/src/components/auctions/BidContractLegend.tsx`

The published bid contract in one place — a flat definition list
(hairline-separated terms over details, `text-meta`/`text-caption` roles,
`tnum` numerals, no card chrome, no icon row), with an `onMedia` token
swap for the scrim-overlay grammar of the live dock.

Two row builders keep the contract truthful per context:

- **`auctionContractRows(auction, minimum)`** — the static-auction
  contract. Every figure is read, never stated: the `minimum` passed in
  is BidPanel's own `minNextBid(auction)` result (the same floor the
  composer enforces — the legend can never drift from the form it
  documents); the clock line comes from `resolveClosePolicy(auction)`
  (`fixed` → "Ends exactly on time"; exhausted cap → "The extension
  limit is reached — this auction ends on time"; otherwise the real
  window + step). Extension budget renders `n of max used` when the
  detail serve reports `extensionCount`, `Up to n per auction` when only
  the cap is knowable, and omits the line under a fixed close. Max-bid
  promise is mode-honest: live mode states the proxy defence ("we bid
  the minimum needed to keep you ahead, never above your max — only you
  can see it"); fixture mode says the demo doesn't place automatic bids
  — because it doesn't. Ties (earlier ceiling leads — the
  `resolveProxyBidPlan` challenger-must-beat rule) and the
  genuine-reason retraction path (`RetractBidSheet`) are stated because
  the static engine enforces both.
- **`liveLotContractRows(lot, nextBidAmount)`** — the lot engine's
  contract only: clock (30s window / +30s step from
  `LIVE_LOT_ANTI_SNIPE_*` in `liveLotEngine.ts:126-128`, or "host ends
  this lot by hand" when `closesAt` is absent), extension budget
  `n/5 used`, next bid from the dock's own `nextBid(lot)` (never
  re-derived), and "Binding once accepted" — proxy defence, tie-break
  and retraction rows are deliberately absent because the lot engine
  implements none of them.

### Static-auction contract source (`auctionTiming.ts`, `contracts/auction.ts`)

- Added `ANTI_SNIPING_MAX_EXTENSIONS = 10` to the contract module — the
  create route's `.default(10)` (`index.ts`) and the fixture runtime's
  enforced cap, stated once in the shared contract rather than hardcoded
  in copy.
- `resolveClosePolicy` now resolves an absent wire `maxExtensions` to
  the platform default (an absent field means "10", not "no cap") while
  a fixed close reports 0.
- `closePolicyCopy` upgraded to used/max grammar — `Extended n/max so
  far.` when the count lands — and claims exhaustion only when both cap
  and count are known (`extensionsExhausted`).
- Exported `formatWindowWords`/`formatExtensionStep`/`extensionsExhausted`
  for the legend.

### Mounts

- **Static detail** — `BidPanel.tsx` renders a "How bidding works"
  section (`border-t border-border-subtle`, `text-label` heading) after
  the Buyer Protection trust line, under the composer/end-state block.
  `BidComposer` internals untouched.
- **Live lot dock** — `LiveLotDock.tsx` gains a collapsed "How bidding
  works" text-row disclosure (`aria-expanded`, chevron) under the lot
  card; the legend renders `onMedia` inside it, keeping the dock one tap
  deep.
- Barrel export added in `components/auctions/index.ts`.

### Extension display upgrade (`ext n×` → `ext n/max`)

- Web dock `LotCountdown`: `· ext n/5` while budget remains, `· final`
  at the cap (danger tone), aria-label now describes the rule and the
  usage ("Bids in the last 30 seconds extend the close by 30 seconds.
  Extension 2 of 5 used." / "The extension limit is reached — the lot
  ends on time.").
- Static copy: `closePolicyCopy` uses `Extended n/max so far.` — the
  `n×` phrasing only remains as a fallback when the cap is genuinely
  unreported.

### Mobile (`frontend/src/components/livestream/LiveLotDock.tsx`)

The lot dock now renders `extensionCount` (already flowing through
`useLiveStreamSession`/`useLiveBidActions`/`LiveLot`) beside the
countdown via `livestreamUtils` helpers: `formatExtensionBudget` →
`· ext n/5` / `· final` (null before the first extension — an
un-extended lot stays quiet), `describeExtensionBudget` → the fuller
screen-reader phrasing. The timer `Text` itself now carries
`accessibilityRole="timer"` and a composed `accessibilityLabel`
("Closes in 0:29 — extended 2 of 5 times"), matching the
`AuctionCountdown` convention; the details pressable's label appends
the budget state. `LIVE_LOT_MAX_EXTENSIONS = 5` is exported from
`livestreamUtils` citing the engine constant it mirrors.

## Verification

- `cd web && npx tsc --noEmit` — clean, exit 0.
- `cd frontend && npx tsc --noEmit` — clean, exit 0.
- `node web/scripts/anti-patterns.mjs` — 11/11 enforced detectors clean,
  0 violations.

## Design/token audit

- No new color literals; all classes are existing tokens
  (`text-meta`, `text-caption`, `text-label`, `tnum`,
  `text-text-muted`/`text-text-secondary`, `text-scrim-text-*`,
  `border-border-subtle`, `border-scrim-text-primary/10`,
  `text-danger-text`, `text-warning-text`).
- Grammar: flat `<dl>` rows with hairline context (the dock adds its own
  `border-t`), a `w-20` fixed term column, baseline-aligned details —
  same register as the PDP spec rows. The live disclosure is a text-row
  button, not a card.
- Mobile uses theme tokens (`colors.scrimDeltaNegative`,
  `colors.scrimTextSecondary`) and the existing literal-a11y convention
  of the file.

## Scope check

- `PdpGallery.tsx`, `BidComposer` internals, backend files — untouched.
- Working tree contains parallel agents' changes on sibling auction/live
  files (and pre-existing uncommitted work); this brief's footprint is:
  `BidContractLegend.tsx` (new), `auctionTiming.ts`,
  `contracts/auction.ts`, `BidPanel.tsx`, `auctions/index.ts`,
  `web/components/live/LiveLotDock.tsx`, and the mobile
  `livestream/LiveLotDock.tsx`/`livestreamUtils.ts` extension-budget
  wiring.

## Concerns

- None blocking. Note: mobile `extensionCount` rendering in
  `livestream/LiveLotDock.tsx`/`livestreamUtils.ts` landed via a
  parallel agent mid-task; this work reconciled on top (removed
  duplicated local constants, added the timer-role a11y label on the
  countdown element itself). Net behaviour matches the brief exactly.
- Visual QA not run (no dev server/screenshot pass in this session) —
  render verified by type-check and token audit only.
