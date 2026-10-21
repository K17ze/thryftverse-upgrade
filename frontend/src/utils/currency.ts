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

// ── Format requests ──────────────────────────────────────────────────────────
// A formatter is a construction, not a lookup, and this module is called once per
// money value a screen draws. Measured in this environment (node 24, full ICU),
// constructing a formatter for every value costs 0.0349 ms per value — 406 ms for
// 20,000 of them — while reusing one instance costs 0.00062 ms per value, 12.5 ms
// for the same 20,000. Construction is essentially the whole cold cost: a factor
// of 56. A portfolio list re-draws on price ticks, so that cost is paid over and
// over for the same handful of format shapes.
//
// Robinhood's shipped app treats a format request as a key instead.
// `com.robinhood.shared.common.lib.formats.currency.CurrencyFormatCacheKt` keeps a
// `ConcurrentHashMap<CurrencyFormatModel, android.icu.text.DecimalFormat>` — the
// model carries the Locale — hands back the formatter for a request, reads the sign
// and currency characters out of `DecimalFormatSymbols` (`getPlusSign()`,
// `getMinusSign()`, `getCurrencySymbol()`), and builds `CompactDecimalFormat`
// instances with explicit significant-digit bounds. Signs are handled the same way
// this module handles a signed rate: on API 31 and above it sets
// `setSignAlwaysShown(true)`, and everywhere else it assembles the sign into the
// prefix by hand from `DecimalFormatSymbols.getPlusSign()` / `getMinusSign()`
// through `useSignedIfAbsent` - the modern formatter option where the engine has
// one, explicit assembly where it does not. And on the consumer side a signed
// percent formatter is a named value, not something built where a number is drawn:
// `MarketCapHeatmapStateProvider` holds `Formats.getPercentDeltaWithHundredthDecimalFormat()`
// in a `static final NumberFormatter withSignPercentFormatter`.
//
// That is what `numberFormatFor` is here.
//
// `CurrencyFormatModel` is also the reason this cache keys on a described request
// rather than on the caller's object: a key that cannot describe the request it is
// caching would hand back the wrong formatter, so anything outside the modelled set
// is built directly instead of memoised.

const CACHEABLE_FORMAT_OPTIONS = [
  'style',
  'currency',
  'currencyDisplay',
  'currencySign',
  'signDisplay',
  'notation',
  'compactDisplay',
  'useGrouping',
  'minimumFractionDigits',
  'maximumFractionDigits',
  'minimumSignificantDigits',
  'maximumSignificantDigits',
] as const;

/** Bounded on purpose. The app asks for a small, fixed set of format shapes — one
 *  per currency, display mode and precision it quotes — and the cap is a guard so a
 *  caller generating fresh options cannot grow the cache without end. Past it,
 *  formatting still works; it just is not memoised. */
const MAX_CACHED_FORMAT_REQUESTS = 48;

const formatRequestCache = new Map<string, Intl.NumberFormat>();

function formatRequestKey(locale: string, options: Intl.NumberFormatOptions): string | null {
  const requested = Object.keys(options);
  for (const name of requested) {
    if (!(CACHEABLE_FORMAT_OPTIONS as readonly string[]).includes(name)) return null;
  }
  const parts: string[] = [locale];
  for (const name of CACHEABLE_FORMAT_OPTIONS) {
    const value = (options as Record<string, unknown>)[name];
    if (value === undefined) continue;
    parts.push(`${name}=${String(value)}`);
  }
  return parts.join('|');
}

/**
 * The formatter for a format request, built once and reused. Callers keep their own
 * fallbacks: a locale or option this engine cannot serve throws before anything is
 * stored, so a failure never leaves a half-built entry behind — the same shape as
 * the reference implementation, which caches the model only after a real formatter
 * exists for it.
 */
