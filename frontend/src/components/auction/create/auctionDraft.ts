/**
 * Auction launch draft — input parsing, field validation and payload building.
 *
 * Everything money-sized is validated in the seller's display currency so the
 * numbers on screen are the numbers checked; conversion to GBP happens once,
 * in buildAuctionPayload, at the same call sites the screen already used.
 * Monotonic conversion means display-space comparisons are equivalent to the
 * GBP-space checks the launch path always enforced.
 */

export interface AuctionDraftFields {
  startingBidInput: string;
  reservePriceInput: string;
  buyNowEnabled: boolean;
  buyNowInput: string;
  minIncrementInput: string;
}

export type AuctionDraftField = 'startingBid' | 'reserve' | 'buyNow' | 'increment';

export type AuctionDraftErrorKey =
  | 'invalidStartingBid'
  | 'invalidReserve'
  | 'reserveBelowBid'
  | 'invalidBuyNow'
  | 'buyNowBelowBid'
  | 'reserveAboveBuyNow'
  | 'invalidIncrement'
  | 'incrementTooLarge';

export interface AuctionDraftCheck {
  errors: Partial<Record<AuctionDraftField, AuctionDraftErrorKey>>;
  firstError: { field: AuctionDraftField; key: AuctionDraftErrorKey } | null;
  canLaunch: boolean;
}

export interface AuctionPayloadAmounts {
  startingBidGbp: number;
  minIncrementGbp?: number;
  reservePriceGbp?: number;
  buyNowPriceGbp?: number;
}

const FIELD_ORDER: AuctionDraftField[] = ['startingBid', 'reserve', 'buyNow', 'increment'];

/**
 * Parse a money text field: trims, accepts a comma decimal separator, and
 * rejects anything that isn't a plain positive decimal. Returns null for
 * blank input — blankness is a separate concern (optional vs required).
 */
