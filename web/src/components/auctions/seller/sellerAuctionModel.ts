/**
 * sellerAuctionModel — the seller-side auction grammar. Port of
 * frontend/src/utils/sellerAuctionState.ts +
 * frontend/src/components/auction/sellerAuctionCentreViewModels.ts.
 *
 * The web auction contract models three lifecycles (upcoming/live/ended)
 * rather than mobile's richer effective states, so mobile's six buckets
 * collapse to four: pending collapses into scheduled, and every unsold
 * close — cancelled, reserve-not-met, lapsed payment, no bids — lands in
 * 'unsold'. Only auctionOutcome 'sold' counts as a sale.
 */

import type { AuctionViewModel } from '@/lib/contracts/auction';
import {
  auctionOutcome,
  countdownUrgency,
  formatDuration,
} from '@/lib/data/fixtures-auctions';
import { formatPrice } from '@/lib/utils/format';

export type SellerAuctionBucket = 'scheduled' | 'live' | 'sold' | 'unsold';

export function sellerAuctionBucket(auction: AuctionViewModel): SellerAuctionBucket {
  if (auction.lifecycle === 'upcoming') return 'scheduled';
  if (auction.lifecycle === 'live') return 'live';
  // Only a real sale counts — reserve-not-met, cancelled and lapsed
  // payments are unsold runs, not sales.
  return auctionOutcome(auction) === 'sold' ? 'sold' : 'unsold';
}

// ── Stats — mobile computeStats: the summary header reads these ──

export interface SellerAuctionStats {
  total: number;
  scheduled: number;
  live: number;
  sold: number;
  unsold: number;
  totalBids: number;
  highestBid: number;
}

export function computeSellerStats(auctions: AuctionViewModel[]): SellerAuctionStats {
  const stats: SellerAuctionStats = {
    total: auctions.length,
    scheduled: 0,
    live: 0,
    sold: 0,
    unsold: 0,
    totalBids: 0,
    highestBid: 0,
  };
  for (const auction of auctions) {
    stats[sellerAuctionBucket(auction)] += 1;
    stats.totalBids += auction.bidCount;
    if (auction.currentBid > stats.highestBid) stats.highestBid = auction.currentBid;
  }
  return stats;
}

// ── Tab rail — mobile buildSellerTabs order, minus the unreachable buckets ──

export function buildSellerTabs(
  stats: SellerAuctionStats,
): { value: SellerAuctionBucket; label: string; count: number }[] {
  return [
    { value: 'scheduled', label: 'Scheduled', count: stats.scheduled },
    { value: 'live', label: 'Live', count: stats.live },
    { value: 'sold', label: 'Sold', count: stats.sold },
    { value: 'unsold', label: 'Unsold', count: stats.unsold },
  ];
}

// ── Row presentation — port of mobile resolveStatePresentation ──

export type SellerRowTone = 'danger' | 'success' | 'primary' | 'secondary' | 'muted';

export interface SellerRowPresentation {
  stateLabel: 'Ending' | 'Live' | 'Scheduled' | 'Sold' | 'Unsold';
  stateTone: SellerRowTone;
  /** Leading operational line — the most important fact for this state. */
  leadingLabel: string;
  leadingTone: SellerRowTone;
  /** One truthful next action — the row deep-links to /auctions/[id]. */
  actionLabel: string;
  showLiveDot: boolean;
}

