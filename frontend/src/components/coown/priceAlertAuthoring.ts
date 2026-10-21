/**
 * The authoring rules of a Co-Own price alert, kept apart from the form and the submit
 * handler so the two cannot disagree about what a valid target is.
 *
 * An alert is stored as pence: `coown_price_alerts.target_price_gbp_minor` is a BIGINT
 * (106_user_settings_privacy.sql:56) and routes/coOwn.ts:819 requires a positive integer. The
 * evaluator compares that integer against a GBP price mark scaled by 100
 * (coOwnAlertEvaluatorHandler.ts:170,215-218). So a target is an amount in that currency's own
 * minor units: at most two decimal places, above zero, and no wider than the prices the market
 * can hold - a price is NUMERIC(14,2), so twelve integer digits is the largest target any stored
 * price could ever cross, and a wider one is accepted by the column and never triggers.
 *
 * The rule this replaced was a bare parseFloat of the field text, which re-wrote what the reader
 * typed. "1.234,56" - £1,234.56 written the way much of the world writes it - stopped at the comma and
 * produced 1.234, which the old handler scaled to 123: an alert stored at £1.23 for a target the reader
 * wrote as £1,234.56. "25.001" was rounded into a penny nobody entered. Rejecting with a reason either
 * keeps the number the reader wrote or tells them why it cannot be kept.
 *
 * Imports are limited to type-only declarations from the currency layer, and the module performs no
 * I/O on purpose: the authoring rule and the wording have to be shareable and testable without
 * dragging the API client into either side of the feature.
 */

import type { SupportedCurrencyCode } from '../../constants/currencies';
import { displayDiffersFromStoredCurrency, type CurrencyDisplayMode } from '../../utils/currency';

export type PriceAlertCondition = 'above' | 'below';

export type PriceAlertTargetReason = 'empty' | 'invalid' | 'too-precise' | 'not-positive';

export type PriceAlertTargetParse =
  | { ok: true; minorUnits: number }
  | { ok: false; reason: PriceAlertTargetReason };

const TARGET_PATTERN = /^\d{1,12}(?:\.\d{1,2})?$/;

export function parseAlertTargetPrice(text: string): PriceAlertTargetParse {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  // A leading minus is not a malformed number, it is a target below zero, and that deserves the
  // answer that names it. A leading plus is the same amount written carefully, so it is accepted.
  if (trimmed.startsWith('-')) return { ok: false, reason: 'not-positive' };
  const unsigned = trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;
  if (TARGET_PATTERN.test(unsigned)) {
    const value = Number(unsigned);
    if (!Number.isFinite(value) || value <= 0) return { ok: false, reason: 'not-positive' };
    // Exact: the pattern admits at most two decimal places, so this is the pence the reader wrote.
    return { ok: true, minorUnits: Math.round(value * 100) };
  }
  const parts = unsigned.split('.');
  // Only a run of digits past the point is a precision problem. A comma is a different convention
  // entirely, and the answer to that one is the format, not the number of decimal places.
  if (parts.length === 2 && /^\d{3,}$/.test(parts[1])) return { ok: false, reason: 'too-precise' };
  return { ok: false, reason: 'invalid' };
}

/** Why a target was refused, in the words the form shows under the field. */
export function alertTargetErrorCopy(reason: PriceAlertTargetReason): string {
  if (reason === 'too-precise') return 'Alert targets are set to the penny, like 25.00.';
  if (reason === 'not-positive') return 'Enter a target price above zero.';
  return 'Enter the target as a decimal price, like 25.00.';
}

/** The direction of an alert, phrased the same way everywhere the app describes one. */
export function alertDirectionPhrase(condition: PriceAlertCondition): string {
  return condition === 'above' ? 'rises above' : 'drops below';
}

/**
 * Whether a target is already satisfied by a price mark. The evaluator fires on the first pass whose
 * mark satisfies the condition, inclusive of equality, so "already met" is not an error - it is an
 * alert that will notify almost immediately, and the surface says so before it is created.
 */