export function parseMoneyInput(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function isBlankMoneyInput(text: string): boolean {
  return text.trim().length === 0;
}

export interface ValidateAuctionDraftOptions {
  /** Effective increment cap expressed in display currency. */
  maxIncrementDisplay: number;
  /** Suggested increment (display currency) used when the field is blank. */
  suggestedIncrementDisplay: number;
}

/**
 * Per-field validation mirroring the launch path's original rules exactly:
 * starting bid > 0; optional reserve > 0 and >= starting bid; Buy Now, when
 * enabled, > starting bid; reserve <= Buy Now when both set; optional bid
 * step 0 < step <= cap, else the suggested default.
 */
export function validateAuctionDraft(
  fields: AuctionDraftFields,
  options: ValidateAuctionDraftOptions,
): AuctionDraftCheck {
  const errors: Partial<Record<AuctionDraftField, AuctionDraftErrorKey>> = {};

  const startingBid = parseMoneyInput(fields.startingBidInput);
  if (startingBid === null || startingBid <= 0) {
    errors.startingBid = 'invalidStartingBid';
  }

  const reserveText = fields.reservePriceInput.trim();
  const reserve = reserveText ? parseMoneyInput(reserveText) : null;
  if (reserveText) {
    if (reserve === null || reserve <= 0) {
      errors.reserve = 'invalidReserve';
    } else if (startingBid !== null && reserve < startingBid) {
      errors.reserve = 'reserveBelowBid';
    }
  }

  let buyNow: number | null = null;
  if (fields.buyNowEnabled) {
    buyNow = parseMoneyInput(fields.buyNowInput);
    if (buyNow === null || (startingBid !== null && buyNow <= startingBid)) {
      errors.buyNow = buyNow === null ? 'invalidBuyNow' : 'buyNowBelowBid';
    } else if (reserve !== null && reserve > buyNow) {
      errors.reserve = 'reserveAboveBuyNow';
    }
  }

  const incrementText = fields.minIncrementInput.trim();
  if (incrementText) {
    const increment = parseMoneyInput(incrementText);
    if (increment === null || increment <= 0) {
      errors.increment = 'invalidIncrement';
    } else if (increment > options.maxIncrementDisplay) {
      errors.increment = 'incrementTooLarge';
    }
  }

  const firstEntry =
    FIELD_ORDER.map((field) => (errors[field] ? { field, key: errors[field]! } : null))
      .find((entry) => entry !== null) ?? null;

  return {
    errors,
    firstError: firstEntry ?? null,
    canLaunch: firstEntry === null,
  };
}

export interface BuildAuctionPayloadOptions extends ValidateAuctionDraftOptions {
  /** Convert a display-currency amount into GBP. */
  toGbp: (amountDisplay: number) => number;
}

/**
 * Build the money amounts for the create call from the same inputs the
 * validator just approved. Callers still own listingId/timestamps/keys.
 * Returns null when the draft fails validation — never emit amounts the UI
 * didn't preview and approve.
 */
export function buildAuctionPayloadAmounts(
  fields: AuctionDraftFields,
  options: BuildAuctionPayloadOptions,
): AuctionPayloadAmounts | null {
  if (!validateAuctionDraft(fields, options).canLaunch) return null;

  const startingBid = parseMoneyInput(fields.startingBidInput)!;
  const reserveText = fields.reservePriceInput.trim();
  const incrementText = fields.minIncrementInput.trim();

  const startingBidGbp = options.toGbp(startingBid);

  let minIncrementGbp: number | undefined;
  if (incrementText) {
    minIncrementGbp = Math.round(options.toGbp(parseMoneyInput(incrementText)!) * 100) / 100;
  } else {
    minIncrementGbp = Math.round(options.toGbp(options.suggestedIncrementDisplay) * 100) / 100;
  }

  let reservePriceGbp: number | undefined;
  if (reserveText) {
    reservePriceGbp = options.toGbp(parseMoneyInput(reserveText)!);
  }

  let buyNowPriceGbp: number | undefined;
  if (fields.buyNowEnabled) {
    buyNowPriceGbp = options.toGbp(parseMoneyInput(fields.buyNowInput)!);
  }

  return { startingBidGbp, minIncrementGbp, reservePriceGbp, buyNowPriceGbp };
}

/**
 * Fingerprint the submitted fields so a stable idempotency key survives
 * retries while a changed draft always gets a fresh key.
 */
export function auctionDraftFingerprint(fields: AuctionDraftFields, extra: {
  listingId: string;
  startInMinutes: number;
  durationHours: number;
  /** G-13: the anti-sniping preset is part of the draft — toggling it
   *  must mint a fresh idempotency key like any other field edit. */
  antiSnipingMode?: string;
}): string {
  return [
    extra.listingId,
    extra.startInMinutes,
    extra.durationHours,
    extra.antiSnipingMode ?? '',
    fields.startingBidInput.trim(),
    fields.reservePriceInput.trim(),
    fields.buyNowEnabled ? '1' : '0',
    fields.buyNowInput.trim(),
    fields.minIncrementInput.trim(),
  ].join('|');
}

/**
 * Picker eligibility — only listings that can actually carry an auction
 * belong in the piece sheet. Anything already gone (sold), never really
 * published (draft), off the market (paused), still gated by risk
 * (risk_pending) or finished lifecycle rows (completed/ended) is excluded.
 * The screen filters upstream, so this is the shared rule for both the
 * options list and any route-param listingId check.
 */
export const AUCTION_PICKER_EXCLUDED_STATUSES: ReadonlySet<string> = new Set([
  'sold',
  'draft',
  'paused',
  'risk_pending',
  'completed',
  'ended',
]);

export function isAuctionPickerEligibleStatus(status: string | undefined | null): boolean {
  if (!status) return true; // an unsent/unclassified row stays eligible
  return !AUCTION_PICKER_EXCLUDED_STATUSES.has(status);
}

/** Route-param contract carried from the sell form's auction fields. */
export interface AuctionPrefillParams {
  /** Display-currency decimal string, verbatim from the sell input. */
  startingBid?: string;
  /** Display-currency decimal string, verbatim from the sell input. */
  reservePrice?: string;
  /** Duration in hours (e.g. 48). */
  auctionDurationHours?: number;
}

export interface AuctionPrefillSeed {
  startingBidInput?: string;
  reservePriceInput?: string;
  durationHours?: number;
}

/**
 * Read side of the sell→auction economics carry. Route params are
 * untrusted: a money field seeds only when it parses as a positive
 * decimal (parseMoneyInput); duration seeds only when it is a positive
 * finite number — including values not representable by the duration
 * chips (e.g. 48h leaves every chip unselected but still drives the
 * end-time math, which is honest). Anything absent or invalid leaves
 * the caller's existing defaults untouched.
 */
export function buildAuctionPrefillSeed(
  prefill: AuctionPrefillParams | undefined | null,
): AuctionPrefillSeed {
  const seed: AuctionPrefillSeed = {};
  if (!prefill) return seed;
  if (
    typeof prefill.startingBid === 'string' &&
    parseMoneyInput(prefill.startingBid) !== null
  ) {
    seed.startingBidInput = prefill.startingBid.trim();
  }
  if (
    typeof prefill.reservePrice === 'string' &&
    parseMoneyInput(prefill.reservePrice) !== null
  ) {
    seed.reservePriceInput = prefill.reservePrice.trim();
  }
  if (
    typeof prefill.auctionDurationHours === 'number' &&
    Number.isFinite(prefill.auctionDurationHours) &&
    prefill.auctionDurationHours > 0
  ) {
    seed.durationHours = prefill.auctionDurationHours;
  }
  return seed;
}