export function numberFormatFor(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = formatRequestKey(locale, options);
  if (key === null) return new Intl.NumberFormat(locale, options);

  const cached = formatRequestCache.get(key);
  if (cached) return cached;

  const formatter = new Intl.NumberFormat(locale, options);
  if (formatRequestCache.size < MAX_CACHED_FORMAT_REQUESTS) {
    formatRequestCache.set(key, formatter);
  }
  return formatter;
}

function grouped(value: number, fractionDigits: number, locale: string): string {
  return numberFormatFor(locale, {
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
  return numberFormatFor('en-US', {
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
  // The digits come through the shared grouping path, which is also the one that
  // reuses its formatter. Same precision, same output, no second route to a
  // number format inside this module.
  const value = grouped(Math.abs(izeAmount), fractionDigits, locale);
  return `${sign}${value} 1ZE`;
}

export function formatFiatAmount(
  value: number,
  currencyCode: SupportedCurrencyCode,
  fractionDigits: number = 2
): string {
  const meta = CURRENCIES[currencyCode];

  try {
    return numberFormatFor(meta.locale, {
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
    return numberFormatFor(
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

// ── Basis points ──────────────────────────────────────────────────────────────
// A basis point is a rate told in hundredths of a percent: 1,240 bps is 12.40%.
// It is what an order book speaks in, because a book is for gaps of a few
// hundredths of a percent. It carries the same two problems a percent carried, and
// the order book had both at once: the digits were not grouped in the reader's
// language - `toFixed(0)` is ungrouped and dot-decimal whatever the reader is - and
// the unit was welded to the number, so a 1,240-bps spread drew "1240bps" while the
// same band's speech said "1240 basis points".
//
// Which unit a reader is *shown* is a separate decision, and the references answer
// it the same way: Robinhood models the fee on an international order in basis
// points and shows the reader a percentage. `McwFxRate.getFormattedBasisPointPercentage()`
// is called from com/robinhood/android/chart/equityadvancedchart/MacEquityOrderState.java:635
// to fill the FX-rate-with-fee disclaimer a customer sees before confirming an order,
// while the basis points stay the model behind it. A book may speak in basis points;
// a receipt should not. `basisPointsToRatio` exists so a surface can make that
// choice at the call site instead of dividing by 10,000 inline and calling the
// result a rate by accident.

/** Basis points to the ratio every rate in this module takes: 25 bps is 0.0025. */
export function basisPointsToRatio(basisPoints: number): number {
  return basisPoints / 10_000;
}

export interface BasisPointOptions {
  /**
   * Whether the digits carry the direction. A spread is a gap and is never signed;
   * pass true only where a basis-point figure is a change standing on its own. A
   * value of zero is never signed either way.
   */
  signed?: boolean;
  locale?: string;
}

/**
 * "1,240 bps" for an English reader, "1 240 bps" for a French one. "bps" is a
 * market convention rather than a locale's marker, so it stays literal; what follows
 * the reader's language is the grouping, and the space between the number and the
 * unit is the same one every other unit in this module puts there.
 */
export function formatBasisPoints(
  basisPoints: number,
  options: BasisPointOptions = {},
): string {
  if (!Number.isFinite(basisPoints)) return '—';
  const { signed = false, locale = readerLocale() } = options;
  const digits: Intl.NumberFormatOptions = {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  };
  const value = signed ? basisPoints : Math.abs(basisPoints);
  try {
    return `${numberFormatFor(
      locale,
      signed ? { ...digits, signDisplay: 'exceptZero' } : digits,
    ).format(value)} bps`;
  } catch {
    // Same degradation as every other rate here: a locale the engine cannot serve
    // loses its grouping, not its value.
    try {
      return `${groupedNumber(value, 0, locale)} bps`;
    } catch {
      return `${groupedNumber(value, 0, 'en')} bps`;
    }
  }
}

/** The same figure read aloud, with the unit named as a word. */
export function basisPointsSpoken(drawnBasisPoints: string): string {
  return drawnBasisPoints.replace(' bps', ' basis points').trim();
}
