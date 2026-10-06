# UX2 — Auction Detail Transaction Surface

Status: done. `tsc --noEmit` clean; `eslint --quiet` clean on all touched files.

## Files

- `web/src/app/auctions/[id]/AuctionClient.tsx` — grid re-authored so the
  transaction rail lands between title/seller and "About this item" on
  mobile (eBay reading order); on `lg` the rail claims column 2 across
  both rows, the panel pins `sticky top-20`, and the ledger flows under
  it inside the same span (a long history can no longer trap the
  composer below the fold). Seller cancel link bumped to a 44px target.
- `web/src/app/auctions/[id]/not-found.tsx` — hammer glyph instead of a
  clock; h-11/semibold CTA for AA target + weight grammar.
- `web/src/components/auctions/BidPanel.tsx` — rail re-authored:
  - Removed the desktop "lot identity" block (duplicated the h1 title —
    spec's no-duplicate-labels rule).
  - Status row = lifecycle badge + quiet watch toggle
    (`AuctionWatchButton variant="plain"`, icon-only 44px transparent
    chrome) — the bordered "Watch this auction" block is gone.
  - Clock block gets `endsAt`/`startsAt` for the absolute line.
  - Price lockup: always-labelled eyebrow (Current bid / Opening bid /
    Winning bid / Highest bid / Unsold · starting bid), hero raised to
    `text-display`, meta line `N bids · Started £x · Next bid £y`
    (next-bid only while live), reserve line unchanged and still gated
    on a real reserve.
  - Buy now demoted to `outline` — one accent: the bid verb.
  - `submitVariant` prop dropped; composer submit is always primary.
  - Trust line trimmed ("Buyer Protection · Funds released 48h after
    delivery").
- `web/src/components/auctions/BidComposer.tsx` — quick-increment chips
  unified to one quiet fill grammar (brand-fill hover rung removed),
  chips bumped to h-11; "Set maximum bid · optional" switch at 44px with
  the spec's one-line explainer ("We'll bid the minimum needed to keep
  you in the lead — up to your max. Other bidders can't see it.");
  `autoComplete="off"` on both money fields; CTA grammar = "Sign in to
  bid" / "Placing bid…" / "Place bid · £min" (empty) / "Bid £X" (typed).
  The redundant "Next bid" line moved to the price lockup (single
  source, no duplicate).
- `web/src/components/auctions/BidHistory.tsx` — proxy rows now carry an
  honest "· Automatic" meta marker (was "· auto"); doc header updated.
  Ledger otherwise already matched spec (masked bidders, newest first,
  relative time, honest empty/error/loading).
- `web/src/components/auctions/AuctionCountdown.tsx` —
  `AuctionCountdownClock` rewritten as a two-line lockup: ticking line +
  quiet absolute anchor ("Ends Sun 9 Nov · 21:14"). Colon grammar by
  horizon: `Nd Hh Mm` over a day, `H:MM:SS` under 24h, `M:SS` under the
  hour. Honest escalation: plain ink normally, `warning` under the hour,
  `danger` bold only inside the final 5 minutes (matches
  `countdownUrgency` thresholds). sr-only polite region kept at minute
  granularity; `role="timer"` kept. Chip export untouched (shared with
  cards owned elsewhere).
- `web/src/components/auctions/AuctionBidDock.tsx` — safe-area padding
  restored for the md–lg gap (dock drops to `bottom-0` there; previously
  the inset vanished below 768px only). Upcoming lots label the CTA
  "View lot" (scrolls to the composer, which honestly reports bidding
  hasn't opened) instead of a lying "Place bid". Still hairline-only —
  no shadow stacking.

## Preserved

- `useAuctionRealtime`, `maxBidGbp` submit path, `viewerProxyMax`
  (server `viewerMaxBidGbp` wins), "Automatic bidding to £X" copy,
  anti-sniping extension handling + toast, two-step `AuctionConfirmSheet`,
  buy-now idempotency + order routing, seller cancel sheet, payment /
  second-chance / ended states (`AuctionEndedState` untouched — not
  owned), watchlist store logic (shared component untouched — plain
  variant reused as-is).

## Concerns / notes for the parent

- Watch toggle uses the product's eye-glyph watchlist grammar
  (`AuctionWatchButton` is outside my ownership); spec called for a
  "heart toggle" — the quiet-toggle intent is met, but swapping
  eye→heart would require editing that shared file or inlining the
  watchlist handler in BidPanel. Flag if heart is hard-required.
- `AuctionConfirmSheet`, `SellerNote`, `AuctionEndedState` were out of
  scope — their visuals are unchanged and now sit adjacent to the new
  rail grammar; they remain consistent (same radius/stroke tokens) but a
  follow-up pass could tighten them.
- Absolute countdown line uses local-timezone `toLocale*` like the rest
  of the codebase (`AuctionCard.startTime`); server/client TZ skew is a
  pre-existing convention, not introduced here.
- Not visually verified in a browser — verified by typecheck, lint, and
  token review against `globals.css`/`tokens.ts`.
