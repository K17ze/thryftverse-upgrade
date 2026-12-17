import {
  resolveAuctionTiming,
  formatCountdown,
  type AuctionEffectiveState,
} from '../hooks/useServerClock';
import { formatFinalMinutesCountdown, type AuctionViewerState } from './auctionHomeLogic';
import { formatDeadlineDateTime } from './dateFormat';
import type { AuctionDetail, AuctionFulfilmentSummary } from '../services/marketApi';
import type { ListingMediaDerivative } from '../contracts/listingMedia';
import { DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import type { useFormattedPrice } from '../hooks/useFormattedPrice';
import { namespaceT } from '../i18n/i18n';
import {
  AUCTION_PRICE_LABEL_KEYS,
  isAuctionBiddingOpen,
  isAuctionPostAuctionStatus,
  isAuctionPreBidOpen,
  resolveAuctionPriceStanding,
  resolveAuctionUrgencyBand,
  type AuctionPriceStanding,
  type AuctionUrgencyBand,
} from '../../../packages/domain/auctionStatus';
import {
  resolveAuctionDeadlineUnavailableCopy,
  resolveAuctionTimeLeftCopy,
} from './auctionCopyResolution';
const VIEWER_STATE_A11Y_KEYS: Record<string, string> = {
  watching: 'auction.presentation.a11y.viewer.watching',
  leading: 'auction.presentation.a11y.viewer.leading',
  outbid: 'auction.presentation.a11y.viewer.outbid',
  won: 'auction.presentation.a11y.viewer.won',
  lost: 'auction.presentation.a11y.viewer.lost',
  seller: 'auction.presentation.a11y.viewer.seller',
};

const FULFILMENT_STATUS_KEYS: Record<string, string> = {
  not_started: 'auction.presentation.misc.fulfilmentStatus.notStarted',
  awaiting_seller: 'auction.presentation.misc.fulfilmentStatus.awaitingSeller',
  awaiting_buyer: 'auction.presentation.misc.fulfilmentStatus.awaitingBuyer',
  ready_to_ship: 'auction.presentation.misc.fulfilmentStatus.readyToShip',
  shipped: 'auction.presentation.misc.fulfilmentStatus.shipped',
  delivered: 'auction.presentation.misc.fulfilmentStatus.delivered',
  completed: 'auction.presentation.misc.fulfilmentStatus.completed',
  cancelled: 'auction.presentation.misc.fulfilmentStatus.cancelled',
};

function fulfilmentStatusLabel(status: string, t: (key: string) => string): string {
  const key = FULFILMENT_STATUS_KEYS[status];
  return key ? t(key) : status.replace(/_/g, ' ');
}

const MEDIA_TYPE_A11Y_KEYS: Record<string, string> = {
  image: 'auction.presentation.a11y.mediaType.image',
  video: 'auction.presentation.a11y.mediaType.video',
};

function mediaTypeA11yLabel(type: string, t: (key: string) => string): string {
  const key = MEDIA_TYPE_A11Y_KEYS[type];
  return key ? t(key) : type;
}

// ── Detail-level auction input (richer than AuctionHomeItem) ──

export interface AuctionDetailInput {
  id: string;
  listingId: string;
  sellerId: string;
  title: string;
  imageUrl: string | null;
  brand: string | null;
  category: string | null;
  conditionLabel: string | null;
  description: string | null;
  startsAt: string;
  endsAt: string;
  startingBidGbp: number;
  currentBidGbp: number;
  minimumNextBidGbp: number;
  buyNowPriceGbp: number | null;
  reservePriceGbp: number | null;
  bidCount: number;
  /** Ever-bid flag — true once ANY bid row ever existed (retracted
   * included); buy-now is dead from then on, even when a retraction
   * returns bidCount to zero. */
  buyNowWithdrawn?: boolean | null;
  /** Pending absentee commitments on a scheduled lot — the public
   * count only; amounts are private until the go-live fold. */
  preBidCount?: number;
  /** The viewer's own pending pre-bid — bidder-only projection; the
   * wire never serves another bidder's amount. */
  viewerPreBid?: {
    id: number;
    amountGbp: number;
    maxBidGbp: number | null;
    createdAt: string;
  } | null;
  viewerState: AuctionViewerState;
  isWatched: boolean;
  cancelledAt: string | null;
  settledAt: string | null;
  paidAt: string | null;
  paymentDeadlineAt: string | null;
  secondChanceOfferedTo: string | null;
  cancelledBy: string | null;
  cancelledReason: string | null;
  antiSniping: {
    enabled: boolean;
    extensionSeconds: number;
    maxExtensions: number;
    windowSeconds: number;
  } | null;
  /** Times the close has been extended by anti-sniping bids — pairs with
   *  antiSniping.maxExtensions to know when the cap is spent. */
  extensionCount?: number | null;
  /** Whether the lot has a winner — the public fact. `winnerBidderId` is
   *  the entitled identity (raw for the winner/seller, null for everyone
   *  else), so winner-dependent readings must read this flag. */
  hasWinner?: boolean | null;
  winnerBidderId: string | null;
  auctionSequence?: number;
  lifecycle: string;
  terminalReason: string | null;
  /**
   * Backend-backed terminal fulfilment summary (spec 02_AUCTION §8).
   * Carries authoritative payment/fulfilment status so the resolver can
   * distinguish "ended + winner + unpaid" from "ended + paid + unsettled"
   * without fabricating a `Settled` state. Null when the auction is not
   * terminal or fulfilment data is not yet available.
   */
  fulfilment?: AuctionFulfilmentSummary | null;
}

// ── CTA action types ──

export type PrimaryAction =
  | { type: 'placeBid'; label: string }
  | { type: 'increaseBid'; label: string }
  | { type: 'bidAgain'; label: string }
  | { type: 'placePreBid'; label: string }
  | { type: 'watchAuction'; label: string }
  | { type: 'viewResult'; label: string }
  | { type: 'viewSimilar'; label: string }
  | { type: 'viewPerformance'; label: string }
  | { type: 'viewOutcome'; label: string }
  | { type: 'payNow'; label: string }
  | { type: 'acceptSecondChance'; label: string }
  | { type: 'relist'; label: string }
  | { type: 'acceptHighestBid'; label: string }
  | { type: 'none'; label: string };

export type SecondaryAction =
  | { type: 'buyNow'; label: string; priceGbp: number }
  | { type: 'watchingToggle'; label: string }
  | { type: 'share'; label: string }
  | { type: 'viewResult'; label: string }
  | { type: 'viewOutcome'; label: string }
  | { type: 'viewSimilar'; label: string }
  | { type: 'declineSecondChance'; label: string }
  | { type: 'none'; label: string };

export type ForbiddenAction =
  | 'placeBid'
  | 'buyNow'
  | 'edit'
  | 'cancel'
  | 'relist'
  | 'none';

// ── State-action resolver: maps (effectiveState, viewerState) → actions ──

export interface StateActionConfig {
  primary: PrimaryAction;
  secondary: SecondaryAction;
  forbidden: ForbiddenAction[];
  viewerMessage: string | null;
  viewerTreatment: 'calm' | 'warning' | 'restrained' | 'result' | 'subdued' | 'seller' | 'none';
}

// ── Unified AuctionPresentationState view model (audit 08 P0) ──
// A single canonical type that maps (effectiveState × viewerState) to the
// complete UI presentation: state label, color key, viewer message, primary
// and secondary CTAs, dock treatment, urgency level, and accessibility hint.
// This consolidates resolveStateAction + resolveViewerContextMessage +
// resolveViewerStatePresentation into one view model so the detail screen,
// home cards, and seller centre all derive from the same source of truth.

export type AuctionPresentationLabel =
  | 'Scheduled'
  | 'Live'
  | 'Ending'
  | 'Won'
  | 'Lost'
  | 'No sale'
  | 'Cancelled'
  | 'Settled'
  | 'Awaiting payment'
  | 'Payment expired'
  | 'Second chance'
  | 'Reserve not met'
  | 'Settlement pending'
  | 'Watching'
  | 'Leading'
  | 'Outbid'
  | 'Your auction';

export type AuctionPresentationColorKey =
  | 'brand'
  | 'success'
  | 'danger'
  | 'warning'
  | 'textPrimary'
  | 'textSecondary'
  | 'textMuted';

export type AuctionUrgencyLevel = 'none' | 'restrained' | 'elevated' | 'final';

export interface AuctionPresentationState {
  /** Human-readable lifecycle label (e.g. "Live", "Ending", "Won") */
  stateLabel: string;
  /** Semantic color key for the state label and dock accent */
  colorKey: AuctionPresentationColorKey;
  /** Viewer-specific context message (null when not applicable) */
  viewerMessage: string | null;
  /** Treatment style for the viewer context banner */
  viewerTreatment: 'calm' | 'warning' | 'restrained' | 'result' | 'subdued' | 'seller' | 'none';
  /** Primary CTA derived from state */
  primaryAction: PrimaryAction;
  /** Secondary CTA derived from state */
  secondaryAction: SecondaryAction;
  /** Forbidden actions for this state */
  forbidden: ForbiddenAction[];
  /** Urgency level for motion/color restraint (audit: "semantic urgency, not more drama") */
  urgency: AuctionUrgencyLevel;
  /** Whether a live indicator dot should pulse */
  showLiveIndicator: boolean;
  /** Accessibility hint summarising the state for screen readers */
  accessibilityHint: string;
}

/**
 * Resolve the complete presentation state for an auction.
 * This is the canonical view model — the detail screen, home cards, and
 * seller centre should all derive their UI from this single function.
 */

// ── Terminal sale-state helpers (audit P0.5) ──
// `ended` (auction closed) is not the same as `settled` (authoritative
// backend settlement). These helpers derive the truthful sale state from
// the backend-backed fulfilment contract so the resolver never labels an
// ended auction as `Settled` before settlement is actually proven.

/** A valid winner exists when the backend recorded a winner and bids.
 *  Reads the hasWinner fact — the raw id is served only to the winner and
 *  the seller, and this reading is viewer-independent. */
function hasValidWinner(auction: AuctionDetailInput): boolean {
  return (auction.hasWinner ?? auction.winnerBidderId != null) && auction.bidCount > 0;
}

/** Payment has been confirmed by the backend fulfilment contract. */
function isPaymentConfirmed(auction: AuctionDetailInput): boolean {
  return auction.fulfilment?.paymentStatus === 'paid';
}

export function resolveAuctionPresentationState(
  effectiveState: AuctionEffectiveState,
  viewerState: AuctionViewerState,
  auction: AuctionDetailInput,
  countdownStage: 'upcoming' | 'plenty' | 'moderate' | 'urgent' | 'final' | 'ended' = 'plenty',
): AuctionPresentationState {
  const t = namespaceT('commerce');
  const actionConfig = resolveStateAction(effectiveState, viewerState, auction);
  const isFinalMinutes = countdownStage === 'final';
  const isSeller = viewerState === 'seller';

  // ── Cancelled ──
  if (effectiveState === 'cancelled') {
    return {
      stateLabel: t('auction.presentation.state.cancelled'),
      colorKey: 'textMuted',
      viewerMessage: actionConfig.viewerMessage,
      viewerTreatment: 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: t('auction.presentation.hint.cancelled'),
    };
  }

  // ── Settled ──
  if (effectiveState === 'settled') {
    if (viewerState === 'won') {
      return {
        stateLabel: t('auction.presentation.state.settled'),
        colorKey: 'success',
        viewerMessage: t('auction.presentation.msg.won'),
        viewerTreatment: 'result',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.settledResult'),
      };
    }
    if (isSeller) {
      return {
        stateLabel: t('auction.presentation.state.settled'),
        colorKey: 'brand',
        viewerMessage: t('auction.presentation.msg.sellerOwn'),
        viewerTreatment: 'seller',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.settledOutcome'),
      };
    }
    return {
      stateLabel: t('auction.presentation.state.settled'),
      colorKey: 'textMuted',
      viewerMessage: null,
      viewerTreatment: 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: t('auction.presentation.hint.settled'),
    };
  }

  // ── Ended ──
  // Auction closed but NOT authoritatively settled. Split the sale state
  // using the backend-backed fulfilment contract so `Settled` is reserved
  // for the authoritative `settled` effectiveState (audit P0.5):
  //   ended + winner + unpaid   -> Won / Awaiting payment
  //   ended + paid + unsettled  -> Settlement pending
  //   ended + no valid winner   -> No sale
  if (effectiveState === 'ended') {
    const hasWinner = hasValidWinner(auction);
    const paid = isPaymentConfirmed(auction);

    if (viewerState === 'won') {
      return {
        stateLabel: t('auction.presentation.state.won'),
        colorKey: 'success',
        viewerMessage: paid
          ? t('auction.presentation.msg.paidPending')
          : t('auction.presentation.msg.wonAwaiting'),
        viewerTreatment: 'result',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: paid
          ? t('auction.presentation.msg.paidPendingResult')
          : t('auction.presentation.msg.wonPayResult'),
      };
    }
    if (viewerState === 'lost') {
      return {
        stateLabel: t('auction.presentation.state.lost'),
        colorKey: 'textMuted',
        viewerMessage: t('auction.presentation.msg.lost'),
        viewerTreatment: 'subdued',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.lostSimilar'),
      };
    }
    if (isSeller) {
      if (!hasWinner) {
        return {
          stateLabel: t('auction.presentation.state.noSale'),
          colorKey: 'textMuted',
          viewerMessage: t('auction.presentation.msg.noBids'),
          viewerTreatment: 'seller',
          primaryAction: actionConfig.primary,
          secondaryAction: actionConfig.secondary,
          forbidden: actionConfig.forbidden,
          urgency: 'none',
          showLiveIndicator: false,
          accessibilityHint: t('auction.presentation.hint.noBidsReview'),
        };
      }
      return {
        stateLabel: paid ? t('auction.presentation.state.settlementPending') : t('auction.presentation.state.awaitingPayment'),
        colorKey: paid ? 'brand' : 'warning',
        viewerMessage: paid
          ? t('auction.presentation.msg.paidPending')
          : t('auction.presentation.msg.sellerAwaiting'),
        viewerTreatment: 'seller',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: paid
          ? t('auction.presentation.msg.paidPendingOutcome')
          : t('auction.presentation.msg.soldAwaitingOutcome'),
      };
    }
    // watching or not_participating
    if (!hasWinner) {
      return {
        stateLabel: t('auction.presentation.state.noSale'),
        colorKey: 'textMuted',
        viewerMessage: t('auction.presentation.msg.endedNoBids'),
        viewerTreatment: 'subdued',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.endedNoBids'),
      };
    }
    return {
      stateLabel: paid ? t('auction.presentation.state.settlementPending') : t('auction.presentation.state.awaitingPayment'),
      colorKey: 'textSecondary',
      viewerMessage: paid
        ? t('auction.presentation.msg.paidPending')
        : t('auction.presentation.msg.soldWithBidsAwaiting', { count: auction.bidCount }),
      viewerTreatment: 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: paid
        ? t('auction.presentation.msg.soldPaidPending')
        : t('auction.presentation.hint.soldAwaiting'),
    };
  }

  // ── Upcoming ──
  if (effectiveState === 'upcoming') {
    if (isSeller) {
      return {
        stateLabel: t('auction.presentation.state.scheduled'),
        colorKey: 'textSecondary',
        viewerMessage: t('auction.presentation.msg.sellerOwn'),
        viewerTreatment: 'seller',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.scheduledViewDetails'),
      };
    }
    return {
      stateLabel: t('auction.presentation.state.scheduled'),
      colorKey: 'textSecondary',
      viewerMessage: auction.viewerPreBid
        ? t('auction.presentation.msg.preBidPlaced')
        : auction.isWatched
          ? t('auction.presentation.msg.watchingUpcoming')
          : null,
      viewerTreatment: auction.viewerPreBid || auction.isWatched ? 'restrained' : 'none',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: auction.viewerPreBid
        ? t('auction.presentation.msg.preBidQueued')
        : auction.isWatched
          ? t('auction.presentation.msg.watchingManage')
          : t('auction.presentation.msg.scheduledPreBid'),
    };
  }

  // ── Reserve not met ──
  if (effectiveState === 'reserve_not_met') {
    const viewerMessage = isSeller
      ? t('auction.presentation.msg.reserveNotMetAction')
      : t('auction.presentation.state.reserveNotMet');
    return {
      stateLabel: t('auction.presentation.state.reserveNotMet'),
      colorKey: 'warning',
      viewerMessage,
      viewerTreatment: isSeller ? 'seller' : 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: isSeller
        ? t('auction.presentation.msg.reserveNotMetDetail')
        : t('auction.presentation.msg.reserveNotMetDot'),
    };
  }

  // ── Awaiting payment ──
  if (effectiveState === 'awaiting_payment') {
    // The deadline is a date in a sentence - "You won. Pay by 3 Jan, 00:00." - so it goes through the
    // library's named deadline format instead of an option list pinned to one country. Every reader who
    // wins an auction was previously shown this date the British way whatever language they were reading.
    const deadlineText = auction.paymentDeadlineAt
      ? formatDeadlineDateTime(auction.paymentDeadlineAt)
      : 'soon';
    if (viewerState === 'won') {
      return {
        stateLabel: t('auction.presentation.state.awaitingPayment'),
        colorKey: 'warning',
        viewerMessage: t('auction.presentation.hint.wonPayBy', { deadline: deadlineText }),
        viewerTreatment: 'result',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'elevated',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.wonPayBy', { deadline: deadlineText }),
      };
    }
    if (isSeller) {
      return {
        stateLabel: t('auction.presentation.state.awaitingPayment'),
        colorKey: 'warning',
        viewerMessage: t('auction.presentation.msg.awaitingBuyerPayment'),
        viewerTreatment: 'seller',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.awaitingBuyerPayment'),
      };
    }
    return {
      stateLabel: t('auction.presentation.state.awaitingPayment'),
      colorKey: 'textSecondary',
      viewerMessage: t('auction.presentation.msg.soldWithBidsAwaiting', { count: auction.bidCount }),
      viewerTreatment: 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: t('auction.presentation.hint.soldAwaiting'),
    };
  }

  // ── Payment expired ──
  if (effectiveState === 'payment_expired') {
    if (viewerState === 'outbid' || viewerState === 'lost') {
      return {
        stateLabel: t('auction.presentation.state.paymentExpired'),
        colorKey: 'warning',
        viewerMessage: t('auction.presentation.msg.secondChanceAvailable'),
        viewerTreatment: 'warning',
        primaryAction: actionConfig.primary,
        secondaryAction: actionConfig.secondary,
        forbidden: actionConfig.forbidden,
        urgency: 'none',
        showLiveIndicator: false,
        accessibilityHint: t('auction.presentation.hint.secondChance'),
      };
    }
    return {
      stateLabel: t('auction.presentation.state.paymentExpired'),
      colorKey: 'warning',
      viewerMessage: isSeller ? t('auction.presentation.state.paymentExpired') : t('auction.presentation.msg.paymentWindowClosed'),
      viewerTreatment: isSeller ? 'seller' : 'subdued',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'none',
      showLiveIndicator: false,
      accessibilityHint: t('auction.presentation.hint.paymentWindowExpired'),
    };
  }

  // ── Second chance offered ──
  if (effectiveState === 'second_chance_offered') {
    const deadlineText = auction.paymentDeadlineAt
      ? formatDeadlineDateTime(auction.paymentDeadlineAt)
      : 'soon';
    return {
      stateLabel: t('auction.presentation.state.secondChance'),
      colorKey: 'warning',
      viewerMessage: t('auction.presentation.msg.secondChanceAcceptBy', { deadline: deadlineText }),
      viewerTreatment: 'warning',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency: 'elevated',
      showLiveIndicator: false,
      accessibilityHint: t('auction.presentation.hint.secondChanceAcceptBy', { deadline: deadlineText }),
    };
  }

  // ── Live ──
  const urgency: AuctionUrgencyLevel = isFinalMinutes ? 'final' : countdownStage === 'moderate' ? 'elevated' : 'restrained';

  if (isSeller) {
    return {
      stateLabel: isFinalMinutes ? t('auction.presentation.state.ending') : t('auction.presentation.state.live'),
      colorKey: isFinalMinutes ? 'danger' : 'brand',
      viewerMessage: t('auction.presentation.msg.sellerOwn'),
      viewerTreatment: 'seller',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency,
      showLiveIndicator: true,
      accessibilityHint: t('auction.presentation.hint.auctionIsStatePerformance', { state: isFinalMinutes ? t('auction.presentation.hint.stateEndingSoon') : t('auction.presentation.hint.stateLive') }),
    };
  }

  if (viewerState === 'leading') {
    return {
      stateLabel: t('auction.presentation.state.leading'),
      colorKey: 'success',
      viewerMessage: t('auction.presentation.msg.leading'),
      viewerTreatment: 'calm',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency,
      showLiveIndicator: true,
      accessibilityHint: t('auction.presentation.hint.leading', { ending: isFinalMinutes ? t('auction.presentation.hint.endingSoon') : '' }),
    };
  }

  if (viewerState === 'outbid') {
    return {
      stateLabel: t('auction.presentation.state.outbid'),
      colorKey: 'danger',
      viewerMessage: t('auction.presentation.msg.outbid'),
      viewerTreatment: 'warning',
      primaryAction: actionConfig.primary,
      secondaryAction: actionConfig.secondary,
      forbidden: actionConfig.forbidden,
      urgency,
      showLiveIndicator: true,
      accessibilityHint: t('auction.presentation.hint.outbid', { ending: isFinalMinutes ? t('auction.presentation.hint.endingSoon') : '' }),
    };
  }

  // live — watching or not_participating
  return {
    stateLabel: isFinalMinutes ? t('auction.presentation.state.ending') : t('auction.presentation.state.live'),
    colorKey: isFinalMinutes ? 'danger' : 'textPrimary',
    viewerMessage: viewerState === 'watching' ? t('auction.presentation.msg.watching') : null,
    viewerTreatment: viewerState === 'watching' ? 'restrained' : 'none',
    primaryAction: actionConfig.primary,
    secondaryAction: actionConfig.secondary,
    forbidden: actionConfig.forbidden,
    urgency,
    showLiveIndicator: true,
    accessibilityHint: t('auction.presentation.hint.auctionStateBid', { state: isFinalMinutes ? t('auction.presentation.hint.stateEndingSoon') : t('auction.presentation.hint.stateLive') }),
  };
}

export function resolveStateAction(
  effectiveState: AuctionEffectiveState,
  viewerState: AuctionViewerState,
  auction: AuctionDetailInput,
): StateActionConfig {
  const t = namespaceT('commerce');
  // Terminal states — no bidding controls
  if (effectiveState === 'cancelled') {
    return {
      primary: { type: 'none', label: '' },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.cancelled'),
      viewerTreatment: 'subdued',
    };
  }

  if (effectiveState === 'settled') {
    if (viewerState === 'won') {
      return {
        primary: { type: 'viewResult', label: t('auction.presentation.action.viewResult') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.won'),
        viewerTreatment: 'result',
      };
    }
    if (viewerState === 'seller') {
      return {
        primary: { type: 'viewOutcome', label: t('auction.presentation.action.viewOutcome') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.sellerOwn'),
        viewerTreatment: 'seller',
      };
    }
    return {
      primary: { type: 'none', label: '' },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: null,
      viewerTreatment: 'subdued',
    };
  }

  if (effectiveState === 'ended') {
    const hasWinner = hasValidWinner(auction);
    const paid = isPaymentConfirmed(auction);
    if (viewerState === 'won') {
      return {
        primary: { type: 'viewResult', label: t('auction.presentation.action.viewResult') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: paid
          ? t('auction.presentation.msg.paidPending')
          : t('auction.presentation.msg.wonAwaiting'),
        viewerTreatment: 'result',
      };
    }
    if (viewerState === 'lost') {
      return {
        primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.lost'),
        viewerTreatment: 'subdued',
      };
    }
    if (viewerState === 'seller') {
      return {
        primary: { type: 'viewOutcome', label: t('auction.presentation.action.viewOutcome') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: !hasWinner
          ? t('auction.presentation.msg.noBids')
          : paid
            ? t('auction.presentation.msg.paidPending')
            : t('auction.presentation.msg.sellerAwaiting'),
        viewerTreatment: 'seller',
      };
    }
    // ended — watching or not_participating
    const endedMessage = !hasWinner
      ? t('auction.presentation.msg.endedNoBids')
      : paid
        ? t('auction.presentation.msg.paidPending')
        : t('auction.presentation.msg.soldWithBidsAwaiting', { count: auction.bidCount });
    if (viewerState === 'watching') {
      return {
        primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: endedMessage,
        viewerTreatment: 'subdued',
      };
    }
    // not_participating
    return {
      primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: endedMessage,
      viewerTreatment: 'subdued',
    };
  }

  // Reserve not met — seller can relist or accept
  if (effectiveState === 'reserve_not_met') {
    if (viewerState === 'seller') {
      return {
        primary: { type: 'relist', label: t('auction.presentation.action.relist') },
        secondary: { type: 'viewOutcome', label: t('auction.presentation.action.viewOutcome') },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel'],
        viewerMessage: t('auction.presentation.msg.reserveNotMetAction'),
        viewerTreatment: 'seller',
      };
    }
    return {
      primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.state.reserveNotMet'),
      viewerTreatment: 'subdued',
    };
  }

  // Awaiting payment — winner pays, seller waits
  if (effectiveState === 'awaiting_payment') {
    if (viewerState === 'won') {
      return {
        primary: { type: 'payNow', label: t('auction.presentation.action.payNow') },
        secondary: { type: 'viewResult', label: t('auction.presentation.action.viewResult') },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.wonAwaiting'),
        viewerTreatment: 'result',
      };
    }
    if (viewerState === 'seller') {
      return {
        primary: { type: 'viewOutcome', label: t('auction.presentation.action.viewOutcome') },
        secondary: { type: 'none', label: '' },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.awaitingBuyerPayment'),
        viewerTreatment: 'seller',
      };
    }
    return {
      primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.soldWithBidsAwaiting', { count: auction.bidCount }),
      viewerTreatment: 'subdued',
    };
  }

  // Payment expired — second chance may be offered
  if (effectiveState === 'payment_expired') {
    if (viewerState === 'outbid' || viewerState === 'lost') {
      return {
        primary: { type: 'acceptSecondChance', label: t('auction.presentation.action.acceptSecondChance') },
        secondary: { type: 'declineSecondChance', label: t('auction.presentation.action.decline') },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.secondChanceAvailable'),
        viewerTreatment: 'warning',
      };
    }
    return {
      primary: { type: 'viewSimilar', label: t('auction.presentation.action.viewSimilar') },
      secondary: { type: 'none', label: '' },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.paymentWindowClosed'),
      viewerTreatment: 'subdued',
    };
  }

  // Second chance offered — explicit acceptance state
  if (effectiveState === 'second_chance_offered') {
    return {
      primary: { type: 'acceptSecondChance', label: t('auction.presentation.action.acceptSecondChance') },
      secondary: { type: 'declineSecondChance', label: t('auction.presentation.action.decline') },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.secondChanceAccept'),
      viewerTreatment: 'warning',
    };
  }

  // Upcoming — no bidding yet
  if (effectiveState === 'upcoming') {
    if (viewerState === 'seller') {
      return {
        primary: { type: 'viewPerformance', label: t('auction.presentation.action.viewAuction') },
        secondary: { type: 'share', label: t('auction.presentation.action.share') },
        forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
        viewerMessage: t('auction.presentation.msg.sellerOwn'),
        viewerTreatment: 'seller',
      };
    }
    // Scheduled — genuine absentee commitment is available: the
    // pre-bid is the primary action and watching demotes to the
    // secondary slot. The label reflects the viewer's own pending row.
    return {
      primary: {
        type: 'placePreBid',
        label: auction.viewerPreBid ? t('auction.presentation.action.editPreBid') : t('auction.presentation.action.preBid'),
      },
      secondary: {
        type: 'watchingToggle',
        label: auction.isWatched ? t('auction.presentation.state.watching') : t('auction.presentation.action.notifyMe'),
      },
      forbidden: ['placeBid', 'buyNow'],
      viewerMessage: auction.viewerPreBid
        ? t('auction.presentation.msg.preBidPlaced')
        : auction.isWatched
          ? t('auction.presentation.msg.watchingNotifyLive')
          : null,
      viewerTreatment: auction.viewerPreBid || auction.isWatched ? 'restrained' : 'none',
    };
  }

  // Live — bidding active
  if (viewerState === 'seller') {
    return {
      primary: { type: 'viewPerformance', label: t('auction.presentation.action.viewPerformance') },
      secondary: { type: 'share', label: t('auction.presentation.action.share') },
      forbidden: ['placeBid', 'buyNow', 'edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.sellerOwn'),
      viewerTreatment: 'seller',
    };
  }

  // The first bid ever withdraws buy-now (the wire 409s
  // BUY_NOW_WITHDRAWN) — buyNowWithdrawn strictly covers bidCount > 0
  // since a full retraction can zero the count while the offer stays
  // dead; the count stays as the belt for serves that predate the flag.
  const buyNow = auction.buyNowPriceGbp !== null && auction.buyNowPriceGbp > 0 &&
      auction.buyNowWithdrawn !== true && auction.bidCount === 0
    ? { type: 'buyNow' as const, label: t('auction.presentation.action.buyNow'), priceGbp: auction.buyNowPriceGbp }
    : { type: 'none' as const, label: '' };

  if (viewerState === 'leading') {
    return {
      primary: { type: 'increaseBid', label: t('auction.presentation.action.increaseBid') },
      secondary: buyNow,
      forbidden: ['edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.leading'),
      viewerTreatment: 'calm',
    };
  }

  if (viewerState === 'outbid') {
    return {
      primary: { type: 'bidAgain', label: t('auction.presentation.action.bidAgain') },
      secondary: buyNow,
      forbidden: ['edit', 'cancel', 'relist'],
      viewerMessage: t('auction.presentation.msg.outbid'),
      viewerTreatment: 'warning',
    };
  }

  // live — not_participating or watching
  return {
    primary: { type: 'placeBid', label: t('auction.presentation.action.placeBid') },
    secondary: buyNow,
    forbidden: ['edit', 'cancel', 'relist'],
    viewerMessage: viewerState === 'watching' ? t('auction.presentation.msg.watching') : null,
    viewerTreatment: viewerState === 'watching' ? 'restrained' : 'none',
  };
}

// ── Buy Now availability ──

export function isBuyNowAvailable(auction: AuctionDetailInput, effectiveState: AuctionEffectiveState): boolean {
  if (effectiveState !== 'live') return false;
  if (auction.viewerState === 'seller') return false;
  // Any bid row that ever existed withdraws the offer — the flag covers
  // bidCount > 0 strictly (a full retraction can zero the count while
  // the offer stays dead); the count stays as the belt for serves that
  // predate the field.
  if (auction.buyNowWithdrawn === true || auction.bidCount > 0) return false;
  return auction.buyNowPriceGbp !== null && auction.buyNowPriceGbp > 0;
}

// ── Reserve price status ──

export type ReserveStatus = 'hidden' | 'not_met' | 'met';

export function resolveReserveStatus(auction: { reservePriceGbp: number | null; currentBidGbp: number; bidCount: number }): ReserveStatus {
  if (auction.reservePriceGbp === null || auction.reservePriceGbp <= 0) return 'hidden';
  return auction.currentBidGbp >= auction.reservePriceGbp ? 'met' : 'not_met';
}

// ── Bid rule (proxy + anti-sniping) ──

export function resolveBidRule(auction: {
  antiSniping: { enabled: boolean; extensionSeconds: number } | null;
}): string {
  const t = namespaceT('commerce');
  const isProxy = auction.antiSniping !== null && auction.antiSniping.enabled;
  if (isProxy) {
    return t('auction.presentation.misc.proxyBidding', { seconds: auction.antiSniping!.extensionSeconds });
  }
  return t('auction.presentation.misc.directBidding');
}

// ── Extended bidding (anti-sniping) presentation state ──
//
// eBay-parity three-state grammar for the live lot:
//   'none'       — silent; no extension information to surface
//   'may_extend' — anti-sniping armed AND the close sits inside the
//                  trigger window with headroom under the cap, so a bid
//                  placed now WILL push the end out
//   'extended'   — at least one committed bid already extended the
//                  close; a persistent fact about the lot, not a
//                  per-viewer claim, so any viewer may read it.
//
// The resolver never invents state: it reads only the authoritative
// extensionCount and antiSniping config the detail payload carries.
export type AuctionExtensionState = 'none' | 'may_extend' | 'extended';

export function resolveExtensionState(
  auction: {
    antiSniping: {
      enabled: boolean;
      extensionSeconds: number;
      maxExtensions: number;
      windowSeconds: number;
    } | null;
    extensionCount?: number | null;
  },
  timing: { effectiveState: AuctionEffectiveState; msToEnd: number },
): AuctionExtensionState {
  // Extension is a live-lot fact — post-end surfaces report the result,
  // not the mechanism.
  if (timing.effectiveState !== 'live') {
    return 'none';
  }
  if ((auction.extensionCount ?? 0) > 0) {
    return 'extended';
  }
  const antiSniping = auction.antiSniping;
  if (!antiSniping || !antiSniping.enabled) {
    return 'none';
  }
  const windowMs = (antiSniping.windowSeconds ?? 0) * 1000;
  const hasHeadroom = (auction.extensionCount ?? 0) < antiSniping.maxExtensions;
  const armed = antiSniping.extensionSeconds > 0 && hasHeadroom;
  if (armed && windowMs > 0 && timing.msToEnd > 0 && timing.msToEnd <= windowMs) {
    return 'may_extend';
  }
  return 'none';
}

// ── Payment deadline countdown ──

/** A payment window, read once: its copy, whether it has closed, and how close it is. The caller
 *  chooses the treatment from `urgency`; it must not read `text` to find out, because `text` is
 *  translated and a threshold written against English stops firing in every other language. */
export interface PaymentDeadlineReading {
  text: string;
  isExpired: boolean;
  urgency: AuctionUrgencyBand;
}

export function resolvePaymentDeadlineCountdown(
  deadline: string,
  nowMs: number,
): PaymentDeadlineReading {
  const t = namespaceT('commerce');
  const deadlineMs = new Date(deadline).getTime();
  const remainingMs = deadlineMs - nowMs;
  const urgency = resolveAuctionUrgencyBand(remainingMs);
  if (!Number.isFinite(deadlineMs)) return { text: resolveAuctionDeadlineUnavailableCopy(), isExpired: false, urgency: 'none' };
  /* A payment window that has passed is not a lot whose clock ran out. Two different facts, two
   * different entries — and neither is a "0m left" reading of the other. */
  if (remainingMs <= 0) return { text: t('auction.presentation.count.expired'), isExpired: true, urgency: 'none' };
  /* The same band decision the rails make. This used to cut to days only past 48 hours, so a
   * deadline 30 hours away read "30h 0m left" here while the lot's own card read "1d left". */
  const remainingCopy = resolveAuctionTimeLeftCopy(remainingMs);
  if (remainingCopy === null) return { text: resolveAuctionDeadlineUnavailableCopy(), isExpired: false, urgency: 'none' };
  return { text: remainingCopy, isExpired: false, urgency };
}

// ── Seller cannot bid ──

export function isSellerBlocked(viewerState: AuctionViewerState): boolean {
  return viewerState === 'seller';
}

// ── Action removal for terminal states ──

/**
 * Whether the detail screen may still offer a bid.
 *
 * This used to be a list of three state names the author knew, which silently left every other
 * closed state — a lot awaiting payment, one whose reserve failed, one whose payment window expired,
 * one with a second-chance offer open — offering a bid the server would refuse. It asks the shared
 * authority instead: a bid is accepted while bidding is open, a pre-bid while the lot has not
 * opened, and neither for anything else, including a lifecycle that cannot be resolved.
 */
export function areBidControlsRemoved(effectiveState: AuctionEffectiveState): boolean {
  return !isAuctionBiddingOpen(effectiveState) && !isAuctionPreBidOpen(effectiveState);
}

// ── Price standing for the detail screen ──

/**
 * Which price this lot is showing. The same authority the home rails, the seller's row and the
 * bid gates read.
 *
 * The detail screen and the rails used to decide this separately, from two different lists of
 * the states that count as over: the detail asked about all seven, the rails about three. A lot
 * closed for failing its reserve was therefore "Final bid" here and "Current bid" on the card
 * that led to it. The `DetailPriceLabel` union these two functions shared was spelled in
 * English and carried a fifth member, "Buy Now", that neither could ever produce.
 */
export function resolveDetailPriceStanding(
  auction: AuctionDetailInput,
  effectiveState: AuctionEffectiveState,
): AuctionPriceStanding {
  return resolveAuctionPriceStanding({ effectiveState, bidCount: auction.bidCount });
}

export function resolveDetailPriceLabel(
  auction: AuctionDetailInput,
  effectiveState: AuctionEffectiveState,
): string {
  const t = namespaceT('commerce');
  return t(`auction.${AUCTION_PRICE_LABEL_KEYS[resolveDetailPriceStanding(auction, effectiveState)]}`);
}

// ── Detail price amount ──

export function resolveDetailPriceAmount(auction: AuctionDetailInput): number {
  return auction.bidCount > 0 ? auction.currentBidGbp : auction.startingBidGbp;
}

// ── Countdown display with urgency-based precision ──

export type CountdownStage = 'upcoming' | 'plenty' | 'moderate' | 'urgent' | 'final' | 'ended';

export function resolveDetailCountdown(
  timing: { effectiveState: AuctionEffectiveState; msToStart: number; msToEnd: number },
  secondClockMs: number,
  minuteClockMs: number,
): { text: string; isFinalMinutes: boolean; stage: CountdownStage } {
  const t = namespaceT('commerce');
  if (timing.effectiveState === 'cancelled') return { text: t('auction.presentation.state.cancelled'), isFinalMinutes: false, stage: 'ended' };
  if (timing.effectiveState === 'settled') return { text: t('auction.presentation.state.settled'), isFinalMinutes: false, stage: 'ended' };
  if (timing.effectiveState === 'ended') return { text: t('auction.presentation.count.ended'), isFinalMinutes: false, stage: 'ended' };
  if (
    timing.effectiveState === 'reserve_not_met' ||
    timing.effectiveState === 'awaiting_payment' ||
    timing.effectiveState === 'payment_expired' ||
    timing.effectiveState === 'second_chance_offered'
  ) {
    return { text: t('auction.presentation.count.ended'), isFinalMinutes: false, stage: 'ended' };
  }
  if (timing.effectiveState === 'upcoming') {
    return { text: t('auction.dock.countdown.startsIn', { text: formatCountdown(timing.msToStart) }), isFinalMinutes: false, stage: 'upcoming' };
  }
  // live — which band this close falls in is the shared authority's answer, the same one the rails
  // read. The stage names here are this function's own vocabulary and stay unchanged; only the
  // thresholds stop being written out here.
  const band = resolveAuctionUrgencyBand(timing.msToEnd);
  if (band === 'finalMinutes') {
    return { text: formatFinalMinutesCountdown(timing.msToEnd), isFinalMinutes: true, stage: 'final' };
  }
  if (band === 'endingSoon') {
    return { text: formatCountdown(timing.msToEnd), isFinalMinutes: false, stage: 'moderate' };
  }
  return { text: formatCountdown(timing.msToEnd), isFinalMinutes: false, stage: 'plenty' };
}

// ── Lifecycle transition detection ──

export function detectLifecycleTransition(
  prevState: AuctionEffectiveState,
  nextState: AuctionEffectiveState,
): boolean {
  return prevState !== nextState;
}

// ── Viewer-specific context message ──

export interface ViewerContextMessage {
  title: string;
  subtitle: string | null;
  treatment: 'calm' | 'warning' | 'restrained' | 'result' | 'subdued' | 'seller' | 'none';
}

export function resolveViewerContextMessage(
  effectiveState: AuctionEffectiveState,
  viewerState: AuctionViewerState,
  auction: AuctionDetailInput,
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'],
): ViewerContextMessage | null {
  const t = namespaceT('commerce');
  if (viewerState === 'not_participating') return null;

  if (viewerState === 'seller') {
    return {
      title: t('auction.presentation.msg.sellerOwn'),
      subtitle: effectiveState === 'live'
        ? t('auction.dock.live.bidsSoFar', { count: auction.bidCount })
        : null,
      treatment: 'seller',
    };
  }

  if (viewerState === 'watching' && effectiveState === 'upcoming') {
    return {
      title: t('auction.presentation.msg.watching'),
      subtitle: null,
      treatment: 'restrained',
    };
  }

  if (viewerState === 'watching' && effectiveState === 'live') {
    return {
      title: t('auction.presentation.msg.watching'),
      subtitle: null,
      treatment: 'restrained',
    };
  }

  if (viewerState === 'leading') {
    return {
      title: t('auction.presentation.msg.leading'),
      subtitle: null,
      treatment: 'calm',
    };
  }

  if (viewerState === 'outbid') {
    return {
      title: t('auction.presentation.msg.outbid'),
      subtitle: t('auction.presentation.a11y.minimumNextBid', { amount: formatFromFiat(auction.minimumNextBidGbp, DEFAULT_CURRENCY_CODE) }),
      treatment: 'warning',
    };
  }

  if (viewerState === 'won') {
    return {
      title: t('auction.presentation.msg.won'),
      subtitle: null,
      treatment: 'result',
    };
  }

  if (viewerState === 'lost') {
    return {
      title: t('auction.presentation.msg.lost'),
      subtitle: null,
      treatment: 'subdued',
    };
  }

  if (viewerState === 'watching' && isAuctionPostAuctionStatus(effectiveState)) {
    // Which closed state needs a line here is decided by what else on the screen already says it.
    // The four commercial outcomes the API can hold open are named by the post-end banner in the
    // countdown slot, so restating them here would be a second label for one fact. A cancellation is
    // neither: it has no result, no price and no banner, and this branch only knew `ended` and
    // `settled` — so a viewer who was watching a lot that got cancelled reached the screen and found
    // nothing on it explaining why.
    const titleKey = effectiveState === 'cancelled'
      ? 'auction.presentation.msg.cancelled'
      : effectiveState === 'ended' || effectiveState === 'settled'
        ? 'auction.presentation.msg.ended'
        : null;
    if (titleKey === null) return null;
    return {
      title: t(titleKey),
      subtitle: null,
      treatment: 'subdued',
    };
  }

  return null;
}

// ── Accessibility label builder ──

export function buildDetailAccessibilityLabel(
  auction: AuctionDetailInput,
  timing: { effectiveState: AuctionEffectiveState; msToStart: number; msToEnd: number },
  priceLabel: string,
  priceText: string,
  countdownText: string,
  viewerState: AuctionViewerState,
): string {
  const t = namespaceT('commerce');
  const bidText = auction.bidCount > 0 ? t('auction.presentation.a11y.bids', { count: auction.bidCount }) : '';
  const viewerKey = VIEWER_STATE_A11Y_KEYS[viewerState];
  const viewerText = viewerState !== 'not_participating' ? `, ${viewerKey ? t(viewerKey) : viewerState.replace(/_/g, ' ')}` : '';
  return `${auction.title}, ${priceLabel} ${priceText}, ${countdownText}${bidText}${viewerText}`;
}

// ── Bid activity display helper ──

export interface BidActivityDisplayRow {
  /** The ledger row's id. The auction ledger's rows carry numeric ids; the
   *  live ledger's carry uuid strings — the formatter passes it through and
   *  no display logic branches on it, so both grammars share one row. */
  id: number | string;
  amountText: string;
  bidderLabel: string;
  isViewer: boolean;
  isTopBid: boolean;
  /** Withdrawn ledger row — the bid stays visible, marked "Retracted"
   *  and muted, but can never hold the top-bid emphasis. */
  isRetracted: boolean;
  /** Server-generated proxy defence/advance row (is_auto) — renders the
   *  "Automatic" tag so a defence row at a higher amount is never read
   *  as the same person bidding repeatedly (G-11). */
  isAuto: boolean;
  relativeTime: string | null;
}

function formatRelativeTime(createdAt: string, serverNow: string | null): string | null {
  const t = namespaceT('commerce');
  const created = new Date(createdAt).getTime();
  if (isNaN(created)) return null;
  const now = serverNow ? new Date(serverNow).getTime() : Date.now();
  const diffMs = now - created;
  if (diffMs < 0) return null;
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return t('auction.presentation.time.justNow');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('auction.presentation.time.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('auction.presentation.time.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('auction.presentation.time.daysAgo', { count: days });
  const weeks = Math.floor(days / 7);
  if (weeks < 4) return t('auction.presentation.time.weeksAgo', { count: weeks });
  return null;
}

function anonymizeBidder(username: string, isViewer: boolean): string {
  const t = namespaceT('commerce');
  if (isViewer) return t('auction.presentation.bidder.you');
  if (!username) return t('auction.presentation.bidder.anonymous');
  // The server now masks other bidders' handles before they leave the API
  // (canonical `maskBidderHandle`: "m***y", or "u***"/"a***" for absent and
  // 1–2-char handles) and sends the viewer's own row verbatim. Masking a mask
  // would render "j*•••", so an already-masked wire value passes through
  // unchanged. Older servers still send full usernames, and those are masked
  // here exactly as before — this only stops the double mask.
  if (SERVER_MASKED_HANDLE.test(username)) return username;
  // Show first 2 chars + "•••" to preserve privacy while giving a sense of identity
  if (username.length <= 2) return `${username[0]}•••`;
  return `${username.slice(0, 2)}•••`;
}

/** A wire handle the server has already masked under the canonical grammar:
 *  first char + "***" + optional last char ("m***y", or "u***"/"a***" for
 *  absent and 1–2-char handles). Usernames cannot contain '*', so this
 *  cannot collide with a real handle. */
const SERVER_MASKED_HANDLE = /^.\*{3}[a-z]?$/i;

export function formatBidActivityRow(
  bid: {
    id: number | string;
    bidderUsername: string;
    amountGbp: number;
    createdAt: string;
    isViewer: boolean;
    isAuto?: boolean;
    retractedAt?: string | null;
  },
  index: number,
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'],
  serverNow?: string | null,
): BidActivityDisplayRow {
  return {
    id: bid.id,
    amountText: formatFromFiat(bid.amountGbp, DEFAULT_CURRENCY_CODE),
    bidderLabel: anonymizeBidder(bid.bidderUsername, bid.isViewer),
    isViewer: bid.isViewer,
    isTopBid: index === 0 && bid.retractedAt == null,
    isRetracted: bid.retractedAt != null,
    isAuto: bid.isAuto === true,
    relativeTime: formatRelativeTime(bid.createdAt, serverNow ?? null),
  };
}

// ── Effective state resolver for AuctionDetail ──
// Resolves the canonical effective state from a full AuctionDetail record
// and the current server clock. This mirrors the precedence rules in
// resolveAuctionTiming but operates on the richer AuctionDetail shape.

export function resolveEffectiveState(
  auction: AuctionDetail,
  clockMs: number,
): AuctionEffectiveState {
  // 1. Cancelled — highest precedence
  if (auction.cancelledAt) return 'cancelled';
  // 2. Settled — explicit settlement
  if (auction.settledAt) return 'settled';

  // 3. The backend's closed answer wins before any date or winner shortcut. Every
  //    post-end state below can (and usually does) carry a winner, so treating
  //    "winnerBidderId is set" as plain 'ended' — which the shortcut further down
  //    used to do first — made the winner-pay, accept-highest-bid and
  //    second-chance surfaces unreachable on exactly the rows that need them: a
  //    winner whose lot is 'awaiting_payment' resolved to 'ended', and the dock
  //    only renders "Pay now" for 'awaiting_payment'.
  const lifecycle = auction.lifecycle;
  if (
    lifecycle === 'awaiting_payment'
    || lifecycle === 'reserve_not_met'
    || lifecycle === 'payment_expired'
    || lifecycle === 'second_chance_offered'
    || lifecycle === 'cancelled'
    || lifecycle === 'settled'
    || lifecycle === 'ended'
  ) {
    return lifecycle;
  }

  // 4. Terminal-with-winner fallbacks, for payloads that carry no lifecycle.
  //    The hasWinner fact is the mask-proof reading — the raw id only
  //    reaches the winner and the seller.
  if (auction.hasWinner === true || auction.winnerBidderId) return 'ended';
  if (auction.terminalReason === 'buy_now') return 'ended';
  // 5. Scheduled end according to server clock
  const endsMs = new Date(auction.endsAt).getTime();
  const startsMs = new Date(auction.startsAt).getTime();
  if (clockMs >= endsMs) return 'ended';
  // 6. Live
  if (clockMs >= startsMs) return 'live';
  // 7. Upcoming
  return 'upcoming';
}

// ── Countdown sentence formatter ──
// Produces a compact "12m 08s" / "3h 15m" / "2d 5h" string for the
// primary state sentence and dock subtitle. Uses tabular-friendly
// zero-padded seconds to prevent per-second layout shift.

export function formatCountdownSentence(ms: number): string {
  const t = namespaceT('commerce');
  if (ms <= 0) return t('auction.presentation.count.ended');
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
}

// ── Shared countdown presentation helpers ──
// Owned here because both countdown surfaces — the live-close bar
// (components/auction/AuctionCountdownBar) and the detail screen's scheduled
// start treatment (components/auctiondetail/AuctionDetailStatusBanners) —
// announce and compose the same sentence. One quantisation rule and one
// split live here instead of mirrored copies that can drift apart.

/**
 * Minute-quantised announcement value. The visible clock may tick per second,
 * but the announced value is quantised to minute boundaries (5-second buckets
 * inside the last minute), rounding DOWN only — announcing 1m 00s at 11s left
 * would overstate a binding bid window. DOCUMENTED timer a11y guidance
 * (role=timer / aria-live=polite).
 */
export function announcedCountdownMs(ms: number): number {
  if (ms <= 0) return 0;
  if (ms < 60_000) return Math.max(1_000, Math.floor(ms / 5_000) * 5_000);
  return Math.floor(ms / 60_000) * 60_000;
}

/** Split a translated "Ends in 12m 08s" / "Starts in 3h 50m" sentence around
 *  its time token so the digits alone carry visual weight. Falls back to the
 *  whole string when a locale places the token differently — never drops copy. */
export function splitSentenceAtTime(sentence: string, time: string): { lead: string; tail: string } {
  const index = sentence.indexOf(time);
  if (index < 0) return { lead: sentence, tail: '' };
  return { lead: sentence.slice(0, index), tail: sentence.slice(index + time.length) };
}

// ── Canonical media array (spec 02_AUCTION §7) ──
// Maps the backend mediaItems contract to the CommerceMediaStage shape.
// Maintains imageUrl as a temporary compatibility fallback.

export interface AuctionMediaItemView {
  id?: string;
  uri: string;
  kind: 'image' | 'video';
  posterUri?: string | null;
  /** When the poster was verified by the seller/admin; null when unverified. */
  posterVerifiedAt?: string | null;
  width?: number | null;
  height?: number | null;
  focalPoint: { x: number; y: number } | null;
  fit: 'cover' | 'contain';
  /** Decodable BlurHash placeholder from the media pipeline. */
  blurhash?: string | null;
  /** 20px blurred-JPEG data URI placeholder from the media pipeline. */
  lqip?: string | null;
  /** Responsive rendition ladder from the media pipeline. */
  derivatives?: ListingMediaDerivative[];
  altText: string;
}

export function buildAuctionMediaItems(auction: {
  title: string;
  imageUrl: string | null;
  mediaItems?: Array<{
    id: string;
    url: string;
    type: string;
    posterUrl?: string | null;
    posterVerifiedAt?: string | null;
    order: number;
    width?: number | null;
    height?: number | null;
    focalX?: number | null;
    focalY?: number | null;
    blurhash?: string | null;
    lqip?: string | null;
    derivatives?: ListingMediaDerivative[];
  }> | null;
}): AuctionMediaItemView[] {
  const t = namespaceT('commerce');
  if (auction.mediaItems && auction.mediaItems.length > 0) {
    return auction.mediaItems
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((item) => ({
        id: item.id,
        uri: item.url,
        kind: (item.type === 'video' ? 'video' : 'image') as 'image' | 'video',
        posterUri: item.posterUrl,
        posterVerifiedAt: item.posterVerifiedAt ?? null,
        width: item.width,
        height: item.height,
        focalPoint: item.focalX != null && item.focalY != null
          ? { x: item.focalX, y: item.focalY }
          : null,
        fit: item.focalX != null && item.focalY != null ? 'cover' : 'contain',
        blurhash: item.blurhash ?? null,
        lqip: item.lqip ?? null,
        derivatives: item.derivatives ?? [],
        altText: `${auction.title} ${mediaTypeA11yLabel(item.type, t)}`,
      }));
  }
  return auction.imageUrl
    ? [{
        uri: auction.imageUrl,
        kind: 'image' as const,
        focalPoint: null,
        fit: 'contain' as const,
        altText: auction.title,
      }]
    : [];
}

// ── Terminal sale-state derivations (audit P0.5) ──

export function resolveTerminalAmountGbp(auction: {
  bidCount: number;
  currentBidGbp: number;
}): number | null {
  return auction.bidCount > 0 && Number.isFinite(auction.currentBidGbp)
    ? auction.currentBidGbp
    : null;
}


/** Public version of the private hasValidWinner for AuctionDetail shape.
 *  Reads the hasWinner fact — the raw winner id is entitlement-masked
 *  (winner/seller only), and this reading must hold for every viewer. */
export function auctionHasValidWinner(auction: {
  hasWinner?: boolean | null;
  winnerBidderId: string | null;
  bidCount: number;
} | null): boolean {
  return (
    auction != null &&
    (auction.hasWinner ?? auction.winnerBidderId != null) &&
    auction.bidCount > 0
  );
}

export function isAuctionPaymentConfirmed(fulfilment: {
  paymentStatus?: string;
} | null): boolean {
  return fulfilment?.paymentStatus === 'paid';
}

export function resolveSellerSaleTitle(
  hasWinner: boolean,
  settled: boolean,
  paid: boolean,
): string {
  const t = namespaceT('commerce');
  if (!hasWinner) return t('auction.presentation.misc.endedNoBidsTitle');
  if (settled) return t('auction.presentation.misc.sold');
  if (paid) return t('auction.presentation.misc.soldPending');
  return t('auction.presentation.misc.soldAwaiting');
}

export function resolveWinnerSubtitle(
  fulfilment: {
    buyerNextAction?: string | null;
    fulfilmentStatus?: string | null;
  } | null,
  settled: boolean,
  paid: boolean,
): string {
  const t = namespaceT('commerce');
  if (settled) {
    return fulfilment?.buyerNextAction
      ? fulfilment.buyerNextAction
      : fulfilment?.fulfilmentStatus
        ? t('auction.presentation.misc.fulfilment', { status: fulfilmentStatusLabel(fulfilment.fulfilmentStatus, t) })
        : t('auction.presentation.misc.fulfilmentUnavailable');
  }
  if (paid) return t('auction.presentation.msg.paidPending');
  return fulfilment?.buyerNextAction
    ? fulfilment.buyerNextAction
    : t('auction.presentation.misc.completePayment');
}

export function resolveSellerSubtitle(
  hasWinner: boolean,
  fulfilment: {
    sellerNextAction?: string | null;
    fulfilmentStatus?: string | null;
  } | null,
  settled: boolean,
  paid: boolean,
): string {
  const t = namespaceT('commerce');
  if (!hasWinner) return t('auction.presentation.misc.noBidsDot');
  if (fulfilment?.sellerNextAction) return fulfilment.sellerNextAction;
  if (settled) {
    return fulfilment?.fulfilmentStatus
      ? t('auction.presentation.misc.fulfilment', { status: fulfilmentStatusLabel(fulfilment.fulfilmentStatus, t) })
      : t('auction.presentation.misc.fulfilmentUnavailable');
  }
  if (paid) return t('auction.presentation.msg.paidPendingDot');
  return t('auction.presentation.hint.awaitingBuyerPayment');
}

// ── Live countdown ms helpers ──

export function resolveLiveMsToEnd(auction: { endsAt: string }, clockMs: number): number {
  return Math.max(0, new Date(auction.endsAt).getTime() - clockMs);
}

export function resolveLiveMsToStart(auction: { startsAt: string }, clockMs: number): number {
  return Math.max(0, new Date(auction.startsAt).getTime() - clockMs);
}

// ── Countdown colour (single urgency accent) ──

export function resolveCountdownColor(
  isLive: boolean,
  liveMsToEnd: number,
  colors: { textPrimary: string; danger: string; warning: string; dangerText?: string; warningText?: string },
): string {
  if (!isLive) return colors.textPrimary;
  if (liveMsToEnd <= 10_000) return colors.dangerText ?? colors.danger;
  if (liveMsToEnd <= 60_000) return colors.warningText ?? colors.warning;
  return colors.textPrimary;
}

// ── Dual-dock geometry resolver ──

export function resolveHasDualDock(params: {
  showBidControls: boolean;
  buyNowAvailable: boolean;
  secondaryActionType: string;
  isBuyNowLoading: boolean;
  isPostEnd: boolean;
  isReserveNotMet: boolean;
  isSeller: boolean;
  bidCount: number;
  isPaymentExpired: boolean;
  isSecondChanceOffered: boolean;
  isSecondChanceRecipient: boolean;
}): boolean {
  return (
    (params.showBidControls && params.buyNowAvailable && params.secondaryActionType === 'buyNow' && !params.isBuyNowLoading) ||
    (params.isPostEnd && (
      (params.isReserveNotMet && params.isSeller && params.bidCount > 0) ||
      ((params.isPaymentExpired || params.isSecondChanceOffered) && params.isSecondChanceRecipient)
    ))
  );
}
