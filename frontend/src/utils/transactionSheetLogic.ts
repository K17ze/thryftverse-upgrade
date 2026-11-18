import {
  convertDisplayToGbpAmount,
  convertGbpToDisplayAmount,
  getSuggestedBidDisplayAmount,
  sanitizeDecimalInput,
} from './currencyAuthoringFlows';
import { CURRENCIES, type SupportedCurrencyCode } from '../constants/currencies';
import type { FxRates } from './currency';
import type { AuctionEffectiveState } from '../hooks/useServerClock';

// ── Types ──

export type BidSheetStage = 'entry' | 'review' | 'submitting' | 'success' | 'recoverable_conflict' | 'error' | 'unknown_outcome';

export interface BidSheetState {
  stage: BidSheetStage;
  input: string;
  displayAmount: number | null;
  gbpAmount: number | null;
  error: TransactionError | null;
}

export type TransactionErrorKind =
  | 'invalid_amount'
  | 'below_minimum'
  | 'minimum_changed'
  | 'auction_ended'
  | 'auction_cancelled'
  | 'auction_not_started'
  | 'auction_opened'
  | 'auction_settled'
  | 'seller_restricted'
  | 'auth_required'
  | 'eligibility_blocked'
  | 'aml_blocked'
  | 'buy_now_price_changed'
  | 'buy_now_review_required'
  | 'auction_already_won'
  | 'idempotency_key_reused'
  | 'network_failure'
  | 'unknown_backend';

export interface TransactionError {
  kind: TransactionErrorKind;
  message: string;
  /** i18n key suffix under commerce.transaction.* — resolved by
   *  transactionErrorText(); `message` remains the English fallback. */
  messageKey?: string;
  messageParams?: Record<string, string | number>;
  updatedMinimumGbp?: number;
  currentBuyNowPriceGbp?: number;
  buyNowPriceGbp?: number;
  canRetry: boolean;
  transactionPossible: boolean;
  isAmbiguous: boolean;
}

// ── Validation ──

export interface BidValidationContext {
  minimumNextBidGbp: number;
  isSeller: boolean;
  effectiveState: AuctionEffectiveState;
  isSubmitting: boolean;
}

export interface BidValidationResult {
  valid: boolean;
  gbpAmount: number | null;
  error: TransactionError | null;
}

export function validateBidEntry(
  rawInput: string,
  currencyCode: SupportedCurrencyCode,
  fxRates: Partial<FxRates>,
  ctx: BidValidationContext,
): BidValidationResult {
  if (ctx.isSubmitting) {
    return { valid: false, gbpAmount: null, error: null };
  }

  if (ctx.isSeller) {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'seller_restricted',
        message: 'Sellers can\'t bid on their own auctions.', messageKey: 'sellerOwnBid',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'cancelled') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_cancelled',
        message: 'This auction was cancelled.', messageKey: 'auctionCancelled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'settled') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_settled',
        message: 'This auction has ended and settled.', messageKey: 'auctionSettled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'ended') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_ended',
        message: 'Bidding closed — this auction has ended.', messageKey: 'biddingClosed',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'upcoming') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_not_started',
        message: 'Auction hasn\'t started yet — check back soon.', messageKey: 'notStarted',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  const amount = Number(rawInput);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'invalid_amount',
        message: 'Enter a bid amount.', messageKey: 'enterBidAmount',
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      },
    };
  }

  const gbpAmount = convertDisplayToGbpAmount(amount, currencyCode, fxRates);
  if (!Number.isFinite(gbpAmount) || gbpAmount <= 0) {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'invalid_amount',
        message: 'Couldn\'t convert bid to this currency.', messageKey: 'convertBid',
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      },
    };
  }

  if (gbpAmount < ctx.minimumNextBidGbp) {
    const minimumDisplay = convertGbpToDisplayAmount(ctx.minimumNextBidGbp, currencyCode, fxRates);
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'below_minimum',
        message: `Bid must be at least ${CURRENCIES[currencyCode].symbol}${minimumDisplay.toFixed(2)}.`, messageKey: 'bidBelowMin', messageParams: { symbol: CURRENCIES[currencyCode].symbol, amount: minimumDisplay.toFixed(2) },
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      },
    };
  }

  return {
    valid: true,
    gbpAmount: Number(gbpAmount.toFixed(2)),
    error: null,
  };
}

