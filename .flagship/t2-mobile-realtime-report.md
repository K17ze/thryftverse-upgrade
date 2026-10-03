# T2 — Mobile realtime auction subscription fix

Date: 2026-10-02 · Gap: G2 (mobile half) · Owner scope: `frontend/` only

## Root cause (verified)

- Backend publishes topic `auction:{auctionId}` (colon grammar, server-side
  `normalizeTopic()` = `trim().toLowerCase()` — `backend/api/src/lib/realtime.ts:67`),
  type `auction.bid.created`, per-topic monotonic envelope `seq`
  (`index.ts:38136`; buy-now publishes `auction.buy_now.completed` on the same
  topic at `index.ts:38649`).
- The hook subscribed `auction.${auctionId}` (dot), filtered `bid.created`, and
  read `payload.auctionSequence` which the wire never carried — the channel was
  dead and the effect early-returned on every event.
- Worse, the old handler only fetched on a sequence *gap*: a contiguous rival
  bid (`seq === last + 1`) updated nothing until the next 10s poll.

## Changes — `frontend/src/hooks/useAuctionDetail.ts`

1. New `AuctionBidCreatedPayload` interface (~line 60) mirroring the publish
   payload `{auctionId, bidderId, amountGbp, bidCount, isBuyNow, endsAt,
   extended}` with optional `auctionSequence`/`bidId` (arrive with T1's
   proxy-bidding backend; older envelopes omit them).
2. Subscription (~line 194): `auction:${auctionId.trim().toLowerCase()}` +
   `auction.bid.created`. Lowercasing mirrors `normalizeTopic()` — envelope
   topics arrive normalized, so a mixed-case id would miss the client-side
   dispatch key even though the server would accept the subscription.
3. Handler effect (~line 249): on EVERY matching event —
   - `seq = payload.auctionSequence ?? envelope.seq` (per-auction bid counter
     preferred — same domain as the detail baseline; envelope seq is the
     pre-T1 fallback);
   - contiguous/no-gap → patch `currentBidGbp` (from `amountGbp`), `bidCount`,
     `endsAt`, `auctionSequence` onto local `auction` state instantly, guarded
     by id match (case-insensitive);
   - gap → skip the patch, resync wholesale;
   - both paths end in `void fetchDetail()` for ledger/viewer/minimum-next-bid
     truth — `isFetchingRef` already guards overlap.
4. Baseline sync effect retained (`auction.auctionSequence` IS emitted on the
   detail payload — `index.ts:39013`, `AuctionDetail.auctionSequence` in
   `marketApi.ts:127`).
5. `frontend/src/platform/realtime/useRealtimeEvent.ts` doc example updated
   from the stale `auction.${id}`/`bid_placed` grammar to `auction:${id}`/
   `auction.bid.created` so future callers don't copy the dead pattern.

## Safety / constraints

- No `any`; payload fully typed. Polling grammar and lifecycle transitions
  untouched.
- Offline gating: patch touches only display fields — `openBidSheet`,
  `openBuyNowSheet`, `handleSubmitBid`, `handleSubmitBuyNow` still gate on
  `isOffline`; realtime can never resurrect a money action offline (and the
  socket is dead offline anyway).
- `resolveEffectiveState` short-circuits terminal states (cancelled/settled/
  winner/authoritative lifecycle) before consulting `endsAt`, so an `endsAt`
  patch cannot resurrect an ended auction; on a live-but-clock-ended auction
  an extension patch is truthful (server anti-snipe).

## Verification

- `npm run typecheck` (tsc --noEmit): clean, exit 0.
- `npx vitest run` on 10 auction/payment-adjacent files
  (auctionDetailFlagshipClosure, auctionDetailInfoRuntime,
  auctionLifecyclePresentation, auctionUpgrade, vq10aAuctionDetail,
  vq10a19AuctionIzeDisplay, sellerAuctionRowDensity, sellerAuctionState,
  paymentSheetFlow, createAuctionUpgrade): **244/244 passed**.

## Notes for reviewers

- Pre-T1 backends don't emit `payload.auctionSequence`; the envelope-seq
  fallback is a different counter than `auction.auctionSequence`, so gap
  detection may read as perpetually gapped until T1 lands. Consequence is
  benign: the optimistic patch is skipped and `fetchDetail()` (which runs on
  every event regardless) supplies truth. Post-T1 both counters share a domain
  and gap detection is exact.
- Second event arriving while a fetch is in-flight gets its instant patch but
  its `fetchDetail()` returns null early — ledger row waits for the next poll
  (≤10s live). Accepted per task scope (human-rate bids).
