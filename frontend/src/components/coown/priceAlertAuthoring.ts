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
 * This module has no imports and no I/O on purpose: the authoring rule has to be testable and
 * shareable without dragging the API client into either side.
 */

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
