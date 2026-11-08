// Second-price proxy (max) bidding — the eBay-faithful resolution engine
// behind POST /auctions/:auctionId/bids (gap G1).
//
// Each bidder's live ceiling is the max_bid_gbp of their latest ledger row
// (defaulting to the row's amount when no max was supplied). Only the
// CURRENT top bidder's ceiling is armed — every earlier loser's max is
// dead the moment they are outbid, matching eBay's proxy semantics.
//
// All amounts are pennies-safe: callers pass values already rounded to 2dp,
// and every derived price is rounded the same way.

import { roundTo } from './workerHelpers.js';

export type ProxyBidPlanRow = {
  bidderId: string;
  amountGbp: number;
  /** Armed ceiling carried on the row (NULL for plain, non-proxy bids). */
  maxBidGbp: number | null;
  isProxy: boolean;
  /** Server-generated defence/advance row — never a human-submitted bid. */
  isAuto: boolean;
};

export type ProxyBidPlan = {
  /**
   * Ledger rows to insert, in order. rows[0] is always the incoming
   * bidder's own bid at their submitted amount; every later row is an
   * is_auto row written on behalf of a competing armed ceiling.
   */
  rows: ProxyBidPlanRow[];
  /** Post-resolution leading price — the new auctions.current_bid_gbp. */
  currentBidGbp: number;
  /** The bidder holding the lead once resolution completes. */
  leadingBidderId: string;
  /** Whether an auto-defence row was written for the previous top bidder. */
  defenceFired: boolean;
  /**
   * Who was displaced by this bid: the previous top bidder on a takeover,
   * or the incoming bidder themselves when the armed ceiling instantly
   * outbid them. NULL when nobody was displaced (first bid, or the current
   * leader raising their own ceiling).
   */
  outbidUserId: string | null;
};

export function resolveProxyBidPlan(input: {
  bidderId: string;
  /** The bidder's submitted amount (2dp). */
  amountGbp: number;
  /** The bidder's optional maximum ceiling (2dp); NULL = non-proxy bid. */
  maxBidGbp: number | null;
  /** Resolved per-bid increment — max(min_increment_gbp, 0.01) at 2dp. */
  incrementGbp: number;
  /** Current top bidder, or NULL when the auction has no bids yet. */
  topBidderId: string | null;
  /**
   * The armed ceiling of the current top bidder — COALESCE(max_bid_gbp,
   * amount_gbp) of their latest (highest) ledger row. NULL only when
   * topBidderId is NULL.
   */
  topCeilingGbp: number | null;
}): ProxyBidPlan {
  const { bidderId, amountGbp, incrementGbp, topBidderId } = input;
  const increment = roundTo(Math.max(incrementGbp, 0.01), 2);
  // The challenger's armed ceiling — their explicit max when supplied,
  // otherwise the submitted amount. Clamped to >= amountGbp so invalid
  // input can never invert ledger ordering (defence below the own row).
  const ceiling = Math.max(input.maxBidGbp ?? amountGbp, amountGbp);
  const ownRow = (amount: number): ProxyBidPlanRow => ({
    bidderId,
    amountGbp: amount,
    maxBidGbp: input.maxBidGbp,
    isProxy: input.maxBidGbp !== null,
    isAuto: false,
  });

  // No bids yet — the incoming bid simply leads at its submitted amount.
  if (topBidderId === null) {
    return {
      rows: [ownRow(amountGbp)],
      currentBidGbp: amountGbp,
      leadingBidderId: bidderId,
      defenceFired: false,
      outbidUserId: null,
    };
  }

  // The current top bidder re-bidding: record the bid at the submitted
  // amount. Ceiling re-arm rule — an explicit maxBidGbp is honoured
  // verbatim (>= amount): it is the ONLY way to lower an armed ceiling.
  // Omitting it keeps max(previousCeiling, amount), so a plain re-bid is
  // a bid, never a silent ceiling collapse. Nobody is displaced — they
  // were already leading.
  if (topBidderId === bidderId) {
    const armedCeiling = input.maxBidGbp !== null
      ? Math.max(input.maxBidGbp, amountGbp)
      : Math.max(input.topCeilingGbp ?? amountGbp, amountGbp);
    const isProxy = input.maxBidGbp !== null || armedCeiling > amountGbp;
    return {
      rows: [{
        bidderId,
        amountGbp,
        maxBidGbp: isProxy ? armedCeiling : null,
        isProxy,
        isAuto: false,
      }],
      currentBidGbp: amountGbp,
      leadingBidderId: bidderId,
      defenceFired: false,
      outbidUserId: null,
    };
  }

  const topCeiling = input.topCeilingGbp ?? 0;

  if (ceiling > topCeiling) {
    // Takeover — the incoming ceiling beats the incumbent's armed max. The
    // winner pays one increment over the beaten ceiling (second-price),
    // never their full max.
    const rows: ProxyBidPlanRow[] = [ownRow(amountGbp)];
    let defenceFired = false;

    // The incumbent's armed ceiling pushes back against the incoming bid —
    // the eBay ledger shows the defending auto-bid before the takeover.
    if (topCeiling > amountGbp) {
      const defenceAmount = roundTo(Math.min(topCeiling, amountGbp + increment), 2);
      rows.push({
        bidderId: topBidderId,
        amountGbp: defenceAmount,
        maxBidGbp: topCeiling,
        isProxy: true,
        isAuto: true,
      });
      defenceFired = true;
    }

    const leadPrice = roundTo(
      Math.min(ceiling, Math.max(amountGbp, roundTo(topCeiling + increment, 2))),
      2,
    );
    if (leadPrice > amountGbp) {
      // The winner's own proxy advances their visible bid to the winning
      // increment — their ledger row carries the ceiling so it stays armed.
      rows.push({
        bidderId,
        amountGbp: leadPrice,
        maxBidGbp: ceiling,
        isProxy: true,
        isAuto: true,
      });
    }

    return {
      rows,
      currentBidGbp: leadPrice,
      leadingBidderId: bidderId,
      defenceFired,
      outbidUserId: topBidderId,
    };
  }

  // ceiling <= topCeiling — the challenger's proxy fights until ITS
  // ceiling dies: the armed incumbent defends at one increment over the
  // challenger's armed max, capped by their own ceiling (eBay-faithful
  // second-price — the loser pushed the winner to their limit). The
  // incoming bidder is the displaced party (eBay's instant outbid).
  const defenceAmount = roundTo(Math.min(topCeiling, ceiling + increment), 2);
  return {
    rows: [
      ownRow(amountGbp),
      {
        bidderId: topBidderId,
        amountGbp: defenceAmount,
        maxBidGbp: topCeiling,
        isProxy: true,
        isAuto: true,
      },
    ],
    currentBidGbp: defenceAmount,
    leadingBidderId: topBidderId,
    defenceFired: true,
    outbidUserId: bidderId,
  };
}

