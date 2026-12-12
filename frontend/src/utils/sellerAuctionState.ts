import {
  AUCTION_EXPIRING_STATUSES,
  resolveAuctionSaleFact,
  type AuctionSaleFact,
} from '../../../packages/domain/auctionStatus';
import type { AuctionEffectiveState } from '../hooks/useServerClock';

/**
 * The seller's own ledger tabs. These are an interface — a way a seller sorts their auctions —
 * not a set of domain states, so they live here and not in the shared vocabulary. What belongs
 * in them is not decided here.
 */
export type SellerAuctionBucket = 'scheduled' | 'live' | 'pending' | 'sold' | 'unsold' | 'cancelled';

/** A bid or a winner is not evidence of a completed sale; the domain decides that, and this maps
 *  its answer onto the tabs. */
const BUCKET_FOR_FACT: Record<AuctionSaleFact, SellerAuctionBucket> = {
  completed: 'sold',
  in_flight: 'pending',
  not_completed: 'unsold',
  void: 'cancelled',
};

export interface SellerAuctionClassification {
  effectiveState: AuctionEffectiveState;
  bidCount: number;
  winnerBidderId?: string | null;
  terminalReason?: string | null;
}

/**
 * Which tab a lot belongs in.
 *
 * This used to be a switch over the status names with a catch-all, which meant a status the
 * switch had never heard of became "Pending" — and the seller's Sold/Unsold counts, which are the
 * numbers a seller acts on, silently counted a closed lot as one still awaiting settlement. The
 * reading now comes from the same commercial fact the results ledger and the bid gates use.
 *
 * A lot whose lifecycle cannot be resolved stays in Pending. That is a decision, not a fallthrough:
 * the row must remain reachable in the seller's own ledger rather than vanish from every tab, and
 * Pending is the only tab whose meaning — closed, awaiting confirmation — is honest for a lot that
 * cannot be classified. The row shows it as awaiting confirmation, so the seller is not told
 * something else.
 */
export function sellerAuctionBucket(input: SellerAuctionClassification): SellerAuctionBucket {
  if (AUCTION_EXPIRING_STATUSES.has(input.effectiveState)) {
    return input.effectiveState === 'live' ? 'live' : 'scheduled';
  }
  const fact = resolveAuctionSaleFact(input);
  return fact === null ? 'pending' : BUCKET_FOR_FACT[fact];
}
