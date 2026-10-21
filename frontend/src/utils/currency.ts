import {
  CURRENCIES,
  DEFAULT_CURRENCY_CODE,
  type SupportedCurrencyCode,
} from '../constants/currencies';
import { readerLocale } from './readerLocale';

/**
 * Two separate decisions about formatting a number, and they are not the same decision.
 *
 * A currency's own convention belongs to the currency: JPY has no minor unit, INR groups in lakhs,
 * GBP writes £1,234.56. That is what formatFiatAmount and formatUsd do, through CURRENCIES[...].locale
 * and a fixed en-US USD format, and it is left alone here on purpose.
 *
 * The reader's language decides how a number *the reader is meant to read as their own* is grouped.
 * 1ZE is the platform's own unit and has no national convention to inherit, so it should follow the
 * language the user chose: a reader on Deutsch expects 1.234,50 and a reader on English expects
 * 1,234.50. Before this, three of these helpers used toFixed, which is dot-decimal and ungrouped for
 * every reader, and formatCoOwnIze defaulted to a hard-coded 'en-GB'.
 *
 * readerLocale lives in ./numberFormat, next to formatFullCount, so "what language is this reader
 * reading in" has one answer in this codebase rather than one per formatter.
 */

function grouped(value: number, fractionDigits: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * A number in the reader's own grouping, for surfaces where the unit is written somewhere else.
 *
 * formatCoOwnIze and formatAuctionIze put the unit in the string because the surface has nowhere else
 * to put it. A trading ladder is the opposite case: the order book's column header already reads
 * "Price · 1ZE", a depth chart's price labels sit under a chart whose axis says what the numbers are,
 * and an accessibility sentence names the unit itself. Those surfaces need the digits only - grouped,
 * with the reader's own decimal separator, at the precision the surface quotes to - and adding a second
 * unit into the text would put "1ZE" on every row of a ladder that already says what its rows are.
 *
 * eBay's shipped money API is shaped the same way: every method on `com.ebay.mobile.currency.CurrencyFormatter`
 * (7 methods, verified against com.ebay.mobile/base.apk through REA) takes `java.util.Locale` as a required
 * argument - `formatDisplay(CurrencyAmount, java.util.Locale, boolean, boolean)`,
 * `formatUserInput(EbayCurrency, java.util.Locale, Number, boolean)` and the matching
 * `parseUserInput(EbayCurrency, java.util.Locale, String)` - and Coinbase's display path is
 * `dr.a.b(long, Currency, Locale targetLocale)`, which builds
 * `NumberFormat.getCurrencyInstance(targetLocale)` and sets the symbol with `currency.getSymbol(targetLocale)`.
 * In both, the reader's locale is an argument the caller supplies, and the formatting itself lives in one
 * place the views use. `toFixed` is the other shape: dot-decimal and ungrouped whatever language the
 * reader is reading in.
 *
 * This decides no national currency convention. Money that belongs to a country goes through
 * formatFiatAmount, which takes its locale and its decimals from CURRENCIES.
 */
export function groupedNumber(
  value: number,
  fractionDigits: number = 2,
  locale: string = readerLocale(),
): string {
  if (!Number.isFinite(value)) return '—';
  return grouped(value, fractionDigits, locale);
}

export type { SupportedCurrencyCode };

export type CurrencyDisplayMode = 'ize' | 'fiat' | 'both';

export const IZE_DECIMALS = 6;
export const IZE_SYMBOL = '1ze';

// ── At-par model ──────────────────────────────────────────────────────
// 1 1ZE = $1.00 USD — always, at par. The platform fee is a transparent
// separate line item on load and withdraw, never hidden in the rate.
export const IZE_PER_USD = 1;

/** Convert a 1ZE amount to its USD equivalent at par (1 1ZE = $1). */
export function izeToUsd(izeAmount: number): number {
  return izeAmount / IZE_PER_USD;
}

/** Convert a USD amount to its 1ZE equivalent at par (1 1ZE = $1). */
export function usdToIze(usdAmount: number): number {
  return usdAmount * IZE_PER_USD;
}

/** Format a USD amount as a currency string (e.g. "$100.00"). */
export function formatUsd(amount: number, fractionDigits: number = 2): string {
  if (!Number.isFinite(amount)) return '$0.00';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amount);
}

