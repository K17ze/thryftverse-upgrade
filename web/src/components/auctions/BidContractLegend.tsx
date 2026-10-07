'use client';

/**
 * BidContractLegend — the published bid contract in one place: clock
 * mode, next valid bid, the max-bid promise, the tie rule, the
 * extension budget and the retraction path. Every number is read from
 * the resolved close policy (auctionTiming) or the lot engine's real
 * constants — nothing is stated that the backend doesn't enforce, and
 * a value that isn't knowable in context simply omits its line.
 *
 * Grammar: a flat definition list — hairline-separated, text-meta terms
 * over text-caption details, no card chrome, no icon row. `onMedia`
 * swaps the token set for the scrim overlay (live lot dock).
 */

import type { AuctionViewModel } from '@/lib/contracts/auction';
import { BID_INCREMENT_RATE } from '@/lib/contracts/auction';
import type { LiveLot } from '@/lib/api/services/live';
import { DATA_MODE } from '@/lib/api/client';
import {
  extensionsExhausted,
  formatExtensionStep,
  formatWindowWords,
  resolveClosePolicy,
} from '@/components/auctions/auctionTiming';
import { formatPrice } from '@/lib/utils/format';

const LIVE = DATA_MODE === 'live';
const INCREMENT_PCT = Math.round(BID_INCREMENT_RATE * 100);

/** The lot engine's fixed anti-snipe policy — not per-show configurable
 *  (backend/api/src/routes/liveLotEngine.ts:126–128): a bid inside the
 *  final 30s pushes closes_at out 30s, at most 5 times. */
const LOT_SNIPE_WINDOW_S = 30;
const LOT_SNIPE_STEP_S = 30;
const LOT_MAX_EXTENSIONS = 5;

export interface BidContractRow {
  term: string;
  detail: string;
}

/**
 * The static-auction contract. `minimum` is the same next-valid-bid the
 * composer holds (BidPanel's `minNextBid`) — passed in, not recomputed,
 * so the legend can never drift from the form it documents.
 */
export function auctionContractRows(
  auction: AuctionViewModel,
  minimum: number | null | undefined,
): BidContractRow[] {
  const policy = resolveClosePolicy(auction);
  const rows: BidContractRow[] = [];

  // Next valid bid — the wire's minimumNextBid wins when the serve
  // reported it; the locally derived floor is the +5% rule, stated as
  // such rather than as a bare number.
  if (auction.lifecycle === 'upcoming') {
    rows.push({ term: 'First bid', detail: `Opens at ${formatPrice(auction.startingBid)}` });
    // Pre-bid contract — absentee commitments are real bids held until
    // go-live: they fold into the book in the order placed (earliest
    // wins equal maxes), can be withdrawn any time before the start,
    // and only the bidder ever sees an amount.
    rows.push({
      term: 'Pre-bids',
      detail:
        (auction.preBidCount ?? 0) > 0
          ? `${auction.preBidCount} waiting — they enter the book in order when bidding opens; withdraw yours any time before then.`
          : 'Bid ahead of the opening — it enters the book when bidding starts; withdraw any time before then.',
    });
  } else if (auction.lifecycle === 'live' && typeof minimum === 'number' && minimum > 0) {
    rows.push({
      term: 'Next bid',
      detail:
        auction.minimumNextBid != null
          ? `${formatPrice(minimum)} minimum`
          : `${formatPrice(minimum)} minimum — the current bid plus ${INCREMENT_PCT}%`,
    });
  }

  // Clock mode — per-auction policy: 'fixed' is the hard close,
  // extends/default carry the real window and step.
  rows.push({
    term: 'Clock',
    detail:
      policy.mode === 'fixed'
        ? 'Ends exactly on time — bids can’t extend the close.'
        : extensionsExhausted(policy)
          ? 'The extension limit is reached — this auction ends on time.'
          : `A bid in the last ${formatWindowWords(policy.windowMs)} adds ${formatExtensionStep(policy.extensionMs)} to the close.`,
  });

  // Extension budget — used/max where the count is reported; the cap
  // alone (platform default or wire) when it isn't. A fixed close has
  // no budget to publish — the clock line already says so.
  if (policy.mode !== 'fixed' && policy.maxExtensions != null) {
    rows.push({
      term: 'Extensions',
      detail:
        policy.extensionsUsed != null
          ? `${policy.extensionsUsed} of ${policy.maxExtensions} used`
          : `Up to ${policy.maxExtensions} per auction`,
    });
  }

  // Max-bid promise — proxy defence is only real where the second-price
  // resolver runs (live); the fixture records the declared ceiling but
  // never auto-fires it, so the wording stays honest per mode. The max
  // is private in both — the bid ledger never emits it.
  rows.push({
    term: 'Max bid',
    detail: LIVE
      ? 'Optional — we bid the minimum needed to keep you ahead, never above your max. Only you can see it.'
      : 'Optional — the most you’d pay. This demo doesn’t place automatic bids; only you can see it.',
  });

  // Tie-break — the incumbent defends on equal ceilings, so the earlier
  // max wins (resolveProxyBidPlan: a challenger ceiling must beat, not
  // match, the armed one).
  rows.push({ term: 'Ties', detail: 'Equal max bids — the earlier one leads.' });

  // Retraction — the genuine-reason path exists (wrong amount, changed
  // description, unreachable seller); bids are otherwise binding.
  rows.push({
    term: 'Retraction',
    detail: 'Bids are binding — retract only for a genuine reason.',
  });

  return rows;
}

