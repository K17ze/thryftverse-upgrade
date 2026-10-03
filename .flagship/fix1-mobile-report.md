# Fix 1 — Mobile realtime patch correctness + My Bids dedupe

Date: 2026-10-02 · Scope: `frontend/` only · Review items: C2, I3, I4, I5
(adversarial-review-auctions.md)

## I3 — instant patch uses the post-resolution price

- `AuctionBidCreatedPayload` now declares `currentBidGbp?: number`
  (optional — envelopes predating the proxy-bidding publish omit it) and
  the doc comment no longer claims `amountGbp` is the top bid.
- The optimistic patch writes
  `currentBidGbp: payload.currentBidGbp ?? payload.amountGbp` — matching
  the publish site (`backend/api/src/index.ts:38215`, `currentBidGbp` =
  `proxyPlan.currentBidGbp`) and the web hook's preference order
  (`web/src/lib/hooks/auction-realtime.ts:53-58`).
- `typeof payload.auctionId === 'string'` guards both lowercase
  comparisons (drop-check and the in-patch id match), mirroring the web
  guard — a frame without a string `auctionId` on an already
  auction-scoped topic is treated as this auction rather than crashing
  on `.toLowerCase()`.

## I4 — gap detection rides the envelope seq

- `lastAuctionSequenceRef` (seeded from `auction.auctionSequence` — a
  per-ledger-row counter a single bid can advance by >1) is replaced by
  `lastBidEventSeqRef`, a `{topic, seq}` record holding the envelope's
  per-topic event seq (`RealtimeEnvelope.seq`,
  `RealtimeClient.lastSeenSeq` domain). Keyed by `bidEvent.topic` so a
  remount onto a different auction cannot compare across counters.
- Baseline: the first event on a topic records the watermark with no
  gap; subsequent events gap only on `seq > last + 1`.
- `auctionSequence` no longer feeds gap logic — it still patches the
  auction object's field when present, and the detail-sync effect that
  reset the baseline from `auction.auctionSequence` (which made every
  event after the first look gapped) is deleted.

## I5 — in-flight fetch cannot stomp the patch

- New `bidEventPendingRef`: a bid event arriving while
  `isFetchingRef.current` is set marks the snapshot dirty.
- `fetchDetail`'s `finally` clears the flag and schedules exactly one
  trailing `fetchDetail()` — via `fetchDetailRef`, a latest-closure ref
  (the callback can't reference itself in its own deps, and the ref
  guarantees the follow-up uses the current `auctionId`). Each fetch
  ends the flag, so a dirty window costs one extra request and cannot
  chain.

## C2 — My Bids collapses ledger rows to one row per auction

- `collapseToOneRowPerAuction` + `isNewerTopBidRow` helpers mirror
  `web/src/lib/hooks/auction-queries.ts:658-672`: keep the highest
  `amountGbp` per `auction.id`, tie → latest `createdAt`.
- `fetchItems` collapses `getMyAuctionBids` rows before `bidToActivity`,
  and re-collapses on cursor merge — the cursor pages raw ledger rows,
  so a row's sibling can arrive on the next page. Verified row shape on
  `MyAuctionBid` (`marketApi.ts:190-209`): `amountGbp`, `createdAt`,
  `auction.id`, `bidState` all present.

## Verification

- `npm run typecheck` (tsc --noEmit): clean, exit 0.
- `npx vitest run` on the 10 auction/bids-adjacent files (same suite as
  t2-mobile-realtime-report): **244/244 passed**.

## Notes

- No `any` added; offline gating untouched (money actions still gate on
  `isOffline`; the socket is dead offline anyway).
- C2's server-side fix (one row per auction from the endpoint, exposing
  `isAuto`/`maxBidGbp`) remains the source-of-truth repair — the client
  collapse is the mandated minimum and matches web.
- Residual: per-page collapse means a collapsed-away row still counted
  toward the server's cursor — a page can arrive with fewer unique
  auctions than the limit (already true for `nextCursor` semantics;
  harmless, noted in the review as cursor-count sparseness).