export type FxRates = Record<SupportedCurrencyCode, number>;

export const DEFAULT_FX_RATES: FxRates = {
  GBP: CURRENCIES.GBP.fxRatePerUnit,
  USD: CURRENCIES.USD.fxRatePerUnit,
  EUR: CURRENCIES.EUR.fxRatePerUnit,
  NGN: CURRENCIES.NGN.fxRatePerUnit,
  JPY: CURRENCIES.JPY.fxRatePerUnit,
  CAD: CURRENCIES.CAD.fxRatePerUnit,
  AUD: CURRENCIES.AUD.fxRatePerUnit,
  AED: CURRENCIES.AED.fxRatePerUnit,
  INR: CURRENCIES.INR.fxRatePerUnit,
};

const FALLBACK_CURRENCY = DEFAULT_CURRENCY_CODE;

function getRate(currencyCode: SupportedCurrencyCode, fxRates?: Partial<FxRates>) {
  return fxRates?.[currencyCode] ?? DEFAULT_FX_RATES[currencyCode];
}

export function toFiat(
  izeAmount: number,
  currencyCode: SupportedCurrencyCode = FALLBACK_CURRENCY,
  fxRates?: Partial<FxRates>
): number {
  return izeAmount * getRate(currencyCode, fxRates);
}

export function toIze(
  fiatAmount: number,
  currencyCode: SupportedCurrencyCode = FALLBACK_CURRENCY,
  fxRates?: Partial<FxRates>
): number {
  const rate = getRate(currencyCode, fxRates);
  if (!rate) {
    return 0;
  }

  return fiatAmount / rate;
}

export function formatIzeAmount(
  value: number,
  fractionDigits: number = IZE_DECIMALS,
  locale: string = readerLocale(),
): string {
  return `${grouped(value, fractionDigits, locale)} ${IZE_SYMBOL}`;
}

// Auction display helper: two decimals and one uppercase suffix - "24.60 1ZE", "1.234,50 1ZE" for a
// reader on Deutsch. Grouping follows the reader's language; the precision and the single suffix do not.
// Full calculation precision preserved; caller passes the 1ZE amount.
// Stored values, bidding calculations, settlement, and API payloads unchanged.
export function formatAuctionIze(izeAmount: number, locale: string = readerLocale()): string {
  return `${grouped(izeAmount, 2, locale)} 1ZE`;
}

export function formatCoOwnIze(
  izeAmount: number,
  fractionDigits: number = 2,
  locale: string = readerLocale(),
): string {
  if (!Number.isFinite(izeAmount)) return `— 1ZE`;
  const sign = izeAmount < 0 ? '−' : '';
  const value = Math.abs(izeAmount).toLocaleString(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return `${sign}${value} 1ZE`;
}

export function formatFiatAmount(
  value: number,
  currencyCode: SupportedCurrencyCode,
  fractionDigits: number = 2
): string {
  const meta = CURRENCIES[currencyCode];

  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
  } catch {
    return `${meta.symbol}${value.toFixed(fractionDigits)}`;
  }
}

export interface FormatPriceParams {
  izeAmount: number;
  displayMode: CurrencyDisplayMode;
  currencyCode: SupportedCurrencyCode;
  fxRates?: Partial<FxRates>;
  fiatFractionDigits?: number;
  izeFractionDigits?: number;
}

export function formatPrice({
  izeAmount,
  displayMode,
  currencyCode,
  fxRates,
  fiatFractionDigits = 2,
  izeFractionDigits = 2,
}: FormatPriceParams): string {
  if (displayMode === 'ize') {
    return formatIzeAmount(izeAmount, izeFractionDigits);
  }

  const fiatValue = toFiat(izeAmount, currencyCode, fxRates);
  const fiatFormatted = formatFiatAmount(fiatValue, currencyCode, fiatFractionDigits);

  if (displayMode === 'fiat') {
    return fiatFormatted;
  }

  return `${formatIzeAmount(izeAmount, izeFractionDigits)} · ${fiatFormatted}`;
}