// ── Price-scaled bid increments (G-09) ─────────────────────────────────
//
// eBay's increment is a fixed price-tiered table and Whatnot's minimum
// step grows as the price rises; ours was a single flat seller-set value,
// so a £2,000 lot could be penny-wised at a 1p step. The seller's
// min_increment_gbp stays the FLOOR — their choice is honoured — but the
// enforced step can never sit below the price-scaled tier for the
// standing price. The ladder mirrors the create-time suggestion the
// frontend already shows sellers (AuctionBidLadderPreview.suggestedBidIncrement:
// £2/£5/£10/£25/£50 by floor), so the preview and the enforced floor can
// never disagree about the convention.

const BID_INCREMENT_TIERS_GBP: ReadonlyArray<{ belowGbp: number; incrementGbp: number }> = [
  { belowGbp: 50, incrementGbp: 2 },
  { belowGbp: 200, incrementGbp: 5 },
  { belowGbp: 500, incrementGbp: 10 },
  { belowGbp: 2_000, incrementGbp: 25 },
  { belowGbp: Number.POSITIVE_INFINITY, incrementGbp: 50 },
];

/** The price-tiered increment for a standing price, before the seller floor. */
export function priceScaledBidIncrementGbp(currentBidGbp: number): number {
  const price = Number.isFinite(currentBidGbp) ? Math.max(0, currentBidGbp) : 0;
  for (const tier of BID_INCREMENT_TIERS_GBP) {
    if (price < tier.belowGbp) return tier.incrementGbp;
  }
  return 50;
}

/**
 * The increment the bid route must enforce for the NEXT bid: the larger of
 * the seller's configured floor and the price-scaled tier at the current
 * standing price. Every minimum-next-bid projection (bid-terms, detail,
 * home rows, outbid notifications) must resolve through this one function
 * or the surfaces disagree about the real floor.
 */
export function resolveEffectiveBidIncrementGbp(input: {
  currentBidGbp: number;
  sellerMinIncrementGbp: number | null | undefined;
}): number {
  const sellerFloor = roundTo(Math.max(Number(input.sellerMinIncrementGbp) || 0.01, 0.01), 2);
  return roundTo(
    Math.max(sellerFloor, priceScaledBidIncrementGbp(input.currentBidGbp)),
    2,
  );
}

/** Minimum amount required for the next bid at a resolved standing price. */
export function resolveMinimumNextBidGbp(input: {
  currentBidGbp: number;
  sellerMinIncrementGbp: number | null | undefined;
}): number {
  return roundTo(
    input.currentBidGbp + resolveEffectiveBidIncrementGbp(input),
    2,
  );
}

// ── Bid retraction (eBay-parity) ─────────────────────────────────────
//
// A bidder may retract a bid while the auction is live. eBay's window
// rule: with ≥12h to the scheduled end a bid may be retracted at any
// time; inside the last 12h only a bid placed within the last 60 minutes
// may be retracted. The bid's whole PARTICIPATION is the unit — the
// retract route marks every non-retracted ledger row the bidder owns on
// that auction (their ceiling row plus any auto defence/advance rows).

export const BID_RETRACTION_REASONS = [
  'wrong_amount',
  'description_changed',
  'seller_unreachable',
] as const;

export type BidRetractionReason = (typeof BID_RETRACTION_REASONS)[number];

