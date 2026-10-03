# T5 — Web detail: realtime + live proxy bidding — report

Gaps: G2 (web half), G1 (web half). Scope: `web/` only. Not committed.

## What changed

### New: `src/lib/hooks/auction-realtime.ts`
`useAuctionRealtime(auctionId)` subscribes `auction:{id}` (trimmed/lowercased — the mobile grammar) through the shared multiplexor `useChatRealtime` — the topic rides the one app SSE connection, no dedicated stream. Gated on `hydrated && !isGuest && id` (guests get no token — without the gate the pump's 'no token' throw would sit in its backoff retry loop forever; the 10s lifecycle poll stays their path). `useChatRealtime`'s own `DATA_MODE` check keeps fixture mode dark.

On `auction.bid.created`:
- Instant patch into `['auction', id]` — `currentBid` ← `currentBidGbp ?? amountGbp` (post-resolution price preferred: proxy defence/advance rows can move the hammer beyond the incoming amount), `bidCount`, `endsAt` (anti-sniping shifts land on the same frame).
- Then `['auction', id]` + `['auction-bids', id]` invalidate for the full truth — viewer state (leading/outbid, armed ceiling) and the new ledger rows' `isAuto` flags are things the payload can't carry.
- `onResync` (drop or per-topic seq gap) → the same invalidation; SSE has no replay, nothing is trusted across a break.

`AuctionClient.tsx` calls it unconditionally (before the early returns) with a comment marking the guest/poll path.

### Live proxy bidding
- `services/auctions.ts` — `PlaceAuctionBidInput` gains `maxBidGbp?: number`; the stale docblock (which claimed the schema was `additionalProperties:false` with no proxy field) is rewritten to the T1 reality: the route accepts `maxBidGbp` ≥ `amountGbp` and runs the second-price resolver. `placeAuctionBid` sends it only when set. `MarketAuctionDetailApi` gains `viewerMaxBidGbp` and `mapAuction` maps it (`number | null`, same grammar as `viewerHighestBid`).
- `mappers.ts` — `AuctionBidActivityApi` gains `isAuto?: boolean`; `mapAuctionBidActivity` emits `isAuto: b.isAuto === true`. This covers both the `/bids` route and the detail serve's `bidActivity`.
- `contracts/auction.ts` — `AuctionMarketItem.viewerMaxBidGbp?: number | null` (armed ceiling, live top-row only; absent on fixture rows) and `AuctionBid.isAuto?: boolean`.
- `auction-queries.ts` — `viewerProxyMax(auctionId, bidderId, serverMaxBid?)` prefers a numeric server value; the runtime map stays the same-session fallback until the detail echo lands (and the whole truth in fixture mode). `usePlaceBid` forwards `input.maxBid` as `maxBidGbp` on the live wire; `PlaceBidInput`/comments updated — `maxBid` is no longer fixture-only. Fixture path behaviour is byte-identical.
- `BidPanel.tsx` — passes `auction.viewerMaxBidGbp` into `viewerProxyMax`.
- `BidComposer.tsx` — the disabled live-only stub ("isn't supported on web yet") is deleted; the real switch + input + validation is now one shared control in both modes, with a comment noting what each mode does with the value. `DATA_MODE` import removed.
- `BidHistory.tsx` — an `isAuto` row appends a quiet ` · auto` in meta tone on the bidder label — no badge, no icon. Header comment updated.

## Verification
- `cd web && npx tsc --noEmit` — clean, exit 0.
- `cd web && npx eslint --quiet .` — clean, exit 0.
- No `any`; fixture-mode runtime untouched semantically.

## Concerns / notes for the reviewer
1. **`mappers.ts` touched** — outside the files enumerated in the task, but `AuctionBidActivityApi`/`mapAuctionBidActivity` is the only place `isAuto` can reach `AuctionBid`; minimal two-hunk edit. T4's `fetchAuctionBoard` work in `services/auctions.ts` was not touched.
2. **Server-null ceiling semantics**: `viewerProxyMax` prefers the server value only when it's a *number*. A `null` (dead ceiling) falls back to the runtime map — deliberate: the runtime record is the same-session write until the next detail echo, and the "Automatic bidding" line only renders inside the `leading` ribbon anyway (a dead ceiling means the viewer isn't leading, so it can't surface stale there).
3. **isAuto on buy-now**: the buy-now publish also emits `auction.bid.created` (isBuyNow:true) — the hook patches/invalidates the same way, so the ended transition lands via the refetch. No special-casing added.
4. Not exercised live: SSE frames and the proxy wire path were verified by types/lint only — no live backend or browser session in this environment.