// ── Currency attribution ─────────────────────────────────────────────────────
// A stored value keeps the conventions of the currency it is stored in. A
// surface may convert it for browsing — into the reader's display currency, or
// into 1ZE units — but the number behind it is still the stored one, and a
// reader comparing two figures in the same screen has to be able to tell which
// unit they are reading. So the rule lives here, next to the conversion, and
// every financial surface asks the same question before it renders a value.
//
// Reference evidence (verified with REA against the eBay APK): item cards render
// through `CurrencyPresentationExtsKt.formatPrice(Price, CurrencyFormatter)`,
// which rebuilds a typed `CurrencyAmount(price.getAmount(), price.getCurrency())`
// and calls `formatDisplay(amount, locale, price.isConverted(), …)`, appending a
// marker only on the converted rendering. The unit travels with the number into
// the formatter, and a converted rendering says so. Thryftverse's money module
// is the equivalent boundary: it knows the stored currency, the display mode
// and the display currency, so it can say when a rendered amount was translated.
//
// `'both'` counts as translated even when the codes match: that mode prints 1ZE
// units alongside the currency amount, so the surface is not showing the stored
// unit on its own.

/**
 * A money renderer the caller has already bound to the currency a set of values
 * is stored in: it takes the stored amount in major units and returns the string
 * the reader is shown, in the reader's own currency or 1ZE units. Surfaces take
 * one of these as a prop instead of choosing a currency themselves, so a screen
 * cannot draw one figure in the stored currency and another in the reader's.
 */
export type BoundCurrencyRenderer = (amountInStoredCurrency: number) => string;

/** True when a surface is about to show a value in a unit other than the currency it is stored in. */
export function displayDiffersFromStoredCurrency(
  storedCurrency: SupportedCurrencyCode,
  displayMode: CurrencyDisplayMode,
  currencyCode: SupportedCurrencyCode,
): boolean {
  return !(displayMode === 'fiat' && currencyCode === storedCurrency);
}

/**
 * The line a surface shows above converted amounts, naming the currency the
 * values are actually held in. Returns null when no translation happens — a
 * reader already looking at the stored currency must not be told a conversion
 * occurred. Wording follows the app's existing disclosure voice for converted
 * amounts ("Bids are placed in GBP and automatically converted to your local
 * currency for display").
 */
export function storedCurrencyNote(
  storedCurrency: SupportedCurrencyCode,
  displayMode: CurrencyDisplayMode,
  currencyCode: SupportedCurrencyCode,
): string | null {
  if (!displayDiffersFromStoredCurrency(storedCurrency, displayMode, currencyCode)) {
    return null;
  }
  const shownUnits = displayMode === 'ize'
    ? '1ZE units'
    : displayMode === 'both'
      ? `1ZE units and ${currencyCode}`
      : currencyCode;
  return `Values here are held in ${storedCurrency} and converted to ${shownUnits} for display.`;
}