export function resolveSellerRowPresentation(
  auction: AuctionViewModel,
): SellerRowPresentation {
  const bucket = sellerAuctionBucket(auction);
  if (bucket === 'live') {
    const final = countdownUrgency(auction) === 'final';
    // The seller sees their reserve state on the live row — the floor
    // itself stays private, but whether the hammer has reached it is the
    // fact a seller acts on (eBay seller grammar).
    const reserve =
      auction.reservePrice != null
        ? auction.currentBid >= auction.reservePrice
          ? ' · Reserve met'
          : ' · Reserve not met'
        : '';
    return {
      stateLabel: final ? 'Ending' : 'Live',
      stateTone: final ? 'danger' : 'primary',
      leadingLabel: `${formatDuration(auction.msToEnd)} left${reserve}`,
      leadingTone: final ? 'danger' : 'secondary',
      actionLabel: 'View bids',
      showLiveDot: true,
    };
  }
  if (bucket === 'scheduled') {
    // The seller's own floor is their data — a scheduled row names the
    // reserve so a missing one is caught before the window opens.
    const reserve =
      auction.reservePrice != null ? ` · Reserve ${formatPrice(auction.reservePrice)}` : '';
    return {
      stateLabel: 'Scheduled',
      stateTone: 'secondary',
      leadingLabel: `Starts in ${formatDuration(auction.msToStart)}${reserve}`,
      leadingTone: 'secondary',
      actionLabel: 'View schedule',
      showLiveDot: false,
    };
  }
  if (bucket === 'sold') {
    return {
      stateLabel: 'Sold',
      stateTone: 'success',
      leadingLabel: `Sold · ${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`,
      leadingTone: 'secondary',
      actionLabel: 'View sale',
      showLiveDot: false,
    };
  }
  const outcome = auctionOutcome(auction);
  return {
    stateLabel: 'Unsold',
    stateTone: 'muted',
    leadingLabel:
      outcome === 'cancelled'
        ? 'Cancelled'
        : outcome === 'reserve_not_met'
          ? `Reserve not met · ${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`
          : outcome === 'payment_expired'
            ? 'Payment expired'
            : 'No bids received',
    leadingTone: outcome === 'reserve_not_met' ? 'secondary' : 'muted',
    actionLabel: 'Review result',
    showLiveDot: false,
  };
}

// ── Price — mobile resolvePriceLabel collapsed to a quiet prefix ──

export function sellerPrice(auction: AuctionViewModel): { prefix: string; amount: number } {
  const amount = auction.bidCount > 0 ? auction.currentBid : auction.startingBid;
  if (auction.lifecycle === 'ended') {
    // A hammer price only exists on a sale — unsold runs show their
    // highest bid (or the untouched starting bid).
    return { prefix: auctionOutcome(auction) === 'sold' ? 'Final ' : '', amount };
  }
  if (auction.lifecycle === 'live' && auction.bidCount > 0) {
    return { prefix: 'Current ', amount };
  }
  return { prefix: 'Starts ', amount };
}

// ── Seller lifecycle actions — the backend's real preconditions ──

export type SellerLifecycleAction = 'cancel' | 'accept_highest_bid' | 'relist';

/** Which seller lifecycle writes this auction currently qualifies for —
 *  mirrors the route's own preconditions so the row never offers a write
 *  the server would refuse:
 *  - POST /auctions/:id/cancel refuses a settled run and any run with a
 *    bound winner, so only scheduled/live windows with no terminal stamp
 *    and no winner show the verb.
 *  - POST /auctions/:id/accept-highest-bid requires status
 *    'reserve_not_met' and a standing top bid.
 *  - 'relist' isn't a write at all — it navigates to the create flow
 *    with the prior run prefilled; every unsold close qualifies for it.
 *    The create POST's own LISTING_NOT_AUCTIONABLE refusal stays the
 *    guard on whether the underlying listing can actually go again. */
export function sellerLifecycleActions(auction: AuctionViewModel): SellerLifecycleAction[] {
  const actions: SellerLifecycleAction[] = [];
  const running = auction.lifecycle === 'live' || auction.lifecycle === 'upcoming';
  if (running && auction.terminalReason == null && auction.winnerBidderId == null) {
    actions.push('cancel');
  }
  const reserveNotMet =
    auction.serverLifecycle === 'reserve_not_met' ||
    auction.terminalReason === 'reserve_not_met';
  if (reserveNotMet && auction.bidCount > 0) {
    actions.push('accept_highest_bid');
  }
  if (sellerAuctionBucket(auction) === 'unsold') {
    actions.push('relist');
  }
  return actions;
}

// ── Per-tab empty copy — mobile SellerAuctionEmptyState ──

export const SELLER_EMPTY: Record<
  SellerAuctionBucket,
  { title: string; message: string; cta?: string }
> = {
  scheduled: {
    title: 'No auctions scheduled',
    message: 'Create an auction when you are ready to sell.',
    cta: 'Create auction',
  },
  live: {
    title: 'Nothing live right now',
    message: 'Scheduled auctions will appear here when they begin.',
  },
  sold: {
    title: 'No completed sales yet',
    message: 'Auctions that closed with a winning bid settle here.',
  },
  unsold: {
    title: 'No unsold auctions',
    message: 'Auctions that closed without a sale appear here.',
  },
};