// ── Pre-bid validation ──
// Scheduled-auction commitments mirror the live-bid grammar with the
// lifecycle axis inverted: 'upcoming' is the ONLY state that accepts a
// pre-bid, and the floor is the same opening floor the live route uses
// (starting bid + min increment — served as minimumNextBidGbp while the
// lot is still scheduled).

export interface PreBidValidationContext {
  /** Server-declared opening floor — startingBid + minIncrement. */
  minimumPreBidGbp: number;
  isSeller: boolean;
  effectiveState: AuctionEffectiveState;
  isSubmitting: boolean;
}

export function validatePreBidEntry(
  rawInput: string,
  currencyCode: SupportedCurrencyCode,
  fxRates: Partial<FxRates>,
  ctx: PreBidValidationContext,
): BidValidationResult {
  if (ctx.isSubmitting) {
    return { valid: false, gbpAmount: null, error: null };
  }

  if (ctx.isSeller) {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'seller_restricted',
        message: 'Sellers can\'t pre-bid on their own auctions.', messageKey: 'sellerOwnPreBid',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'cancelled') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_cancelled',
        message: 'This auction was cancelled.', messageKey: 'auctionCancelled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  if (ctx.effectiveState === 'upcoming') {
    const amount = Number(rawInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        valid: false,
        gbpAmount: null,
        error: {
          kind: 'invalid_amount',
          message: 'Enter a pre-bid amount.', messageKey: 'enterPreBidAmount',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false,
        },
      };
    }

    const gbpAmount = convertDisplayToGbpAmount(amount, currencyCode, fxRates);
    if (!Number.isFinite(gbpAmount) || gbpAmount <= 0) {
      return {
        valid: false,
        gbpAmount: null,
        error: {
          kind: 'invalid_amount',
          message: 'Couldn\'t convert pre-bid to this currency.', messageKey: 'convertPreBid',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false,
        },
      };
    }

    if (gbpAmount < ctx.minimumPreBidGbp) {
      const minimumDisplay = convertGbpToDisplayAmount(ctx.minimumPreBidGbp, currencyCode, fxRates);
      return {
        valid: false,
        gbpAmount: null,
        error: {
          kind: 'below_minimum',
          message: `Pre-bid must be at least ${CURRENCIES[currencyCode].symbol}${minimumDisplay.toFixed(2)}.`, messageKey: 'preBidBelowMin', messageParams: { symbol: CURRENCIES[currencyCode].symbol, amount: minimumDisplay.toFixed(2) },
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false,
        },
      };
    }

    return {
      valid: true,
      gbpAmount: Number(gbpAmount.toFixed(2)),
      error: null,
    };
  }

  // Anything that is not 'upcoming' means the pre-bid window is closed —
  // 'live' gets the honest pivot copy, the terminal states get theirs.
  if (ctx.effectiveState === 'live') {
    return {
      valid: false,
      gbpAmount: null,
      error: {
        kind: 'auction_opened',
        message: 'This auction is live — pre-bids are closed. Place a bid instead.', messageKey: 'preBidClosedLive',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      },
    };
  }

  return {
    valid: false,
    gbpAmount: null,
    error: {
      kind: 'auction_ended',
      message: 'Pre-bids are closed — this auction has ended.', messageKey: 'preBidsClosed',
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: false,
    },
  };
}

// ── Quick increments — PASS 8: currency-correct fallback ──

export function applyQuickIncrement(
  currentInput: string,
  pct: number,
  fallbackMinimumGbp: number,
  currencyCode: SupportedCurrencyCode = 'GBP',
  fxRates: Partial<FxRates> = {},
): string {
  const base = Number(currentInput);
  if (Number.isFinite(base) && base > 0) {
    const nextValue = Number((base * (1 + pct)).toFixed(2));
    return nextValue.toFixed(2);
  }
  // Empty/invalid input — convert fallback minimum from GBP to display currency, then apply increment
  // Do NOT use getSuggestedBidDisplayAmount which adds its own 3% step
  const displayBase = convertGbpToDisplayAmount(fallbackMinimumGbp, currencyCode, fxRates);
  const nextValue = Number((displayBase * (1 + pct)).toFixed(2));
  return nextValue.toFixed(2);
}

