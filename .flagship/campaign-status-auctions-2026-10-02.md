# Campaign status — auction flagship upgrade (2026-10-02)

Objective: audit auctions vs eBay point-by-point; upgrade features + UI/UX to
Depop/eBay/Pinterest quality. Evidence: `.flagship/gap-registry-auctions-2026-10-02.md`,
task reports `t1..t6-*.md`, `adversarial-review-auctions.md`, `rereview-auctions-fix1.md`,
`fix1-*.md`, `fix2-minor-report.md`.

## Shipped

**Backend** (`backend/api`)
- Full proxy/max-bid engine: `lib/auctionProxyBidding.ts` (second-price, armed
  ceiling only on current top, auto defence/advance rows `is_auto`, post-resolution
  price in response), migration `342_auction_proxy_bids.sql`(+down), `maxBidGbp`
  on POST bids, `viewerMaxBidGbp` on detail, `isAuto` on bid ledgers,
  `bidId`+`auctionSequence`+`currentBidGbp` in `auction.bid.created` payload,
  outbid notification hits the displaced party incl. instant-outbid.
- Winner tie-break unified `amount_gbp DESC, id DESC` everywhere (sweep,
  second-chance, accept-highest, batch loader) — armed-ceiling holder wins
  proxy ties, eBay-correct.

**Mobile** (`frontend/`)
- Realtime fixed: `auction:{id}` + `auction.bid.created` + envelope-seq gap
  detection; instant price patch on every event + guarded refetch; in-flight
  dirty-flag prevents stale stomp.
- My Bids: single `active` fetch (was dual-cursor loss), per-auction collapse
  (matches web), server-clock countdowns.
- Dead code: `AuctionStickyBidDock`, `auctionRuntime` store slice, PulseTab
  overlay. Types updated for new wire fields.

**Web** (`web/`)
- Detail: `useAuctionRealtime` on shared SSE multiplexor (`auction:{id}` →
  instant cache patch + invalidate; guests stay on 10s poll). Live proxy
  bidding un-gated (maxBidGbp on wire, "Automatic bidding to £X" from server).
- Hub: cursor load-more (live + fixture-paged), debounced query search,
  price-band chips from facet spectrum, filter-aware empty states.
- `/search`: non-blocking Auctions rail (`AuctionCard`, live matches, See-all).
- Correctness: fixture buy-now mints order at `buyNowPrice` (was listing price);
  confirm sheet auto-dismisses at end; watchlist sync failure toasts; my-bids
  no longer fires a wasted 60-row board fetch.
- Polish: `AuctionBidDock` mobile sticky bid bar (PdpBuyDock grammar,
  safe-area), fabricated "Lot #XXXX" eyebrow removed, trust line → real
  `/buyer-protection` link, runway eyebrow removed, auction-scoped 404.

## Verification

- web: `tsc` 0 errors · `eslint --quiet` clean · `next build` 112 routes ·
  88/88 route smoke · 6/6 journeys · 17/17 ui-contract (fresh :3010, BUILD_ID
  verified after killing stale PID 29812)
- backend: 212 tests (incl. 13+5 new proxy cases) · `tsc` clean
- frontend: `typecheck` clean · 244 + 475 vitest green
- Adversarial review → 2 Critical + 5 Important → fixed → re-review
  ALL ADDRESSED, no new Critical/Important.

## Rulings made

- Winner ties → newest row wins (unified); plain-bid ties are impossible under
  min-increment, so ties are proxy-generated and newest = armed ceiling holder.
- My-bids per-auction collapse done client-side on mobile (mirrors web);
  wire stays per-ledger-row. Server-side collapse remains available.
- Leader re-bid at explicit amount = deliberate raise; only omission preserves
  a higher ceiling; explicit lower maxBidGbp disarms.
- `minIncrementGbp`/`antiSniping` config not exposed in create UIs — server
  defaults (eBay doesn't expose these either). Deferred, not a gap.
- Guests on web: no SSE (endpoint is authed) — 10s poll remains; documented.
- Fixture page size 4 (12-item fixture board would hide load-more).
- Takeover-branch defence row lands at min(topCeil, a+inc) — ledger-cosmetic,
  winner/price identical. Parked.

## Backlog (carried)

- Server-side my-bids collapse + richer row fields (N2/N3/N4-residual type
  truths on lookup-by-key/bids endpoints — fixer noted pre-existing drift).
- Watchers count — backend doesn't expose it; not fabricated.
- Web market-topic subscription (`auctions.market`) for hub live freshness.
- Commit/PR decision pending user — nothing committed.

---

## Wave 17 — eBay parity deep pass (2026-10-03)

**Research** (live eBay Help): bid retraction rules, listing durations/scheduling, relist policy, automatic bidding, second-chance offers. Registry: `.flagship/auction-ebay-parity-2026-10.md`.

**Feature gaps closed**
- Bid retraction end-to-end (buyer, eBay reason-gated: wrong_amount/description_changed/seller_unreachable; <12h→60min window bound to oldest live manual row). Participation-wide retraction, second-price re-resolution with bidder dedupe, realtime `auction.bid.retracted`, `auction_bid_retracted` notification. Migration 343.
- Seller cancel-bid (`POST /auctions/:id/bids/:bidId/cancel`, `seller_cancelled` reason).
- Buy Now withdrawn on first bid — permanent (ever-bid EXISTS gate + `buyNowWithdrawn` on detail; web + mobile CTAs).
- One-tap Relist (`/auctions/create?relist=<id>` prefill; seller board + ended-state CTAs; `minIncrementGbp` projected so it carries).
- `watcherCount` on detail → "N watching" meta.
- Retraction UI web+mobile (reason sheets, "Retracted" ledger rows, private reason labels, realtime).

**UX audit** (`.flagship/wave17/ux-audit-auctions.md`) — 30 findings; closed all 10 P0 + 7 P1 + 9 P2: board revalidation (refetchInterval on all 4 boards), full `auction.*` realtime grammar, server-side mostBids sort, watching-scope pagination + invalidation, fixture buy-now terminal stamp, create-replay identity honesty, guest gate, offline StateGate, labelled Watch CTA, upcoming dock → Watch lot, seller second-chance visibility, skew-corrected deadline, `role=status` announcer, message-seller + share on the room.

**Adversarial review** (`.flagship/wave17/adversarial-review.md`) — 12 findings incl. 2 P0 money-path (settlement price divergence on same-bidder re-resolution; final-12h window bypass). All repaired; migration 344 (analytics view).

**Verification**: web+backend tsc clean · auction suites 202/202 · build 112 routes · smoke 88/88 · journeys 6/6 · ui-contract 17/17.

**Remaining backlog**: P2 minors in adversarial-review.md §12; revise-auction + auto-collect-on-win remain product decisions; DB-dependent test suites need a live postgres.