// ── Rates ────────────────────────────────────────────────────────────────────
// A rate carries no currency, but it carries a locale. What the percent marker
// is, whether a space sits before it, and where the decimal separator goes are
// properties of the reader's language, and the platform formatter is the only
// thing that knows them.
//
// Reference evidence, both from trees already extracted in this workspace:
//   - Coinbase's portfolio/quote rate formatter (`p022c9.b` in the coinbase
//     JADX tree) does `NumberFormat.getPercentInstance(Locale.getDefault())`,
//     `setMaximumFractionDigits(2)`, then formats `Math.abs(value)` and prefixes
//     U+25B2 / U+25BC (chars 8599 / 8600) for direction. The digits stay a
//     magnitude; direction lives outside them. Its sibling method builds
//     `NumberFormat.getCurrencyInstance(locale)` and falls back to a currency the
//     locale can actually name.
//   - eBay's `paymentinstruments.impl.compose.PercentageTextFieldKt` asks the
//     same platform formatter for `DecimalFormatSymbols.getPercent()` and
//     special-cases the U+00A0 (char 160) some locales place before the sign.
//   - The same Coinbase dexes ship `com.facebook.hermes.intl.PlatformNumber
//     FormatterICU`, which resolves `android.icu.text.NumberFormat` for a
//     `ULocale` and falls back to `en` when the engine cannot serve the one it
//     was asked for — locale fallback handled at the engine layer, on the very
//     runtime this app runs on.
// Verified in this environment: `Intl.NumberFormat('fr-FR', { style: 'percent' })`
// produces "12,4 %" with U+00A0 before the sign; `en-GB` produces "12.4%";
// `signDisplay: 'exceptZero'` gives "+12.4%" and leaves "0.0%" unsigned.
//
// What Thryftverse was doing instead is writing "pct" as a unit word, or
// `toFixed(n) + '%'`, which is dot-decimal and ASCII regardless of the reader —
// and, because the drawn string and the accessibility string were built
// separately with different roundings, the same rate was said two different ways
// on one row.

export interface RatePercentOptions {
  /**
   * Whether the digits themselves carry the direction. Pass true where the number
   * stands alone next to signed money; pass false where the surface already
   * states direction with an arrow, a glyph or a colour, and the number should
   * stay a magnitude — which is what Coinbase does with its ▲ / ▼ prefix.
   * A rate of zero is never signed, either way.
   */
  signed?: boolean;
  locale?: string;
}

/**
 * Write a ratio as a rate: 0.124 is "12.4%" for an English reader and "12,4 %"
 * for a French one, with the space that language puts before the sign. A ratio,
 * not a percentage number — callers that hold a percentage convert explicitly, so
 * the unit of the input is never a matter of convention at the call site.
 */
export function formatRatePercent(
  ratio: number,
  fractionDigits: number = 1,
  options: RatePercentOptions = {},
): string {
  if (!Number.isFinite(ratio)) return '—';
  const { signed = false, locale = readerLocale() } = options;
  const magnitude = Math.abs(ratio);
  const percentOptions: Intl.NumberFormatOptions = {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  };

  // An engine that cannot serve this locale, or this newer signing option, still
  // has to produce the same reading a supported engine would: the reader's
  // grouping, the marker, and direction only where the caller asked for it in the
  // digits. Resolving a locale the engine cannot handle down to one it can is
  // what Coinbase's shipped Hermes build does at the ICU layer
  // (`PlatformNumberFormatterICU` falls back to `en` rather than failing), so a
  // bad tag degrades the grouping, not the number.
  function fallbackPercent(formattingLocale: string): string {
    try {
      return `${groupedNumber(magnitude * 100, fractionDigits, formattingLocale)}%`;
    } catch {
      return `${groupedNumber(magnitude * 100, fractionDigits, 'en')}%`;
    }
  }

  try {
    return new Intl.NumberFormat(
      locale,
      signed ? { ...percentOptions, signDisplay: 'exceptZero' } : percentOptions,
    ).format(signed ? ratio : magnitude);
  } catch {
    const magnitudeText = fallbackPercent(locale);
    return signed && ratio > 0 ? `+${magnitudeText}` : magnitudeText;
  }
}

/**
 * The same rate read aloud. A symbol is for the eye: a screen reader should give
 * the unit as a word, and the value must be the one on the screen — same
 * rounding, same precision, no second rounding somewhere else in the component.
 * Surfaces use this to build their accessibility sentence from the string they
 * just drew, which is what "unrealised up 33.3 percent" means when the row
 * shows "33.3%": the direction is said in words because the colour and the sign
 * are not available to the ear.
 */
export function ratePercentSpoken(drawnRate: string): string {
  return drawnRate.replace('%', ' percent').replace(/\s+/g, ' ').trim();
}