/**
 * The live-lot contract — the engine's published rules for the lot on
 * the table. `nextBidAmount` is the dock's own `nextBid(lot)` result —
 * the figure on the bid button, never a re-derivation.
 */
export function liveLotContractRows(
  lot: LiveLot,
  nextBidAmount: number,
): BidContractRow[] {
  const rows: BidContractRow[] = [];
  const timed = lot.closesAt != null;

  rows.push({
    term: 'Clock',
    detail: timed
      ? `A bid in the last ${LOT_SNIPE_WINDOW_S} seconds adds ${LOT_SNIPE_STEP_S} seconds to the close.`
      : 'No auto-close — the host ends this lot by hand.',
  });

  // The engine's extension budget — a fixed cap, always knowable.
  if (timed) {
    rows.push({
      term: 'Extensions',
      detail:
        lot.extensionCount >= LOT_MAX_EXTENSIONS
          ? `${lot.extensionCount} of ${LOT_MAX_EXTENSIONS} used — limit reached`
          : `${lot.extensionCount} of ${LOT_MAX_EXTENSIONS} used`,
    });
  }

  rows.push({
    term: 'Next bid',
    detail:
      lot.minIncrement > 0
        ? `${formatPrice(nextBidAmount)} minimum — high bid plus the ${formatPrice(lot.minIncrement)} increment`
        : `${formatPrice(nextBidAmount)} minimum`,
  });

  // Max bid — the lot engine's real proxy path (migration 358): an
  // armed ceiling defends at one increment over each challenger, capped
  // at the max. Equal ceilings resolve to the earlier armed max — the
  // challenger must beat, not match.
  rows.push({
    term: 'Max bid',
    detail:
      'Optional — we bid the minimum needed to keep you ahead, never above your max. Only you can see it.',
  });

  // Live lots accept no retraction — bids here are simply binding once
  // accepted.
  rows.push({ term: 'Bids', detail: 'Binding once accepted.' });

  return rows;
}

export function BidContractLegend({
  rows,
  onMedia = false,
  className = '',
}: {
  rows: BidContractRow[];
  /** Scrim-overlay token set — for the live lot dock over video. */
  onMedia?: boolean;
  className?: string;
}) {
  if (rows.length === 0) return null;
  const termTone = onMedia ? 'text-scrim-text-secondary' : 'text-text-muted';
  const detailTone = onMedia ? 'text-scrim-text-secondary' : 'text-text-secondary';
  return (
    <dl aria-label="How bidding works" className={`flex flex-col gap-1 ${className}`}>
      {rows.map((row) => (
        <div key={row.term} className="flex items-baseline gap-3">
          <dt className={`w-20 shrink-0 text-meta ${termTone}`}>{row.term}</dt>
          <dd className={`tnum min-w-0 flex-1 text-caption ${detailTone}`}>{row.detail}</dd>
        </div>
      ))}
    </dl>
  );
}
