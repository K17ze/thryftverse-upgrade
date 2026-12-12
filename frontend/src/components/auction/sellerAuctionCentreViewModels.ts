import { resolveAuctionTiming, type AuctionEffectiveState } from '../../hooks/useServerClock';
import { resolveUrgency, type AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { ThemeColors } from '../../theme/ThemeContext';
import {
  type MarketAuction } from '../../services/marketApi';
import { sellerAuctionBucket, type SellerAuctionBucket } from '../../utils/sellerAuctionState';

export type SellerTab = SellerAuctionBucket;

/**
 * Flattened list item model.
 *
 * The original SectionList rendered a single section per active tab, with the
 * tab rail as a sticky section header. FlashList has no native concept of
 * sections, so the section is materialised as a discriminated header item
 * followed by its row items in a flat `data` array.
 */
export type SectionHeaderItem = { type: 'header'; sectionTitle: SellerTab };
export type SectionRowItem = { type: 'item' } & AuctionHomeItem;
export type SectionEmptyItem = { type: 'empty' };
export type FlatListItem = SectionHeaderItem | SectionRowItem | SectionEmptyItem;

export function toViewModel(api: MarketAuction): AuctionHomeItem {
  return {
    id: api.id,
    listingId: api.listingId,
    sellerId: api.seller.id,
    sellerUsername: api.seller.username,
    sellerDisplayName: api.seller.displayName,
    sellerAvatarUrl: api.seller.avatarUrl,
    title: api.title,
    imageUrl: api.imageUrl ?? '',
    brand: api.brand,
    startsAt: api.startsAt,
    endsAt: api.endsAt,
    startingBidGbp: api.startingBidGbp,
    currentBidGbp: api.currentBidGbp,
    minimumNextBidGbp: api.minimumNextBidGbp,
    bidCount: api.bidCount,
    buyNowPriceGbp: api.buyNowPriceGbp,
    reservePriceGbp: api.reservePriceGbp ?? null,
    viewerState: api.viewerState,
    isWatched: api.isWatched,
    winnerBidderId: api.winnerBidderId ?? null,
    cancelledAt: api.cancelledAt ?? null,
    settledAt: api.settledAt ?? null,
    lifecycle: api.lifecycle,
    terminalReason: api.terminalReason };
}

export interface SellerStats {
  total: number;
  pending: number;
  live: number;
  scheduled: number;
  sold: number;
  unsold: number;
  cancelled: number;
  totalBids: number;
  highestBid: number;
}

/** The four fields a classification needs, taken from the row itself. */
function classificationOf(item: AuctionHomeItem, effectiveState: AuctionEffectiveState) {
  return {
    effectiveState,
    bidCount: item.bidCount,
    winnerBidderId: item.winnerBidderId,
    terminalReason: item.terminalReason,
  };
}

export function computeStats(items: AuctionHomeItem[], clockMs: number): SellerStats {
  let pending = 0, live = 0, scheduled = 0, sold = 0, unsold = 0, cancelled = 0, totalBids = 0, highestBid = 0;
  for (const item of items) {
    const timing = resolveAuctionTiming(item, clockMs);
    const bucket = sellerAuctionBucket(classificationOf(item, timing.effectiveState));
    if (bucket === 'live') live++;
    else if (bucket === 'scheduled') scheduled++;
    else if (bucket === 'cancelled') cancelled++;
    else if (bucket === 'sold') sold++;
    else if (bucket === 'unsold') unsold++;
    else pending++;
    totalBids += item.bidCount;
    if (item.currentBidGbp > highestBid) highestBid = item.currentBidGbp;
  }
  return { total: items.length, pending, live, scheduled, sold, unsold, cancelled, totalBids, highestBid };
}

// ── Terminal reason mapping — never expose raw backend enums ──
/* Named copy gap. These are the seller-facing reasons a cancellation happened, and the auction
 * catalogue has no entries for them: `presentation.state.cancelled` says that a lot was cancelled,
 * not who cancelled it or why. Authoring six reason sentences is a copy decision for the
 * translation pass, so the strings stay here, named, rather than being invented here and frozen
 * into one language. */
const TERMINAL_REASON_MAP: Record<string, string> = {
  seller_cancelled: 'Cancelled by seller',
  policy_violation: 'Cancelled after review',
  payment_failure: 'Payment was not completed',
  admin_cancelled: 'Cancelled after review',
  duplicate_listing: 'Cancelled after review',
  prohibited_item: 'Cancelled after review' };

function mapTerminalReason(reason: string | null): string {
  if (!reason) return 'Cancelled';
  return TERMINAL_REASON_MAP[reason] ?? 'Cancelled';
}

// ── State-specific presentation config ──
export interface StatePresentation {
  /** Which tab this row belongs in. The row needs it to decide what to print, and it must read
   *  the classification, not the word it is printed with. */
  bucket: SellerAuctionBucket;
  stateLabel: string;
  stateColor: string;
  /** Leading operational line — the most important fact for this state */
  leadingLabel: string | null;
  leadingColor: string;
  /** One truthful next action */
  actionLabel: string;
  /** Whether to show the live signal dot on the image */
  showLiveDot: boolean;
  /** Whether to use danger colour for state text (genuine final urgency only) */
  useDangerState: boolean;
}

/**
 * What one row of the seller's own ledger says about one lot.
 *
 * The branch is the bucket, because the bucket is the answer to "what is this lot to me right
 * now", and it is now computed once, from the shared commercial fact. Before, this function
 * re-derived cancellation from a timestamp and the running phases from state names alongside a
 * separately computed bucket, so a row could be classified one way by the tab it appeared in and
 * presented another way by its own row.
 *
 * The words here are still baked English: they are the seller's operational vocabulary — Pending,
 * Unsold, "Result awaiting confirmation", "Cancelled after review" — and the auction catalogue has
 * no entries for those claims yet. Naming them is a copy decision for the translation pass, not
 * something to invent here; the shared entries that do exist (`presentation.state.*`,
 * `presentation.misc.sold`) are deliberately not stretched to cover words they do not mean.
 */
export function resolveStatePresentation(
  item: AuctionHomeItem,
  timing: ReturnType<typeof resolveAuctionTiming>,
  urgency: ReturnType<typeof resolveUrgency>,
  timeLabel: string,
  colors: ThemeColors,
): StatePresentation {
  const bucket = sellerAuctionBucket(classificationOf(item, timing.effectiveState));

  if (bucket === 'cancelled') {
    return {
      bucket,
      stateLabel: 'Cancelled',
      stateColor: colors.textMuted,
      leadingLabel: mapTerminalReason(item.terminalReason),
      leadingColor: colors.textMuted,
      actionLabel: 'View details',
      showLiveDot: false,
      useDangerState: false };
  }
  if (bucket === 'pending') {
    return {
      bucket,
      stateLabel: 'Pending', stateColor: colors.textSecondary,
      /* Three different waits, three different sentences: the buyer has not paid, an offer is
       * open on the lot, or the outcome has simply not been confirmed yet. */
      leadingLabel: timing.effectiveState === 'awaiting_payment' ? 'Awaiting payment'
        : timing.effectiveState === 'second_chance_offered' ? 'Second chance offered' : 'Result awaiting confirmation',
      leadingColor: colors.textSecondary, actionLabel: 'Review result',
      showLiveDot: false, useDangerState: false,
    };
  }
  if (bucket === 'sold') {
    return {
      bucket,
      stateLabel: 'Sold',
      stateColor: colors.successText,
      /* No leading label. The state row under the title already states the sale, and a sold row that
         repeats it as "Sold · 7 bids" says one word twice in one row. The tally belongs in the
         metadata line with every other bucket's. */
      leadingLabel: null,
      leadingColor: colors.textSecondary,
      actionLabel: 'View sale',
      showLiveDot: false,
      useDangerState: false };
  }
  if (bucket === 'unsold') {
    return {
      bucket,
      stateLabel: 'Unsold',
      stateColor: colors.textMuted,
      /* The reason the lot did not complete, where there is a reason to name. A lot nobody bid on has
       * no separate reason — "no bids" IS the outcome — and the row's value column now states it from
       * the shipped entry (`presentation.price.noBids`), the same one its accessibility label and every
       * buyer-facing card use. Restating it here as a second hand-written sentence put one fact on the
       * page twice, in two wordings, one of them English-only. */
      leadingLabel: timing.effectiveState === 'reserve_not_met' ? 'Reserve not met' : timing.effectiveState === 'payment_expired' ? 'Payment expired' : null,
      leadingColor: colors.textMuted,
      actionLabel: 'Review result',
      showLiveDot: false,
      useDangerState: false };
  }
  if (bucket === 'live') {
    const finalUrgency = urgency === 'finalMinutes';
    return {
      bucket,
      stateLabel: finalUrgency ? 'Ending' : 'Live',
      stateColor: finalUrgency ? colors.dangerText : colors.textPrimary,
      leadingLabel: timeLabel,
      leadingColor: finalUrgency ? colors.dangerText : colors.textSecondary,
      actionLabel: 'View bids',
      showLiveDot: true,
      useDangerState: finalUrgency };
  }
  if (bucket === 'scheduled') {
    return {
      bucket,
      stateLabel: 'Scheduled',
      stateColor: colors.textSecondary,
      leadingLabel: timeLabel,
      leadingColor: colors.textSecondary,
      actionLabel: 'View schedule',
      showLiveDot: false,
      useDangerState: false };
  }
  return {
    bucket,
    stateLabel: 'Ended',
    stateColor: colors.textMuted,
    leadingLabel: timeLabel,
    leadingColor: colors.textMuted,
    actionLabel: 'Review result',
    showLiveDot: false,
    useDangerState: false };
}

export function buildSellerTabs(stats: SellerStats): { key: SellerTab; label: string; count: number }[] {
  return [
    { key: 'scheduled', label: 'Scheduled', count: stats.scheduled },
    { key: 'live', label: 'Live', count: stats.live },
    { key: 'pending', label: 'Pending', count: stats.pending },
    { key: 'sold', label: 'Sold', count: stats.sold },
    { key: 'unsold', label: 'Unsold', count: stats.unsold },
    { key: 'cancelled', label: 'Cancelled', count: stats.cancelled },
  ];
}
