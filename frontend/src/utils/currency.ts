import {
  CURRENCIES,
  DEFAULT_CURRENCY_CODE,
  type SupportedCurrencyCode,
} from '../constants/currencies';
import { getI18nLocale } from '../i18n/i18n';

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
 * Exported so the default can be asserted against the resolution rather than against a guessed locale.
 * The fallback to English is for a context where the i18n runtime is not initialised at all, such as a
 * bare script; inside the app and under the project's Vitest harness the language the user chose wins.
 */
export function readerLocale(): string {
  try {
    return getI18nLocale() || 'en';
  } catch {
    return 'en';
  }
}

function grouped(value: number, fractionDigits: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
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
