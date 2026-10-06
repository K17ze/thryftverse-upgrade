'use client';

/**
 * auction-realtime — the auction room's SSE surface. Subscribes the
 * backend's per-auction topic `auction:{auctionId}` (the same grammar
 * mobile's useAuctionDetail normalises to) over the shared multiplexed
 * stream useChatRealtime owns — the topic rides the one app connection,
 * it never opens a dedicated fetch-stream.
 *
 * Any `auction.*` frame on the topic is handled: on `auction.bid.created`
 * the payload's post-resolution fields patch the ['auction', id] cache
 * in place — `currentBidGbp` is the resolved price after the proxy
 * ladder ran (auto defence/advance rows can move it beyond the
 * submitted amountGbp) — so the hero price, bid count and the
 * anti-sniping-shifted endsAt move on the same frame. Lifecycle frames
 * (auction.created, .cancelled, .buy_now.completed, .settled,
 * .awaiting_payment, .reserve_not_met, .payment_expired,
 * .second_chance_offered) patch the same way when their fields are
 * present and additionally invalidate the board keys, since a terminal
 * transition moves the lot between scopes. The detail and ledger
 * queries always invalidate for the full truth the payload can't
 * carry: viewer state (leading/outbid, the armed ceiling) and the new
 * ledger rows' isAuto flags.
 *
 * A dropped connection or a per-topic seq gap resyncs through the same
 * invalidation — SSE has no replay, so nothing is trusted across a
 * break. Guests carry no token so no stream ever connects for them;
 * the detail's 10s lifecycle poll stays their (and fixture mode's)
 * update path — correct, not a gap.
 */

import { useQueryClient } from '@tanstack/react-query';
import type { AuctionMarketItem, AuctionTerminalReason } from '@/lib/contracts/auction';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { useChatRealtime, type ChatRealtimeEnvelope } from './chat-realtime';

export function useAuctionRealtime(auctionId: string) {
  const qc = useQueryClient();
  const { isGuest } = useSessionIdentity();
  const hydrated = useHydrated();
  const topicId = auctionId.trim().toLowerCase();
  const topic = auctionId ? `auction:${topicId}` : null;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['auction', auctionId] });
    void qc.invalidateQueries({ queryKey: ['auction-bids', auctionId] });
  };

  const handleEvent = (event: ChatRealtimeEnvelope) => {
    // Every auction.* frame on this topic is a state change the room
    // owns — bid writes, but also the lifecycle frames the backend
    // publishes on the same topic (auction.created, .cancelled,
    // .buy_now.completed, .settled, .awaiting_payment,
    // .reserve_not_met, .payment_expired, .second_chance_offered).
    const type = event.type;
    if (typeof type !== 'string' || !type.startsWith('auction.')) {
      return;
    }
    const payload = event.payload ?? {};
    // The topic is already auction-scoped — a frame naming another
    // auction can only be malformed; drop it rather than patch wrongly.
    // Both sides normalise the way the topic does, since a payload id
    // needn't carry the same casing.
    if (
      typeof payload.auctionId === 'string' &&
      payload.auctionId.trim().toLowerCase() !== topicId
    ) {
      return;
    }
    // Prefer the post-resolution price; amountGbp is the raw incoming
    // bid and understates the hammer whenever a proxy defence fired. A
    // retraction carries the same echo — the standing price after the
    // bidder's rows came out.
    const nextBid =
      typeof payload.currentBidGbp === 'number'
        ? payload.currentBidGbp
        : type === 'auction.bid.created' && typeof payload.amountGbp === 'number'
          ? payload.amountGbp
          : undefined;
    const bidCount = typeof payload.bidCount === 'number' ? payload.bidCount : undefined;
    const minimumNextBid =
      typeof payload.minimumNextBidGbp === 'number' ? payload.minimumNextBidGbp : undefined;
    const endsAt = typeof payload.endsAt === 'string' ? payload.endsAt : undefined;
    // Lifecycle fields — patched when present, the same patch-when-
    // fields-present grammar the numbers use. `status`/`lifecycle` is
    // the sweep's own state word ('awaiting_payment', 'settled', …).
    const serverLifecycle =
      typeof payload.status === 'string'
        ? payload.status
        : typeof payload.lifecycle === 'string'
          ? payload.lifecycle
          : undefined;
    const terminalReason =
      typeof payload.terminalReason === 'string' ? payload.terminalReason : undefined;
    const paymentDeadlineAt =
      typeof payload.paymentDeadlineAt === 'string' ? payload.paymentDeadlineAt : undefined;
    const secondChanceOfferedTo =
      typeof payload.secondChanceOfferedTo === 'string'
        ? payload.secondChanceOfferedTo
        : undefined;
    const winnerBidderId =
      typeof payload.winnerBidderId === 'string' ? payload.winnerBidderId : undefined;
    // A bid-frame is proof a bid row ever existed — buy-now is dead
    // from then on even if a retraction zeroes the count before the
    // refetch lands the flag.
    const bidFrame = type === 'auction.bid.created' || type === 'auction.bid.retracted';
    // Instant patch — the header numbers (and the lifecycle outcome)
    // move before the refetch lands.
    if (
      nextBid !== undefined ||
      bidCount !== undefined ||
      minimumNextBid !== undefined ||
      endsAt !== undefined ||
      serverLifecycle !== undefined ||
      terminalReason !== undefined ||
      paymentDeadlineAt !== undefined ||
      secondChanceOfferedTo !== undefined ||
      winnerBidderId !== undefined ||
      bidFrame
    ) {
      qc.setQueryData<AuctionMarketItem | null>(['auction', auctionId], (old) =>
        old
          ? {
              ...old,
              currentBid: nextBid ?? old.currentBid,
              bidCount: bidCount ?? old.bidCount,
              minimumNextBid: minimumNextBid ?? old.minimumNextBid,
              endsAt: endsAt ?? old.endsAt,
              serverLifecycle: serverLifecycle ?? old.serverLifecycle,
              terminalReason:
                (terminalReason as AuctionTerminalReason | undefined) ??
                old.terminalReason,
              paymentDeadlineAt: paymentDeadlineAt ?? old.paymentDeadlineAt,
              secondChanceOfferedTo: secondChanceOfferedTo ?? old.secondChanceOfferedTo,
              winnerBidderId: winnerBidderId ?? old.winnerBidderId,
              buyNowWithdrawn: bidFrame ? true : old.buyNowWithdrawn,
            }
          : old,
      );
    }
    // Full truth follows — the payload says nothing about viewer state
    // or which ledger rows are auto/retracted, so the reads reconcile
    // them.
    invalidate();
    // A lifecycle transition also moves the lot between board scopes —
    // a cancellation or buy-now drops it off the live board entirely —
    // so the boards re-read. Bid frames leave them to the board poll:
    // the price patch already landed on the detail row.
    if (type !== 'auction.bid.created' && type !== 'auction.bid.retracted') {
      void qc.invalidateQueries({ queryKey: ['auctions'] });
    }
  };

  useChatRealtime({
    topics: [topic],
    // Guests get no token so no stream — their path is the poll — and a
    // pre-hydration mount would subscribe before the session resolves.
    enabled: hydrated && !isGuest && Boolean(auctionId),
    onEvent: handleEvent,
    onResync: invalidate,
  });
}
