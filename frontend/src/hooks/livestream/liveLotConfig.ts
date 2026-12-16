/**
 * liveLotConfig — the host's per-lot money configuration for a broadcast.
 *
 * The lot engine schedules each lot with its own opening price (the
 * listing's price), an optional reserve and an optional fixed buy-now
 * price (`scheduleLotSchema` — migration 357); the open call then takes
 * the bidding window (`openLotSchema` — durationSeconds or closesAt).
 * This module is the setup phase's grammar for those fields: the same
 * money-validation rules the auction department's launch draft enforces
 * (buy-now above the opening price, reserve at or above it, reserve at or
 * below buy-now), expressed against the lot's own listing price instead
 * of a typed starting bid.
 *
 * The bid increment is deliberately NOT configurable here. The auction
 * department lets sellers set a step because the shared authority
 * (packages/domain/auctionBidIncrement) raises it to the price tier at
 * the standing price; the live lot engine stores and enforces a raw
 * `minIncrementMinor` with no tier grammar, and the engine is locked for
 * this surface. Shipping a host-set step would promise ladder behaviour
 * the live bid path does not apply — the engine's default stays the
 * honest default, and the viewer's bid sheet already states the enforced
 * step.
 */

import { parseMoneyInput } from '../../components/auction/create/auctionDraft';

/** Bidding-window presets the setup offers, in seconds (openLotSchema
 *  admits 5–3600; every preset sits inside). */
export const LIVE_LOT_WINDOW_PRESETS_SECONDS = [60, 180, 300, 600] as const;

/** The historical fixed open default — the fallback when a session was
 *  resumed without a configured window. The schedule stores no window and
 *  the engine keeps none, so a resumed show cannot recover one. */
export const FALLBACK_LOT_WINDOW_SECONDS = 60;

/** Per-listing money config as the host typed it. */
export interface LiveLotMoneyConfig {
  buyNowEnabled: boolean;
  buyNowInput: string;
  reserveInput: string;
}

/** The empty config a listing starts with — auction-only, no reserve. */
export const EMPTY_LOT_MONEY_CONFIG: LiveLotMoneyConfig = {
  buyNowEnabled: false,
  buyNowInput: '',
  reserveInput: '',
};

export type LiveLotTermsField = 'buyNow' | 'reserve';

export type LiveLotTermsErrorKey =
  | 'invalidBuyNow'
  | 'buyNowBelowListing'
  | 'invalidReserve'
  | 'reserveBelowListing'
  | 'reserveAboveBuyNow';

export interface LiveLotTermsCheck {
  errors: Partial<Record<LiveLotTermsField, LiveLotTermsErrorKey>>;
  valid: boolean;
}

/** Minor units for the schedule call — only the fields the host set. */
export interface LiveLotScheduleParams {
  buyNowPriceMinor?: number;
  reservePriceMinor?: number;
}

/** The submitted setup for a broadcast: validated per-listing schedule
 *  params plus the show's bidding window. */
export interface LiveSellerLotSetup {
  /** Keyed by listing id; a lot with no terms carries an empty params
   *  object (auction-only — the historical shape). */
  lots: Record<string, LiveLotScheduleParams>;
  /** Bidding window in seconds — sent as durationSeconds when a lot opens. */
  windowSeconds: number;
}

const toMinor = (gbp: number): number => Math.round(gbp * 100);

/**
 * Validate one lot's money config against its listing price. Mirrors the
 * auction department's draft rules: buy-now, when enabled, must parse and
 * sit above the opening price (a buy-now at or below the start is outrun
 * by the first accepted bid, which kills the affordance the engine's own
 * gate enforces); reserve is optional, must parse when set, and sits at
 * or above the opening price; when both are set, reserve stays at or
 * below buy-now.
 */
export function validateLiveLotTerms(
  config: LiveLotMoneyConfig,
  listingPriceGbp: number,
): LiveLotTermsCheck {
  const errors: Partial<Record<LiveLotTermsField, LiveLotTermsErrorKey>> = {};

  const buyNow = config.buyNowEnabled ? parseMoneyInput(config.buyNowInput) : null;
  if (config.buyNowEnabled) {
    if (buyNow === null || buyNow <= 0) {
      errors.buyNow = 'invalidBuyNow';
    } else if (buyNow <= listingPriceGbp) {
      errors.buyNow = 'buyNowBelowListing';
    }
  }

  const reserveText = config.reserveInput.trim();
  const reserve = reserveText ? parseMoneyInput(reserveText) : null;
  if (reserveText) {
    if (reserve === null || reserve <= 0) {
      errors.reserve = 'invalidReserve';
    } else if (reserve < listingPriceGbp) {
      errors.reserve = 'reserveBelowListing';
    } else if (buyNow !== null && errors.buyNow == null && reserve > buyNow) {
      errors.reserve = 'reserveAboveBuyNow';
    }
  }

  return { errors, valid: errors.buyNow == null && errors.reserve == null };
}

/**
 * Build the submitted setup from the form state — the same inputs the
 * validator just approved. Returns null when any selected lot's terms
 * fail validation: never submit money the UI didn't check.
 */
export function buildLiveSellerLotSetup(
  selected: ReadonlyArray<{ id: string; priceGbp: number }>,
  terms: Readonly<Record<string, LiveLotMoneyConfig>>,
  windowSeconds: number,
): LiveSellerLotSetup | null {
  const lots: Record<string, LiveLotScheduleParams> = {};
  for (const listing of selected) {
    const config = terms[listing.id] ?? EMPTY_LOT_MONEY_CONFIG;
    if (!validateLiveLotTerms(config, listing.priceGbp).valid) return null;

    const buyNow = config.buyNowEnabled ? parseMoneyInput(config.buyNowInput) : null;
    const reserve = config.reserveInput.trim() ? parseMoneyInput(config.reserveInput) : null;
    const params: LiveLotScheduleParams = {};
    if (buyNow !== null && buyNow > 0) params.buyNowPriceMinor = toMinor(buyNow);
    if (reserve !== null && reserve > 0) params.reservePriceMinor = toMinor(reserve);
    lots[listing.id] = params;
  }
  return { lots, windowSeconds };
}