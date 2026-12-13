/**
 * Auction launch draft — input parsing, field validation and payload building.
 *
 * Everything money-sized is validated in the seller's display currency so the
 * numbers on screen are the numbers checked; conversion to GBP happens once,
 * in buildAuctionPayload, at the same call sites the screen already used.
 * Monotonic conversion means display-space comparisons are equivalent to the
 * GBP-space checks the launch path always enforced.
 *
 * One comparison is not display-space: which bid-step band an auction falls into. The tiers are
 * denominated in GBP — the currency a lot is stored and bid in — so the band is chosen from the
 * converted opening price, not from the number sitting in the field. Choosing it in display currency
 * sends a step the bid route then raises at bid time, and the ladder the seller was shown becomes a
 * promise the auction does not keep.
 */

import {
  defaultSellerBidIncrementGbp,
  resolveEffectiveBidIncrementGbp,
} from '../../../../../packages/domain/auctionBidIncrement';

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
  /** Always resolved: the seller's step, or the tier for the opening price when they left it blank. */
  minIncrementGbp: number;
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

function roundToPennies(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The two figures a bid step depends on, in GBP: the opening price the lot will carry and the step the
 * seller typed (null when the field was left blank). Both the payload and the on-screen preview take
 * them from here, so a rung cannot promise a step the launch does not send.
 */
function draftBidMoneyGbp(
  fields: AuctionDraftFields,
  toGbp: (amountDisplay: number) => number,
): { startingBidGbp: number; sellerStepGbp: number | null } | null {
  const startingBid = parseMoneyInput(fields.startingBidInput);
  if (startingBid === null || startingBid <= 0) return null;

  const incrementText = fields.minIncrementInput.trim();
  const sellerAmount = incrementText ? parseMoneyInput(incrementText) : null;

  return {
    startingBidGbp: toGbp(startingBid),
    sellerStepGbp: sellerAmount !== null && sellerAmount > 0 ? roundToPennies(toGbp(sellerAmount)) : null,
  };
}

export interface AuctionBidStepPreview {
  /** The opening price the lot will carry, in GBP. */
  readonly openingPriceGbp: number;
  /** The step the seller typed, in GBP. Null when they left the field alone. */
  readonly sellerStepGbp: number | null;
  /** The step the lot enforces at the opening price — the seller's step raised to the price tier where needed. */
  readonly enforcedStepGbp: number;
  /** True when the enforced step is higher than the one the seller entered. */
  readonly stepRaisedAboveSeller: boolean;
}

/**
 * What the bid ladder will really do at the opening price. The seller's step is a floor: the app never
 * lets a lot be outbid by less than the tier for its price, so the ladder shows the enforced step and —
 * when that is more than the seller asked for — says so instead of showing their number and quietly
 * enforcing a different one.
 */
export function resolveAuctionBidStepPreview(
  fields: AuctionDraftFields,
  options: { toGbp: (amountDisplay: number) => number },
): AuctionBidStepPreview | null {
  const money = draftBidMoneyGbp(fields, options.toGbp);
  if (!money) return null;

  const enforcedStepGbp = resolveEffectiveBidIncrementGbp({
    currentBidGbp: money.startingBidGbp,
    sellerMinIncrementGbp: money.sellerStepGbp,
  });

  return {
    openingPriceGbp: money.startingBidGbp,
    sellerStepGbp: money.sellerStepGbp,
    enforcedStepGbp,
    stepRaisedAboveSeller: money.sellerStepGbp !== null && enforcedStepGbp > money.sellerStepGbp,
  };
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

  const money = draftBidMoneyGbp(fields, options.toGbp);
  if (!money) return null;

  const reserveText = fields.reservePriceInput.trim();

  // A blank step field is not "no step": the lot carries the tier for its own opening price, which is
  // exactly what the ladder preview showed.
  const minIncrementGbp = money.sellerStepGbp ?? defaultSellerBidIncrementGbp(money.startingBidGbp);

  let reservePriceGbp: number | undefined;
  if (reserveText) {
    reservePriceGbp = options.toGbp(parseMoneyInput(reserveText)!);
  }

  let buyNowPriceGbp: number | undefined;
  if (fields.buyNowEnabled) {
    buyNowPriceGbp = options.toGbp(parseMoneyInput(fields.buyNowInput)!);
  }

  return { startingBidGbp: money.startingBidGbp, minIncrementGbp, reservePriceGbp, buyNowPriceGbp };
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
 * Picker eligibility — only listings that can actually carry an auction belong in the piece sheet.
 * The rule is the shared listing vocabulary's answer (packages/domain/listingStatus.js), asserted
 * against the lot engine's own eligibility guard on every domain run. It was hand-copied here, and
 * the copy had holes: 'deleted' and 'removed' were treated as eligible, so a row Inventory files
 * under Sold or shows as deleted could be offered as a lot the engine would refuse with
 * LISTING_NOT_ELIGIBLE. 'scheduled' was missing for the same reason.
 * The screen filters upstream, so this is the shared rule for both the options list and any
 * route-param listingId check.
 */
import { isAuctionPickerEligibleStatus } from '../../../../../packages/domain/listingStatus';

export { isAuctionPickerEligibleStatus };

/**
 * The one shape the piece picker actually reads: the identity, the cover media
 * and the catalogue price a row needs to be offered as a lot. It is deliberately
 * narrower than either Listing type in the app — the picker must not depend on
 * feed-tile or detail-payload contracts it does not use, and the screen narrows
 * wire rows into it honestly (a row without a stable id, title, price or owner
 * never becomes an option; see CreateAuctionScreen's mapping boundary).
 */
export interface AuctionPickerPiece {
  id: string;
  title: string;
  brand: string | null;
  images: string[];
  price: number;
  sellerId: string;
  /** The row's own lifecycle claim. Absent is not evidence of eligibility —
   *  the shared vocabulary decides, and the lot engine stays authoritative. */
  status?: string | null;
}

/**
 * The picker's option set, decided once: the acting seller's own rows that can carry an auction.
 *
 * Rows arrive from the seller's own inventory read (`GET /seller/listings`), never from the buyer
 * feed — a discovery projection can rank, dedupe or paginate a seller's own piece out of existence,
 * and a picker built on it silently loses inventory the seller can actually auction. The
 * sellerId guard here is the second wall on that source: even a payload that somehow carried
 * another seller's row is refused, because a buyer can never auction a piece they do not own.
 * Eligibility is the shared listing vocabulary's answer (see above); the lot engine stays
 * authoritative at write time.
 */
export function selectPickerListings(
  rows: readonly AuctionPickerPiece[],
  actingSellerId: string | undefined | null,
): AuctionPickerPiece[] {
  if (!actingSellerId) return [];
  return rows.filter(
    (row) => row.sellerId === actingSellerId && isAuctionPickerEligibleStatus(row.status),
  );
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