/** Stored retracted_reason when the seller removes a bid — not client-supplied. */
export const SELLER_BID_CANCEL_REASON = 'seller_cancelled';

/** Less than this remaining → only very recent bids are retractable. */
export const BID_RETRACTION_CLOSE_WINDOW_MS = 12 * 60 * 60 * 1000;
/** Inside the close window, the bid must be at most this old. */
export const BID_RETRACTION_RECENT_BID_MS = 60 * 60 * 1000;

export function evaluateBidRetractionWindow(input: {
  endsAt: string | Date;
  bidCreatedAt: string | Date;
  /** Required. This window is measured against the lot's `ends_at`, which is a
   *  database value, so it is measured in the database's clock: the POST that
   *  enforces it and the GET that predicts it must answer from the same instant
   *  or the app is told one thing and refused another (lib/auctionClock.ts). */
  now: Date;
}): 'allowed' | 'window_closed' {
  const now = input.now.getTime();
  const msRemaining = new Date(input.endsAt).getTime() - now;
  if (msRemaining < BID_RETRACTION_CLOSE_WINDOW_MS) {
    const bidAgeMs = now - new Date(input.bidCreatedAt).getTime();
    if (bidAgeMs > BID_RETRACTION_RECENT_BID_MS) {
      return 'window_closed';
    }
  }
  return 'allowed';
}

export type LiveBidRow = {
  id: number;
  bidderId: string;
  amountGbp: number;
  /** Armed ceiling carried on the row (NULL for plain bids). */
  maxBidGbp: number | null;
};

/**
 * Increment used to re-resolve the price after a retraction. The surviving
 * runner-up is the price competition the leader must beat, so its amount
 * selects the increment tier. The previous auction-wide standing price can
 * be in a tier reached only because of the bidder who just left.
 */
export function resolvePostRetractionIncrementGbp(input: {
  rows: LiveBidRow[];
  sellerMinIncrementGbp: number | null | undefined;
  fallbackCurrentBidGbp: number;
}): number {
  const [top] = input.rows;
  const runnerUp = top
    ? input.rows.find((row) => row.bidderId !== top.bidderId)
    : null;
  return resolveEffectiveBidIncrementGbp({
    currentBidGbp: runnerUp?.amountGbp ?? input.fallbackCurrentBidGbp,
    sellerMinIncrementGbp: input.sellerMinIncrementGbp,
  });
}

export type PostRetractionResolution = {
  /** Top remaining live row's bidder — NULL when no live bids remain. */
  leadingBidderId: string | null;
  /** Top remaining live row's id — NULL when no live bids remain. */
  leadingBidId: number | null;
  /** Re-resolved second price for auctions.current_bid_gbp. */
  currentBidGbp: number;
};

/**
 * Re-resolve the leader and second price after a bidder's rows were
 * retracted. `rows` must be the remaining NON-retracted ledger rows in
 * leader order (amount DESC, id DESC — the unified winner rule).
 *
 * Price rule: the second-price anchor is the top live row owned by a
 * DIFFERENT bidder — the leader pays one increment over that amount,
 * capped by the top row's armed ceiling (COALESCE(max_bid_gbp,
 * amount_gbp)). Rows the leader owns below their top are their own
 * proxy ladder, never competition: a same-bidder "runner-up" must not
 * pull the leader's price down. When every remaining row belongs to the
 * leader they lead at their top row's amount — a live binding
 * commitment the settlement sweep crowns verbatim. No remaining rows
 * falls back to the starting bid.
 */
export function resolvePostRetractionResolution(input: {
  rows: LiveBidRow[];
  /** auctions.min_increment_gbp — resolved max(increment, 0.01). */
  incrementGbp: number;
  /** auctions.starting_bid_gbp — the price floor when no bids remain. */
  startingBidGbp: number;
}): PostRetractionResolution {
  const increment = roundTo(Math.max(input.incrementGbp, 0.01), 2);
  const [top] = input.rows;

  if (!top) {
    return {
      leadingBidderId: null,
      leadingBidId: null,
      currentBidGbp: roundTo(input.startingBidGbp, 2),
    };
  }

  // Second-price anchor: the highest live row of a DIFFERENT bidder.
  // Same-bidder rows below the top are the leader's own ladder (earlier
  // bids plus auto defence/advance rows) — dedupe by bidder so a
  // retracted rival can never leave the leader bidding against
  // themselves down to their own older row.
  const runnerUp = input.rows.find((row) => row.bidderId !== top.bidderId);

  if (!runnerUp) {
    // One bidder left standing — they lead at their top row's amount.
    // Never drop below it: the settlement sweep crowns the top live
    // ledger row, so publishing less would charge the winner more than
    // the price they were shown.
    return {
      leadingBidderId: top.bidderId,
      leadingBidId: top.id,
      currentBidGbp: roundTo(top.amountGbp, 2),
    };
  }

  const topCeiling = top.maxBidGbp ?? top.amountGbp;
  return {
    leadingBidderId: top.bidderId,
    leadingBidId: top.id,
    currentBidGbp: roundTo(
      Math.min(topCeiling, roundTo(runnerUp.amountGbp + increment, 2)),
      2,
    ),
  };
}
