/**
 * liveLotTerms — the host's per-lot money configuration for a broadcast.
 * Web port of mobile's hooks/livestream/liveLotConfig.ts (commit 6f6d2873c):
 * the lot engine schedules each lot with its own opening price (the
 * listing's price), an optional reserve and an optional fixed buy-now price
 * (`scheduleLotSchema` — migration 357); the open call then takes the
 * bidding window (`openLotSchema` — durationSeconds). This module is the
 * setup phase's grammar for those fields: the same money-validation rules
 * the auction department's launch draft enforces (buy-now above the opening
 * price, reserve at or above it, reserve at or below buy-now), expressed
 * against the lot's own listing price instead of a typed starting bid.
 *
 * Unit boundary — deliberate divergence from the native module: the web
 * service layer speaks GBP major units at its boundary (scheduleStreamLot
 * converts to the wire's minor units, same as `startPriceGbp`), so this
 * module validates and returns GBP majors too. The native module returns
 * minor units because its service takes minors directly. The ladder rules,
 * error keys and window presets are byte-ported; only the output unit
 * follows the web convention.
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

/** Strict money-input parse — the auction draft's grammar: digits with an
 *  optional decimal fraction (a comma decimal separator accepted). Anything
 *  else is not a price, never a coerced number. Mirrors native
 *  auctionDraft.parseMoneyInput, which the native lot ladder imports. */
export function parseMoneyInput(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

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

/** GBP majors for the schedule call — only the fields the host set. */
export interface LiveLotScheduleParams {
  buyNowPriceGbp?: number;
  reservePriceGbp?: number;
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
    if (buyNow !== null && buyNow > 0) params.buyNowPriceGbp = buyNow;
    if (reserve !== null && reserve > 0) params.reservePriceGbp = reserve;
    lots[listing.id] = params;
  }
  return { lots, windowSeconds };
}

// ── The show's configured bidding window — per-device client state. ─────
// The schedule stores no window and the engine keeps none (the same fact
// the native module's header states), so the window the host configured at
// compose time rides client-side: the lot controls send it as
// durationSeconds when lots open, and a device that never configured one
// falls back to the historical 60s default at open. Native holds this as
// per-app-session React state (its setup and lot panel share one screen);
// web persists it per session id so the compose page and the host console
// — separate routes — agree on the show's window.

const WINDOW_KEY = 'thryftverse.live.lotWindow.v1';

function readWindowStore(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(WINDOW_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      // openLotSchema admits 5–3600 — a stored value outside the engine's
      // contract is not evidence and falls back at open.
      if (typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 3600) {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** The window configured for a session on this device — null when this
 *  device never configured one (resumed show, another device, or a show
 *  created before the window grammar existed). The caller falls back to
 *  FALLBACK_LOT_WINDOW_SECONDS; nothing here invents a window. */
export function readConfiguredLotWindow(sessionId: string): number | null {
  const value = readWindowStore()[sessionId];
  return typeof value === 'number' ? value : null;
}

/** Commit the show's window at schedule time. Best-effort storage: a
 *  private-mode write that throws leaves the open falling back to the
 *  historical default, which is the honest degradation. */
export function writeConfiguredLotWindow(sessionId: string, windowSeconds: number): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readWindowStore();
    store[sessionId] = windowSeconds;
    window.localStorage.setItem(WINDOW_KEY, JSON.stringify(store));
  } catch {
    // best-effort
  }
}