/**
 * G-14: absolute increment chips — eBay's "+£5 / +£10" grammar instead of
 * percentage chips. `stepDisplayAmount` is the step already converted to
 * the display currency; `fallbackMinimumDisplayAmount` is the server's
 * minimumNextBid converted the same way. With a valid amount the chip
 * ADDS the step; with an empty/invalid field it lands on the floor (a
 * valid next bid), never below it.
 */
export function applyIncrementStep(
  currentInput: string,
  stepDisplayAmount: number,
  fallbackMinimumDisplayAmount: number,
): string {
  const base = Number(currentInput);
  if (Number.isFinite(base) && base > 0) {
    return (base + stepDisplayAmount).toFixed(2);
  }
  return fallbackMinimumDisplayAmount.toFixed(2);
}

// ── Error mapping from API — PASS 7: correct auth copy, ambiguous classification ──

export interface AuctionErrorDetails {
  buyNowPriceGbp?: number;
  currentBuyNowPriceGbp?: number;
  minimumNextBidGbp?: number;
  /** Server-declared pre-bid floor — POST /auctions/:id/prebids returns
   *  it alongside PREBID_BELOW_MINIMUM. */
  minimumPreBidGbp?: number;
}

export function mapApiErrorToTransactionError(
  error: unknown,
  fallbackMessage: string,
  parsedCode: string | null,
  parsedStatus: number | undefined,
  parsedMessage: string,
  isNetworkError: boolean,
  structuredDetails?: AuctionErrorDetails | null,
  currencyCode: SupportedCurrencyCode = 'GBP',
  fxRates: Partial<FxRates> = {},
): TransactionError {
  // Network/timeout — ambiguous: commit status unknown
  if (isNetworkError) {
    return {
      kind: 'network_failure',
      message: 'Connection failed. Your bid may have gone through — check your bids before retrying.', messageKey: 'networkFailure',
      canRetry: true,
      transactionPossible: true,
      isAmbiguous: true,
    };
  }

  // 401 — authentication/session failure, NOT account verification
  if (parsedStatus === 401) {
    return {
      kind: 'auth_required',
      message: 'Session expired — sign in to continue.', messageKey: 'sessionExpired',
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: false,
    };
  }

  // AML blocked — definitive rejection
  if (parsedCode === 'AML_BLOCKED') {
    return {
      kind: 'aml_blocked',
      message: parsedMessage || 'Bid blocked by security checks. Contact support for help.', ...(parsedMessage ? {} : { messageKey: 'securityBlocked' }),
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: false,
    };
  }

  // 403 — eligibility or verification restriction (not auth)
  if (parsedStatus === 403) {
    return {
      kind: 'eligibility_blocked',
      message: parsedMessage || 'You\'re not eligible to bid on this auction.', ...(parsedMessage ? {} : { messageKey: 'notEligible' }),
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: false,
    };
  }

  if (parsedStatus === 400) {
    // Seller restricted — definitive
    if (parsedCode === 'SELLER_RESTRICTED' || parsedMessage.toLowerCase().includes('seller')) {
      return {
        kind: 'seller_restricted',
        message: 'Sellers can\'t bid on their own auctions.', messageKey: 'sellerOwnBid',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    // Pre-bid floor — definitive rejection carrying the declared minimum
    if (parsedCode === 'PREBID_BELOW_MINIMUM') {
      const updatedMin = structuredDetails?.minimumPreBidGbp
        ?? (parsedMessage.match(/([\d.]+)\s*GBP/)?.[1] ? Number(parsedMessage.match(/([\d.]+)\s*GBP/)![1]) : undefined);
      const minimumDisplay = updatedMin != null
        ? convertGbpToDisplayAmount(updatedMin, currencyCode, fxRates)
        : undefined;
      return {
        kind: 'below_minimum',
        message: minimumDisplay != null
          ? `Pre-bid must be at least ${CURRENCIES[currencyCode].symbol}${minimumDisplay.toFixed(2)}.`
          : 'Your pre-bid is below the opening floor. Raise it and try again.', messageKey: minimumDisplay != null ? 'preBidBelowMin' : 'preBidBelowFloor', ...(minimumDisplay != null ? { messageParams: { symbol: CURRENCIES[currencyCode].symbol, amount: minimumDisplay.toFixed(2) } } : {}),
        updatedMinimumGbp: updatedMin,
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      };
    }
    // Minimum changed — definitive rejection, no transaction occurred
    if (parsedMessage.toLowerCase().includes('minimum') || parsedMessage.toLowerCase().includes('at least')) {
      const updatedMin = structuredDetails?.minimumNextBidGbp
        ?? (parsedMessage.match(/£?([\d.]+)/)?.[1] ? Number(parsedMessage.match(/£?([\d.]+)/)![1]) : undefined);
      const minimumDisplay = updatedMin != null
        ? convertGbpToDisplayAmount(updatedMin, currencyCode, fxRates)
        : undefined;
      return {
        kind: 'minimum_changed',
        message: minimumDisplay != null
          ? `The minimum bid is now ${CURRENCIES[currencyCode].symbol}${minimumDisplay.toFixed(2)}. Review your amount and try again.`
          : 'The minimum bid has changed. Review your amount and try again.', messageKey: minimumDisplay != null ? 'minChangedAmount' : 'minChanged', ...(minimumDisplay != null ? { messageParams: { symbol: CURRENCIES[currencyCode].symbol, amount: minimumDisplay.toFixed(2) } } : {}),
        updatedMinimumGbp: updatedMin,
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      };
    }
    // Auction ended/cancelled via 400 — definitive
    if (parsedMessage.toLowerCase().includes('ended') || parsedMessage.toLowerCase().includes('closed')) {
      return {
        kind: 'auction_ended',
        message: 'Bidding closed — this auction has ended.', messageKey: 'biddingClosed',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    if (parsedMessage.toLowerCase().includes('cancelled')) {
      return {
        kind: 'auction_cancelled',
        message: 'This auction was cancelled.', messageKey: 'auctionCancelled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
  }

  if (parsedStatus === 409) {
    // Buy Now review required — bid meets/exceeds Buy Now price; user should use Buy Now instead
    if (parsedCode === 'BUY_NOW_REVIEW_REQUIRED') {
      const buyNowPrice = structuredDetails?.buyNowPriceGbp
        ?? (parsedMessage.match(/\(([\d.]+)\)/)?.[1] ? Number(parsedMessage.match(/\(([\d.]+)\)/)![1]) : undefined);
      return {
        kind: 'buy_now_review_required',
        message: 'Your bid meets or exceeds the Buy Now price. Use Buy Now to purchase this item immediately.', messageKey: 'buyNowReview',
        buyNowPriceGbp: buyNowPrice,
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      };
    }
    // Auction already won via Buy Now — terminal, no further transactions
    if (parsedCode === 'AUCTION_ALREADY_WON' || parsedMessage.toLowerCase().includes('already been won')) {
      return {
        kind: 'auction_already_won',
        message: 'This auction has already been won via Buy Now.', messageKey: 'alreadyWon',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    // Buy Now price changed — definitive rejection
    if (parsedCode === 'BUY_NOW_PRICE_CHANGED') {
      const updatedPrice = structuredDetails?.currentBuyNowPriceGbp
        ?? (parsedMessage.match(/([\d.]+)/)?.[1] ? Number(parsedMessage.match(/([\d.]+)/)![1]) : undefined);
      return {
        kind: 'buy_now_price_changed',
        message: 'The Buy Now price has changed. Review the updated price.', messageKey: 'buyNowPriceChanged',
        currentBuyNowPriceGbp: updatedPrice,
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      };
    }
    // Idempotency key reused with different payload — definitive rejection, must retry with new key
    // Live-stream bids (routes/streaming.ts) name the same condition
    // IDEMPOTENCY_PAYLOAD_MISMATCH; without this it fell through to the
    // default 409 and told the user the auction had ended.
    if (parsedCode === 'IDEMPOTENCY_KEY_REUSED' || parsedCode === 'IDEMPOTENCY_PAYLOAD_MISMATCH') {
      return {
        kind: 'idempotency_key_reused',
        message: 'This action was already submitted with different details. Try again.', messageKey: 'idempotencyReuse',
        canRetry: true,
        transactionPossible: true,
        isAmbiguous: false,
      };
    }
    // Auction ended/cancelled/settled via 409 — definitive
    if (parsedCode === 'AUCTION_CANCELLED' || parsedMessage.toLowerCase().includes('cancelled')) {
      return {
        kind: 'auction_cancelled',
        message: 'This auction was cancelled.', messageKey: 'auctionCancelled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    if (parsedCode === 'AUCTION_SETTLED' || parsedMessage.toLowerCase().includes('settled')) {
      return {
        kind: 'auction_settled',
        message: 'This auction has ended and settled.', messageKey: 'auctionSettled',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    if (parsedCode === 'AUCTION_NOT_STARTED' || parsedMessage.toLowerCase().includes('not started')) {
      return {
        kind: 'auction_not_started',
        message: 'Auction hasn\'t started yet — check back soon.', messageKey: 'notStarted',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    // Pre-bid submitted after the lot opened (or the commitment already
    // folded) — the scheduled window is closed; the live bid path is
    // the honest next step, never a silent retry.
    if (parsedCode === 'AUCTION_NOT_SCHEDULED' || parsedCode === 'PREBID_FOLDED') {
      return {
        kind: 'auction_opened',
        message: parsedCode === 'PREBID_FOLDED'
          ? 'Your pre-bid has entered the live book — manage it from the bid history.'
          : 'This auction is live — pre-bids are closed. Place a bid instead.', messageKey: parsedCode === 'PREBID_FOLDED' ? 'preBidFolded' : 'preBidClosedLive',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false,
      };
    }
    // Default 409 — auction ended
    return {
      kind: 'auction_ended',
      message: parsedMessage || 'Bidding closed — this auction has ended.', ...(parsedMessage ? {} : { messageKey: 'biddingClosed' }),
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: false,
    };
  }

  // 5xx — potentially ambiguous: commit status uncertain
  if (parsedStatus !== undefined && parsedStatus >= 500) {
    return {
      kind: 'unknown_backend',
      message: 'Server error. Your bid may have been processed. Check your activity before retrying.', messageKey: 'serverError',
      canRetry: true,
      transactionPossible: true,
      isAmbiguous: true,
    };
  }

  // Unknown — do not classify as safe new attempt
  return {
    kind: 'unknown_backend',
    message: parsedMessage || fallbackMessage,
    canRetry: true,
    transactionPossible: true,
    isAmbiguous: true,
  };
}

// ── Buy Now validation ──

export interface BuyNowValidationContext {
  buyNowPriceGbp: number | null;
  isSeller: boolean;
  effectiveState: AuctionEffectiveState;
  isSubmitting: boolean;
}

export function isBuyNowValid(ctx: BuyNowValidationContext): boolean {
  if (ctx.isSubmitting) return false;
  if (ctx.isSeller) return false;
  if (!ctx.buyNowPriceGbp || ctx.buyNowPriceGbp <= 0) return false;
  if (ctx.effectiveState !== 'live') return false;
  return true;
}

// ── GBP equivalent display ──

export function formatGbpEquivalent(
  displayAmount: number,
  gbpAmount: number,
  currencyCode: SupportedCurrencyCode,
): string | null {
  if (currencyCode === 'GBP') return null;
  return `Submitted as approximately £${gbpAmount.toFixed(2)}`;
}

// ── Suggested bid ──

export function getSuggestedBid(
  minimumNextBidGbp: number,
  currencyCode: SupportedCurrencyCode,
  fxRates: Partial<FxRates>,
): string {
  const suggested = getSuggestedBidDisplayAmount(minimumNextBidGbp, currencyCode, fxRates);
  return suggested.toFixed(2);
}

// ── Lifecycle guard for open sheet ──

export function shouldCloseSheetDueToLifecycle(
  effectiveState: AuctionEffectiveState,
): boolean {
  return effectiveState === 'ended' || effectiveState === 'cancelled' || effectiveState === 'settled'
    || effectiveState === 'reserve_not_met' || effectiveState === 'awaiting_payment'
    || effectiveState === 'payment_expired' || effectiveState === 'second_chance_offered';
}

// ── Stale state check ──

export function isSheetStateStale(
  sheetOpenedAtMs: number,
  currentTimeMs: number,
  staleThresholdMs: number = 30_000,
): boolean {
  return (currentTimeMs - sheetOpenedAtMs) > staleThresholdMs;
}

// ── Localized error text ──

/**
 * Resolve a TransactionError to display text. Errors carrying a
 * `messageKey` render through the caller's translator under
 * `commerce.transaction.*`; everything else (server-supplied messages,
 * caller-localized fallbacks) falls back to the English `message`.
 */
export function transactionErrorText(
  t: (key: string, options?: Record<string, unknown>) => string,
  error: TransactionError,
): string {
  if (error.messageKey) {
    return t(`transaction.${error.messageKey}`, error.messageParams);
  }
  return error.message;
}