export function isAlertTargetAlreadyMet(
  condition: PriceAlertCondition,
  targetMinorUnits: number,
  currentPriceMajor: number,
): boolean {
  const currentMinor = Math.round(currentPriceMajor * 100);
  if (!Number.isFinite(currentMinor) || !Number.isFinite(targetMinorUnits)) return false;
  return condition === 'above' ? currentMinor >= targetMinorUnits : currentMinor <= targetMinorUnits;
}

/* ─── What an alert says about itself ─────────────────────────────────────────
 *
 * A stored alert has a currency, a comparison basis and a direction, and every surface that shows one
 * has to state all three. These helpers are the single source for those statements so the creation
 * sheet, the alerts list and the delete confirmation cannot drift into describing three different
 * objects. The currency is not a caller's preference: `coown_price_alerts` stores pence in
 * `target_price_gbp_minor` and the evaluator compares that integer against a GBP price mark, so no
 * other denomination exists anywhere in the contract.
 *
 * eBay's price type is the model for the disclosure. The live REA read of
 * com.ebay.mobile.businesscomponent.itemcardparts.data.Price returns exactly three fields -
 * `amount: String`, `currency: String` and `isConverted: boolean` - so a price in that product travels
 * with the currency it is expressed in and a flag saying whether it was converted for display. Showing a
 * converted amount is not wrong; showing it without saying what it was converted from is.
 */

/** The currency an alert is denominated in. It is a fact of the schema, not a display choice. */
export const PRICE_ALERT_DENOMINATION: SupportedCurrencyCode = 'GBP';

/**
 * Whether the reader is being shown the alert in a unit other than the one it is stored in.
 *
 * `formatFromFiat` renders through the reader's display mode: 'ize' shows 1ZE units, 'both' shows 1ZE
 * beside the display currency, 'fiat' shows the display currency. Only a reader in fiat mode on the
 * alert's own denomination is seeing the stored amount as it is stored; every other reader needs the
 * denomination named, because the number on the row is no longer the number in the contract.
 */
export function alertNeedsDenominationNote(
  displayMode: CurrencyDisplayMode,
  currencyCode: SupportedCurrencyCode,
): boolean {
  // The rule is not the alert's own: it is the money module's, so an alert list and a
  // portfolio cannot disagree about when a rendered amount was translated.
  return displayDiffersFromStoredCurrency(PRICE_ALERT_DENOMINATION, displayMode, currencyCode);
}

/** The meta line naming the currency the target is stored in, beside the amount in that currency. */
export function alertDenominationNote(nativePriceText: string): string {
  return `${PRICE_ALERT_DENOMINATION} target · ${nativePriceText}`;
}

/**
 * The basis an alert is measured against, as the evaluator applies it: the last settled trade for the
 * asset, falling back to the asset's reference value while none has settled
 * (coOwnAlertEvaluatorHandler.ts:138-170). Naming only one half of that precedence - as "Last trade
 * price" did - describes a setting the product does not offer.
 */
export function alertBasisNote(): string {
  return 'Measured against its last settled trade or reference value';
}

/**
 * The same fact at the length an authoring surface can carry. A list row states the basis in one
 * scannable line; the sheet a user is writing the alert in spells the precedence out, because the
 * choice they are making depends on it. Both call this module so the two cannot drift apart.
 */
export function alertBasisExplanation(): string {
  return 'Alerts are compared against the last settled trade, or the asset’s reference value while none has settled.';
}

/**
 * The confirmation for removing an alert, quoting the target in the currency the alert is stored in
 * rather than the currency the list happened to render it in.
 */
export function alertDeleteCopy(condition: PriceAlertCondition, nativePriceText: string): string {
  return `It will stop notifying you when the price ${alertDirectionPhrase(condition)} ${nativePriceText}.`;
}

/**
 * What the row says out loud. A container's accessibility label replaces its children for a screen
 * reader, so it carries the same content the row draws - direction, the target in its own currency, and
 * the state - from the same strings the surface put on screen.
 */
export function alertRowSummary(
  condition: PriceAlertCondition,
  nativePriceText: string,
  stateText: string,
): string {
  return `Alert: ${alertDirectionPhrase(condition)} ${nativePriceText}. ${stateText}`;
}
