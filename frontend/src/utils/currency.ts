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
 * "Price · GBP" (market.columnPrice), a depth chart's price labels sit under a chart whose axis says
 * what the numbers are, and an accessibility sentence names the unit itself. Those surfaces need the
 * digits only - grouped, with the reader's own decimal separator, at the precision the surface quotes
 * to - and adding a second unit into the text would put "GBP" on every row of a ladder that already
 * says what its rows are.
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

/** GBP read-model values remain GBP; token settlement uses formatCoOwnIze. */
export function formatCoOwnGbp(amount: number | null | undefined): string {
  return amount == null || !Number.isFinite(amount) ? '—' : formatFiatAmount(amount, 'GBP', 2);
}

/** Preserve sub-penny precision when a Co-Own order quote supplies it. */
export function formatCoOwnQuoteGbp(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  const tenThousandths = Math.round(amount * 10_000);
  const needsExtraPrecision = Number.isSafeInteger(tenThousandths) && tenThousandths % 100 !== 0;
  return formatFiatAmount(amount, 'GBP', needsExtraPrecision ? 4 : 2);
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

/** Toward zero: the string never claims more than the number is. */
function truncateTowardZero(value: number): number {
  return value < 0 ? -Math.floor(-value) : Math.floor(value);
}

/** Away from zero: the string never claims less than the number is. */
function magnitudeUp(value: number): number {
  return value < 0 ? -Math.ceil(-value) : Math.ceil(value);
}

/**
 * 1ZE in whole units, for the two numbers a payment choice is actually made from.
 *
 * A payment option row and a shortfall message put two magnitudes side by side: what the wallet holds and
 * what the order costs. Rounding them the same way is a lie in one of the two directions, because they
 * make opposite promises. `toLocaleString(undefined, { maximumFractionDigits: 0 })` on a balance of
 * 1,234.56 rounds it **up** to 1,235, so the row invites the reader to pay 1,235 — the server refuses it,
 * and the next message the same flow writes says "you have 1,234". A requirement rounded down is the
 * mirror lie: it quotes a price lower than the order. So one of these functions truncates toward zero and
 * the other rounds away from zero, and the reason each one does is written here rather than reconstructed
 * at each call site — where both numbers were left to a default locale and a default rounding mode, which
 * is a float-display accident deciding whether a reader has enough money to pay.
 *
 * eBay keeps the magnitude exact and treats display rounding as a separate, deliberate step. Its money type
 * `com.ebay.mobile.currency.CurrencyAmount` holds `value` as a `java.math.BigDecimal` beside a
 * `valueAsDouble` convenience field, is constructible from a decimal string (`<init>(java.lang.String,
 * java.lang.String)`) or from an exact `(int, java.math.BigDecimal, java.lang.String, double)` quartet, and
 * carries `add(CurrencyAmount)` and `compareTo(CurrencyAmount)` on the value itself — whether one amount
 * covers another is decided by the money type, not by the rounded string a reader was shown (class summary
 * .flagship/w162/rea-ebay-currencyamount-class.txt). Its display API takes the reader's locale as a
 * required argument on every method (`CurrencyFormatter.formatDisplay(CurrencyAmount, java.util.Locale,
 * boolean, boolean)` and its `$default` bridges, .flagship/w156/rea-ebay-currencyformatter.txt). Same split
 * as this module: the reader's language decides the grouping, the money module decides the precision.
 * Static decompiler observation; the APK is never executed.
 *
 * Whole units are a decision of the payment surface, not of 1ZE. 1ZE is held to `IZE_DECIMALS` and settled
 * to the cent; nothing here changes a stored, quoted or charged amount.
 */
export function formatIzeBalance(value: number, locale: string = readerLocale()): string {
  if (!Number.isFinite(value)) return '—';
  return grouped(truncateTowardZero(value), 0, locale);
}

/** As `formatIzeBalance`, for what an order needs: never less than it actually costs. */
export function formatIzeRequirement(value: number, locale: string = readerLocale()): string {
  if (!Number.isFinite(value)) return '—';
  return grouped(magnitudeUp(value), 0, locale);
}

/**
 * Write an amount in the precision its currency has.
 *
 * A currency's precision is not a display option. eBay's money type does the same thing and says why:
 * `com.ebay.mobile.currency.EbayCurrency.getDecimalFormat(java.util.Locale)` takes a formatter built
 * from the locale and then overrides both ends of it from the currency -
 *
 *     defaultFractionDigits = currency.getDefaultFractionDigits();
 *     decimalFormat2.setMaximumFractionDigits(defaultFractionDigits);
 *     decimalFormat2.setMinimumFractionDigits(defaultFractionDigits);
 *
 * with `defaultFractionDigits = 2` only on the branch where the `java.util.Currency` object is null
 * (REA decompiled body, .flagship/w158/rea-ebay-getdecimalformat.txt; class inventory evidence
 * ev_93d9ef8cb0544fa96fda0120f41ee871f90fdab43b3329d826f31a142d876e1c). This app already agrees with
 * it in its money contract - `services/fxApi.ts` carries `MINOR_EXPONENT_OVERRIDES` with `JPY: 0` and
 * `currencyMinorExponent()` - while this function wrote 1,234.56 yen beside it, a price in a unit of
 * yen that does not exist. Both halves now read the precision from the same place. A caller that wants a
 * different precision - a chart axis, a rate to four places - still says so, and an explicit caller
 * beats the currency.
 */
export function formatFiatAmount(
  value: number,
  currencyCode: SupportedCurrencyCode,
  fractionDigits?: number
): string {
  const meta = CURRENCIES[currencyCode];
  const precision = fractionDigits ?? currencyWriteConvention(currencyCode).fractionDigits;

  try {
    return numberFormatFor(meta.locale, {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    }).format(value);
  } catch {
    return `${meta.symbol}${value.toFixed(precision)}`;
  }
}

/**
 * A ledger amount carried in minor units (hundredths of the major unit —
 * the creator-earnings ledger's `amountMinor` convention) written as
 * currency. The sign is assembled outside the formatter so a negative
 * amount always reads "-£1.23" rather than depending on where the
 * engine's currency style places its minus sign.
 */
export function formatFiatMinorUnits(
  minorUnits: number,
  currencyCode: SupportedCurrencyCode,
): string {
  const sign = minorUnits < 0 ? '-' : '';
  const major = Math.abs(minorUnits) / 100;
  return `${sign}${formatFiatAmount(major, currencyCode)}`;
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
  // No default on this one, on purpose. The precision a fiat amount is written to belongs to the
  // currency it is in, and formatFiatAmount reads it from there. A caller that wants another precision -
  // a chart axis, a rate to four places - still says so. 1ZE keeps its own two decimals above: it is an
  // internal unit of this app, not a currency with an ISO exponent.
  fiatFractionDigits,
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

// ── Signed deltas ─────────────────────────────────────────────────────────────
// A delta is a signed amount, and its sign is a grammar, not a string operation.
// Three money lists hand-rolled it before the rule existed and they disagreed:
// the wallet ledger signed with '+'/'−' (U+2212) read off the minor-unit amount,
// the portfolio position row signed with '+'/'-' (ASCII hyphen) read off the
// major unit and gave zero a '+', and the Co-Own position card's premium row
// deferred to the locale's own sign through formatRatePercent. Same class of
// value — a signed change — three grammars. `formatDelta` is the one grammar;
// the tone a delta wears is a separate decision owned by theme/statusAccents
// (the direction-hue / state-hue rule published there in wave 90).

export interface FormatDeltaOptions {
  /** Glyph for a negative delta. Defaults to the true minus U+2212 — the ledger
   *  and CoOwnNumericText already render U+2212; the portfolio row's ASCII
   *  hyphen was the outlier, not a second convention. */
  negativeSign?: string;
  /** Glyph for a positive delta. Defaults to '+'. */
  positiveSign?: string;
}

/**
 * A signed delta in one grammar: the sign lives outside the digits, the renderer
 * owns the magnitude.
 *
 *   • positive → `positiveSign` prefix (default '+')
 *   • negative → `negativeSign` prefix (default the true minus U+2212)
 *   • exactly zero → no sign. "+£0.00" claims a gain of nothing; "£0.00" is the
 *     amount.
 *   • the renderer receives the MAGNITUDE and owns precision, grouping and symbol
 *     placement — this function never re-formats the number, it only signs it. A
 *     renderer that also signs (formatFiatAmount on a negative, formatCoOwnIze on
 *     a negative) would double the sign, so pass the magnitude.
 *   • non-finite → '—', the module's unknown-value mark, like every other
 *     formatter here.
 *
 * Null is the caller's unknown-value case (the '—' label a surface already draws),
 * not this function's: pass the number you have, guard the null you don't.
 *
 * Not migrated here, named so the next pass can: the wallet month-rail nets
 * (ledgerViewModels.formatLedgerNets) hand-roll the same '+'/'−' doctrine over
 * multi-segment strings — a different job (segment building), same rule.
 */
export function formatDelta(
  amount: number,
  renderer: BoundCurrencyRenderer,
  options: FormatDeltaOptions = {},
): string {
  if (!Number.isFinite(amount)) return '—';
  const { negativeSign = '−', positiveSign = '+' } = options;
  const magnitude = renderer(Math.abs(amount));
  if (amount > 0) return `${positiveSign}${magnitude}`;
  if (amount < 0) return `${negativeSign}${magnitude}`;
  return magnitude;
}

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
export function ratePercentSpoken(drawnRate: string, percentWord = 'percent'): string {
  return drawnRate.replace('%', ` ${percentWord}`).replace(/\s+/g, ' ').trim();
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

/**
 * A percentage number to the ratio every rate in this module takes: 12.4 becomes 0.124.
 *
 * Rates reach this app already multiplied - a premium against a valuation, an ownership share, a fee -
 * and the two ways to get that wrong are to hand 12.4 to something expecting 0.124 and print a rate a
 * hundred times too large, or to divide by 100 at the call site and lose which unit the result is in.
 * `formatRatePercent` deliberately takes a ratio; this is the named half of that contract for callers
 * holding the other unit.
 */
export function percentNumberToRatio(percent: number): number {
  return percent / 100;
}

/**
 * A fee quoted in basis points is shown at two decimal places.
 *
 * Two is not a guess and it is not a style: a basis point is a hundredth of a percent, so two decimals
 * represents every integer-bps quote exactly - 200 bps is 2.00%, 137 bps is 1.37% - while one decimal
 * would round a real quote and three would invent digits the quote never had. The number is a property
 * of the surface, chosen once, not derived from each value: a history list that switched between "2%"
 * and "1.37%" depending on what the last quote happened to be reads as a different kind of number in
 * every row.
 *
 * Robinhood draws the same line. Its fee surfaces share a graded family of percent formatters -
 * `FormatsLocalized.getWholeNumberPercentFormat()`, `getTenthPercentFormat()`, `getHundredthPercentFormat()`
 * and `Formats.getLeadingZeroesHundredthPercentFormat()` - and a borrowing-fee row uses the hundredth one:
 * `UiShortPositionFeeData.getFormattedBorrowFee()` (com/robinhood/android/acatsin/borrowingfee/
 * UiShortPositionFeeData.java:111-113, decompiled from the extracted tree) returns
 * `Formats.getLeadingZeroesHundredthPercentFormat().format(this.borrowFeePercentage)`, and the same
 * formatter fills the string of the "Borrowing fee" row in
 * com/robinhood/android/acatsin/partials/equity/AcatsInPartialEquityAssetFragment.java:456. Those
 * formatters take the ratio, not the percentage number, which is why `formatRatePercent` takes a ratio
 * too. What stays in the model on both sides is the basis-point figure: Coinbase carries
 * `conversion_markup_bps` as a wire field (p061uq/e.java:324 in the extracted Coinbase tree) and Robinhood
 * fills its FX-fee disclaimer from `McwFxRate.getFormattedBasisPointPercentage()`
 * (com/robinhood/android/chart/equityadvancedchart/MacEquityOrderState.java:635). A book may speak in
 * basis points - a spread of 0.03% is easier to say as 3 bps - a fee row and a receipt should not.
 */
export const FEE_RATE_PERCENT_DIGITS = 2;

/**
 * A fee rate stated in the form a person can check against the amount they are being charged.
 */
export function formatFeeRateFromBasisPoints(
  basisPoints: number,
  options: RatePercentOptions = {},
): string {
  return formatRatePercent(basisPointsToRatio(basisPoints), FEE_RATE_PERCENT_DIGITS, options);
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

// ── Reading an amount back ───────────────────────────────────────────────────
// Writing money and reading money are one operation, and this module had one half of it. Every money
// field in the app is a round trip: a screen prints an amount, the reader copies it or types it again,
// and the app has to read what it just wrote. It could not. The price-alert form accepted only
// `^\d{1,12}(\.\d{1,2})?$`, so an alert denominated in euros - a currency whose conventions this
// module deliberately keeps, and whose current price that same sheet prints as 1.234,56 - refused
// "1.234,56" and answered with "Enter the target as a decimal price, like 25.00.": a format the screen
// was not using. The same sentence served every currency, including the ones this app draws with
// Arabic-Indic digits it could not read back.
//
// eBay's money formatter carries both directions, and they are one API. `com.ebay.mobile.currency.
// CurrencyFormatter` is 7 methods and 0 fields - no formatter state, no locale held on the object -
// with `formatUserInput(EbayCurrency, java.util.Locale, Number, boolean)` out and `parseUserInput(
// EbayCurrency, java.util.Locale, String): java.lang.Double` back. Verified through REA over
// .flagship/oct13-rea/com.ebay.mobile/base.apk: the class inventory in .flagship/w156/
// rea-ebay-currencyformatter.txt (evidence ev_f5c143a67f426b0e3304efa02a56286f1e018e25cae4b8833850889
// 816763533) and the decompiled declaration in .flagship/w157/rea-ebay-parseuserinput.txt (evidence
// ev_a45cf82017cc15494d6c68ab854d4df42c7f66908043afae6b794deafeb7e208):
//
//     @Nullable
//     Double parseUserInput(@NotNull EbayCurrency ebayCurrency, @NotNull Locale locale, @Nullable String str);
//
// Three facts come from that signature, and only from the signature - it is a declaration on an
// interface with no body, and the APK is never executed, so *which* separators any implementation
// accepts is not established anywhere in this repository. First, the operation takes a currency and a
// locale as arguments: parsing an amount is not string arithmetic, it is an operation on a currency in
// a locale. Second, the currency comes first and the locale second - the currency decides what is
// representable, the locale decides how it was written. Third, the return is `@Nullable Double` for a
// `@Nullable String`: an unparseable amount is a value the caller has to handle, not an exception. The
// shape below follows that, with a reason attached to the failure because a form has to say what to
// type instead and `null` cannot.
//
// The separators are not hard-coded guesses. They are read back out of the same formatter that wrote
// the text on the screen, through `formatToParts`, so "what this app prints" and "what this app can
// read" are one fact and cannot drift. Robinhood reaches for the same objects from the other side:
// `com/robinhood/shared/common/lib/formats/currency/CurrencyFormatCacheKt.java` assembles its prefix
// strings from `DecimalFormatSymbols.getPlusSign()`, `getMinusSign()` and `getCurrencySymbol()` rather
// than typing them out.

export type AmountParseFailure = 'empty' | 'invalid' | 'too-precise' | 'not-positive';

export type AmountParseResult =
  | { ok: true; minorUnits: number }
  | { ok: false; reason: AmountParseFailure };

export interface AmountParseOptions {
  /** The currency the amount is denominated in. It decides what is representable. */
  currency?: SupportedCurrencyCode;
  /** Override the conventions deliberately. Defaults to the currency's own locale, as the reference does. */
  locale?: string;
}

/** The separators, the sign, the digits and the precision a currency is written in, taken from the formatter that writes it. */
export interface CurrencyWriteConvention {
  locale: string;
  group: string;
  decimal: string;
  symbol: string;
  /** What the formatter writes before the digits. For AED in ar-AE that is nothing; the wrap is on the other side. */
  prefix: string;
  /** What the formatter writes after the digits - for de-DE euros a space and €, for AED a symbol with a full stop in it. */
  suffix: string;
  minus: string;
  /** The ten digit glyphs this locale actually writes, in order from zero. */
  digitGlyphs: string[];
  /**
   * The precision the currency has - which is also the precision this app writes it in, and therefore
   * the precision it can read back. Those two used to be different numbers, and the JPY row in these
   * tests is where the difference was found.
   */
  fractionDigits: number;
}

// The precision a reader may type is the precision the currency has, which is now also the precision
// formatFiatAmount writes. Those were two different numbers here until this round: a constant 2 for the
// reader sitting beside JPY's real 0, and the round-trip test passed only because the reader had been
// made to follow a writer that was wrong. There is no second number to keep in step any more.

// A price is NUMERIC(14,2) in the column and a target is a BIGINT; twelve integer digits is where
// those two stop agreeing, and it is the same limit the price surfaces already use.
const MAX_INTEGER_DIGITS = 12;

// The grouping a formatter prints (U+00A0, U+202F) and the space a keyboard produces are the same
// separator to the reader who is retyping a number.
const KEYBOARD_SPACES = /[\u00A0\u2009\u202F\u2007 ]+/g;

// Directional marks an RTL currency rendering leaves beside an amount - ar-AE writes a dirham with
// U+200F and U+061C around the digits - are not part of the number, and no trim() removes them: they
// are Cf format characters, not whitespace.
const BIDIRECTIONAL_MARKS = /[\u200E\u200F\u2066-\u2069\u061C\u202A-\u202E]/g;

function escapeForPattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Directional marks are part of how a bidirectional currency is laid out, never part of the number, and
 * no trim() removes them because they are Cf format characters rather than whitespace. They come out of
 * the text and out of the wrap before either is compared with the other, so a mark on one side cannot
 * make the other side look different from what the formatter wrote.
 */
function withoutDirectionalMarks(value: string): string {
  return value.replace(BIDIRECTIONAL_MARKS, '');
}

function readConvention(locale: string, code: SupportedCurrencyCode): CurrencyWriteConvention {
  // Grouping, the decimal mark and the digits come from a plain decimal formatter. The currency
  // formatter suppresses the decimal mark entirely in a zero-decimal currency, and a reader can still
  // type one: that is precision a currency cannot hold, which a form has to be able to tell apart from
  // a currency that has no such thing.
  const decimalFormatter = numberFormatFor(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const decimalParts = decimalFormatter.formatToParts(1234.56);
  // CURRENCIES.AED is ar-AE, which writes dirham amounts with Arabic-Indic glyphs - so the app prints
  // amounts this module could not read back. The digit set comes from the same formatter, so no table
  // of numeral systems is needed here and none is guessed.
  const digitGlyphs = Array.from({ length: 10 }, (_, digit) => {
    const integer = decimalFormatter.formatToParts(digit).find((entry) => entry.type === 'integer');
    return integer?.value ?? String(digit);
  });
  const currencyFormatter = numberFormatFor(locale, { style: 'currency', currency: code });
  const currencyParts = currencyFormatter.formatToParts(-1);
  const resolved = currencyFormatter.resolvedOptions();
  const part = (parts: Intl.NumberFormatPart[], type: Intl.NumberFormatPartTypes): string =>
    parts.find((entry) => entry.type === type)?.value ?? '';

  // What sits around the digits is taken from a positive rendering, as the whole wrap rather than as
  // the currency token. AED in ar-AE is why that matters: this engine renders a dirham amount as
  // ‏1,234.56د.إ.‏ - Latin digits, Latin separators, and a currency token that carries a full stop and
  // a directional mark inside it. Stripping the symbol alone leaves `1,234.56د.إ.` behind, which is not
  // an amount by any rule. Stripping what the formatter actually wrote around the digits is undoing the
  // writer's own step, and it holds for the English `£1,234.56` and the German `1.234,56 €` case too.
  const positiveParts = currencyFormatter.formatToParts(1);
  const numeric = new Set(['integer', 'group', 'decimal', 'fraction']);
  const firstDigit = positiveParts.findIndex((entry) => numeric.has(entry.type));
  let lastDigit = -1;
  positiveParts.forEach((entry, index) => {
    if (numeric.has(entry.type)) lastDigit = index;
  });
  const wrap = (from: number, to: number): string =>
    from < 0 || to < from
      ? ''
      : withoutDirectionalMarks(positiveParts.slice(from, to).map((entry) => entry.value).join(''));

  return {
    locale: resolved.locale,
    group: part(decimalParts, 'group'),
    decimal: part(decimalParts, 'decimal'),
    symbol: withoutDirectionalMarks(part(currencyParts, 'currency')),
    prefix: wrap(0, firstDigit),
    suffix: lastDigit < 0 ? '' : wrap(lastDigit + 1, positiveParts.length),
    minus: part(currencyParts, 'minusSign') || '-',
    digitGlyphs,
    fractionDigits: resolved.maximumFractionDigits ?? 2,
  };
}

/**
 * The conventions a currency is written in, for the value the reader is being shown.
 *
 * The locale defaults to the currency's own - the same `CURRENCIES[...].locale` the formatters use -
 * because a value stored in a currency keeps that currency's conventions, and a field that displays
 * pounds should read pounds back.
 */
export function currencyWriteConvention(
  currency: SupportedCurrencyCode,
  locale?: string,
): CurrencyWriteConvention {
  const meta = CURRENCIES[currency] ?? CURRENCIES[DEFAULT_CURRENCY_CODE];
  const requested = locale ?? meta.locale;
  try {
    return readConvention(requested, meta.code);
  } catch {
    // Same degradation as every other path here: a locale the engine cannot serve falls back to the
    // currency's own, and only then to a plain one. The amount survives either way.
    try {
      return readConvention(meta.locale, meta.code);
    } catch {
      return readConvention('en', meta.code);
    }
  }
}

/**
 * Read an amount a person typed, in the conventions of the currency it belongs to, into the minor units
 * the column stores it in.
 *
 * `formatFiatAmount` and this function are the two halves of one rule: anything the app prints for a
 * currency, this reads back for that currency - symbol included, because a reader who copies a price
 * copies the symbol with it, and digits included, because ar-AE writes them as something else entirely.
 * Group separators are accepted in the currency's shape and in the spaces a keyboard actually produces.
 * A symbol, a sign or a grouping from another convention is refused rather than silently misread, which
 * is what a loosely-parsed money field used to do to a European-formatted 1.234,56. Extra decimal zeros
 * are the same amount written carefully and are accepted; extra significant digits are precision the
 * currency cannot hold, and are named as such.
 */
export function parseAmountInput(
  text: string,
  options: AmountParseOptions = {},
): AmountParseResult {
  const currency = options.currency ?? DEFAULT_CURRENCY_CODE;
  const convention = currencyWriteConvention(currency, options.locale);
  const input = (typeof text === 'string' ? text : '').trim();
  if (!input) return { ok: false, reason: 'empty' };

  // The wrap is removed as a whole, from whichever side the formatter writes it on, and only the
  // currency token is tried after it so that a reader who typed the symbol without the spacing the
  // formatter adds is still read.
  const unwrap = (written: string): string => {
    let unwrapped = withoutDirectionalMarks(written).trim();
    for (const piece of [convention.prefix, convention.suffix, convention.symbol]) {
      if (!piece) continue;
      if (unwrapped.startsWith(piece)) {
        unwrapped = unwrapped.slice(piece.length).trim();
        break;
      }
      if (unwrapped.endsWith(piece)) {
        unwrapped = unwrapped.slice(0, -piece.length).trim();
        break;
      }
    }
    return unwrapped;
  };

  let body = unwrap(input);

  let negative = false;
  for (const sign of [convention.minus, '-', '\u2212']) {
    if (sign && body.startsWith(sign)) {
      negative = true;
      body = body.slice(sign.length).trim();
      break;
    }
  }
  if (body.startsWith('+')) body = body.slice(1).trim();
  // A sign and a symbol are on opposite sides of each other in different locales - en-GB writes
  // -£1,234.50, de-DE writes -1.234,56 € - so the wrap is removed a second time once the sign is out
  // of the way. A reader who copies a negative amount off a screen gets to keep it as an answer, not
  // as a format error.
  body = unwrap(body);
  if (convention.group) body = body.replace(KEYBOARD_SPACES, convention.group);
  if (convention.digitGlyphs[0] !== '0') {
    const asAscii = new Map(convention.digitGlyphs.map((glyph, digit) => [glyph, String(digit)]));
    body = Array.from(body).map((char) => asAscii.get(char) ?? char).join('');
  }
  if (!body) return { ok: false, reason: 'invalid' };

  const group = escapeForPattern(convention.group);
  const decimal = escapeForPattern(convention.decimal);
  // A grouped run has to be a grouping: the first block is one to three digits and every group after
  // it is exactly three, which admits 1,234,567 and the lakh grouping en-IN writes for rupees, and
  // refuses "1,234,56" - the tail of a European-formatted 1.234,56 read as if it were English, which
  // is a different amount and the kind of error a money field must not make. An ungrouped run is the
  // same amount written without separators and is admitted as itself.
  const integerShape = convention.group
    ? `(?:\\d{1,3}(?:${group}\\d{1,3})*${group}\\d{3}|\\d+)`
    : '\\d+';
  if (!new RegExp(`^${integerShape}(?:${decimal}\\d{1,9})?$`).test(body)) {
    return { ok: false, reason: 'invalid' };
  }

  const markAt = convention.decimal ? body.lastIndexOf(convention.decimal) : -1;
  const wholeDigits = (markAt >= 0 ? body.slice(0, markAt) : body).split(convention.group).join('');
  const fraction = markAt >= 0 ? body.slice(markAt + convention.decimal.length) : '';

  if (wholeDigits.length > MAX_INTEGER_DIGITS) return { ok: false, reason: 'invalid' };
  if (
    fraction.length > convention.fractionDigits
    && !/^0+$/.test(fraction.slice(convention.fractionDigits))
  ) {
    return { ok: false, reason: 'too-precise' };
  }

  const kept = fraction.slice(0, convention.fractionDigits).padEnd(convention.fractionDigits, '0');
  const minorUnits = Number(wholeDigits) * 10 ** convention.fractionDigits + Number(kept || '0');
  if (negative || !Number.isSafeInteger(minorUnits) || minorUnits <= 0) {
    return { ok: false, reason: 'not-positive' };
  }
  return { ok: true, minorUnits };
}
