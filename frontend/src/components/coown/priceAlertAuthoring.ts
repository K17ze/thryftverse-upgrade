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
 * Imports from the currency layer are pure functions only, and the module performs no I/O on purpose:
 * the authoring rule and the wording have to be shareable and testable without dragging the API client
 * or the reader's runtime language into either side of the feature. Where a rule needs to know who is
 * reading - a target entered in the conventions of the currency the contract stores - the caller passes
 * that locale in rather than the module reaching for it.
 */

import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import {
  displayDiffersFromStoredCurrency,
  formatFiatAmount,
  parseAmountInput,
  type CurrencyDisplayMode,
} from '../../utils/currency';

export type PriceAlertCondition = 'above' | 'below';

export type PriceAlertTargetReason = 'empty' | 'invalid' | 'too-precise' | 'not-positive';

export type PriceAlertTargetParse =
  | { ok: true; minorUnits: number }
  | { ok: false; reason: PriceAlertTargetReason };

/**
 * Read a target the reader typed into the minor units the column stores.
 *
 * The currency being parsed is not a caller's preference and it is not the reader's either: it is
 * `PRICE_ALERT_DENOMINATION`, because that is the currency the evaluator measures the target against.
 * A field that accepts "1.234,56" is accepting a number written in someone's conventions, and the only
 * conventions this contract can honour are the stored currency's.
 *
 * What the app prints for that currency, this reads - separators, symbol, spaces a keyboard actually
 * produces - through `parseAmountInput`, which is the same money module that drew the price above the
 * field. A reader who writes the amount in the conventions of the language they are reading in is
 * rescued, but only when the text is not a valid amount in the stored currency's conventions at all:
 * text that means one thing to the field and another thing to the reader is refused rather than
 * guessed at, because a guessed amount in a money field becomes an alert the reader did not ask for.
 * `readerLocale` is passed in by the caller for exactly that reason - the rule stays testable without
 * a runtime language.
 */
export function parseAlertTargetPrice(
  text: string,
  options: { readerLocale?: string } = {},
): PriceAlertTargetParse {
  const stored = parseAmountInput(text, { currency: PRICE_ALERT_DENOMINATION });
  if (stored.ok || stored.reason === 'empty' || stored.reason === 'not-positive') return stored;

  if (options.readerLocale) {
    const written = parseAmountInput(text, {
      currency: PRICE_ALERT_DENOMINATION,
      locale: options.readerLocale,
    });
    if (written.ok) return written;
  }
  return stored;
}

/** Why a target was refused, in the words the form shows under the field. */
export function alertTargetErrorCopy(reason: PriceAlertTargetReason): string {
  // The example in every sentence is produced by the money module for the currency the alert is
  // stored in, not typed out here. A hint showing a format the app does not use is a hint the reader
  // cannot copy: this one said "like 25.00" on a sheet that draws every price through the money
  // module, and it was the same sentence whether the target was refused for its separators or its
  // precision.
  const example = formatFiatAmount(25, PRICE_ALERT_DENOMINATION);
  if (reason === 'too-precise') return `Alerts are measured to the penny. Enter the target as ${example}, not finer.`;
  if (reason === 'not-positive') return `Enter a target price above zero, like ${example}.`;
  if (reason === 'empty') return `Enter a target price, like ${example}.`;
  return `This alert is measured in ${CURRENCIES[PRICE_ALERT_DENOMINATION].name} (${PRICE_ALERT_DENOMINATION}). Enter the target as ${example}.`;
}

/**
 * What the target field has to say when the sheet around it is drawn in a currency the contract
 * cannot hold a target in.
 *
 * The creation sheet declares the asset's denomination, and the row list names that denomination
 * whenever a stored amount has been translated for display. The entry field was the one place left
 * silent: its label and the price above it were in the asset's denomination while the value it
 * collected was stored as pence and compared against a GBP mark. A reader setting an alert on an
 * asset priced in another currency needs to be told which currency the trigger is measured in, in the
 * same terms the row list already uses.
 */
export function alertTargetCurrencyNote(declaredDenomination: string): string | null {
  if (declaredDenomination === PRICE_ALERT_DENOMINATION) return null;
  const stored = CURRENCIES[PRICE_ALERT_DENOMINATION];
  return `Targets are measured in ${stored.name} (${stored.code}), the currency this alert is checked against. This asset is priced in ${declaredDenomination}.`;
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
