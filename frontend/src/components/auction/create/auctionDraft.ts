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

// ── Launch-draft durability ──────────────────────────────────────────
// The launch draft (piece, timing, price ladder, reserve, Buy Now, anti-
// sniping policy) plus the (fingerprint → idempotency-key) pairing lived in
// useState/useRef only: a killed or backgrounded screen lost the draft, and
// — worse — lost the key that makes a retried launch after an ambiguous
// outcome safe. The persisted record below is the same draft the screen
// holds, keyed by the seller and stamped with the CURRENT fingerprint so a
// restored draft launches under the key the route already saw for it.

/** Anti-sniping presets the create screen offers — the persisted mode must
 *  be one of them (a renamed/removed preset must not restore). */
export type AuctionAntiSnipingMode = 'standard' | 'tight' | 'off';

/** Trailing-edge debounce for draft writes — the sell department's rhythm
 *  (useSellDraftPersistence): one write per typing pause, not per keystroke. */
export const AUCTION_DRAFT_PERSIST_DEBOUNCE_MS = 400;

/** AsyncStorage key for the launch draft. One record, guarded by the
 *  sellerId inside it — a second seller on the device never restores the
 *  first seller's draft (parseAuctionDraftSnapshot refuses the mismatch). */
export const AUCTION_DRAFT_STORAGE_KEY = '@thryftverse/auction_create_draft';

export interface AuctionDraftSnapshot {
  /** Record version — a future shape bump must not restore as this one. */
  v: 1;
  /** The seller the draft belongs to; restore refuses any other reader. */
  sellerId: string;
  fields: AuctionDraftFields;
  listingId: string;
  startInMinutes: number;
  durationHours: number;
  antiSnipingMode: AuctionAntiSnipingMode;
  /** Fingerprint of the fields above — the launch path mints the idempotency
   *  key per fingerprint, so the persisted pair is what keeps a retry of the
   *  same draft on the same key after a restart. */
  fingerprint: string;
  /** The key the launch path would send for `fingerprint`. */
  idempotencyKey: string;
  savedAt: number;
}

/**
 * The record's own gate: a draft is worth persisting when it names a piece
 * and carries a starting bid that parses. A screen with no selection holds
 * no recoverable intent — persisting it would only resurrect noise.
 */
export function isAuctionDraftPersistable(
  fields: AuctionDraftFields,
  listingId: string,
): boolean {
  if (!listingId) return false;
  const startingBid = parseMoneyInput(fields.startingBidInput);
  return startingBid !== null && startingBid > 0;
}

/**
 * Defensive read side. The record is this app's own write, but storage is
 * shared surface: a hand-edited, stale-version or other-seller record must
 * come back as null (the screen simply opens clean), never as coerced state
 * the launch path would then trust. Money fields ride back verbatim as text
 * — parsing belongs to the validation pass that already runs on every
 * keystroke — while the numbers the end-time math depends on must be real.
 */
export function parseAuctionDraftSnapshot(
  raw: unknown,
  readerSellerId: string | null | undefined,
): AuctionDraftSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.sellerId !== 'string' || !record.sellerId) return null;
  if (!readerSellerId || record.sellerId !== readerSellerId) return null;

  const fields = record.fields as Record<string, unknown> | undefined;
  if (!fields || typeof fields !== 'object') return null;
  const draftFields: AuctionDraftFields = {
    startingBidInput: typeof fields.startingBidInput === 'string' ? fields.startingBidInput : '',
    reservePriceInput: typeof fields.reservePriceInput === 'string' ? fields.reservePriceInput : '',
    buyNowEnabled: fields.buyNowEnabled === true,
    buyNowInput: typeof fields.buyNowInput === 'string' ? fields.buyNowInput : '',
    minIncrementInput: typeof fields.minIncrementInput === 'string' ? fields.minIncrementInput : '',
  };

  const listingId = typeof record.listingId === 'string' ? record.listingId : '';
  const startInMinutes = record.startInMinutes;
  const durationHours = record.durationHours;
  if (
    typeof startInMinutes !== 'number' || !Number.isFinite(startInMinutes) || startInMinutes < 0 ||
    typeof durationHours !== 'number' || !Number.isFinite(durationHours) || durationHours <= 0
  ) {
    return null;
  }
  if (
    record.antiSnipingMode !== 'standard' &&
    record.antiSnipingMode !== 'tight' &&
    record.antiSnipingMode !== 'off'
  ) {
    return null;
  }
  if (
    typeof record.fingerprint !== 'string' || !record.fingerprint ||
    typeof record.idempotencyKey !== 'string' || !record.idempotencyKey
  ) {
    return null;
  }

  // A restored draft must be a draft the launch path would accept as
  // meaningful — the same gate the writer applies.
  if (!isAuctionDraftPersistable(draftFields, listingId)) return null;

  return {
    v: 1,
    sellerId: record.sellerId,
    fields: draftFields,
    listingId,
    startInMinutes,
    durationHours,
    antiSnipingMode: record.antiSnipingMode,
    fingerprint: record.fingerprint,
    idempotencyKey: record.idempotencyKey,
    savedAt: typeof record.savedAt === 'number' && Number.isFinite(record.savedAt) ? record.savedAt : 0,
  };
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
