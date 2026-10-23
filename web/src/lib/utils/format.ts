/** Formatting utilities — mirrors useFormattedPrice / time helpers. */

import { currencyMinorExponent } from '@/lib/api/services/fx';
import { convertFiat, type FxRates } from '@/lib/currency/rates';
import {
  CURRENCIES,
  toSupportedCurrency,
  type SupportedCurrencyCode,
} from '@/lib/constants/currencies';

/**
 * A reader's display-currency target for price conversion — what
 * `useDisplayCurrency()` hands `formatPrice`/`formatFromFiat`.
 */
export interface DisplayPriceTarget {
  /** Preferred display currency (the persisted pref). */
  currency: SupportedCurrencyCode;
  /** Units-per-USD table; null/undefined = no rate — render the source
   *  currency, never a number built on a rate that doesn't exist. */
  rates?: FxRates | null;
}

/**
 * Currency-aware amount format — the registry locale for supported codes
 * (native formatFiatAmount parity: JPY renders ¥1,234, not ¥1,234.00),
 * en-GB for anything else. Fraction digits honour the ISO minor-unit
 * exponent, capped at the app's 2-dp grammar.
 */
function formatCurrencyAmount(value: number, code: SupportedCurrencyCode): string {
  const meta = CURRENCIES[code];
  const digits = Math.min(2, currencyMinorExponent(code));
  return new Intl.NumberFormat(meta.locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: value % 1 === 0 ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatPrice(
  amount: number | null | undefined,
  currency = 'GBP',
  display?: DisplayPriceTarget,
): string {
  if (amount == null) return '';
  if (display) return formatFromFiat(amount, currency, display);
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Convert a fiat amount from a known source currency into the reader's
 * display currency and format — the web port of native
 * useFormattedPrice().formatFromFiat (listings are GBP-denominated).
 *
 * HONESTY CONTRACT — conversion happens only when the target differs
 * from the source AND the rates table prices both legs. Any other path
 * renders the source amount unconverted (the GBP grammar the app ships
 * today): no rate → no fabricated number.
 */
export function formatFromFiat(
  amount: number | null | undefined,
  sourceCurrency: string = 'GBP',
  display?: DisplayPriceTarget,
): string {
  if (amount == null) return '';
  const source = toSupportedCurrency(sourceCurrency);
  const target = display?.currency;

  if (source && target && CURRENCIES[target]) {
    const converted = convertFiat(amount, source, target, display?.rates);
    if (converted != null) {
      return formatCurrencyAmount(converted, target);
    }
    // No honest conversion (a missing leg — only reachable when the
    // target differs from the source) — render the source untouched.
    return formatPrice(amount, source);
  }

  return formatPrice(amount, sourceCurrency);
}

export function formatCount(n: number | null | undefined): string {
  if (n == null) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function timeAgo(iso: string | undefined): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  // Absolute branch pins UTC: the server and the client must print the
  // same string for the same instant or hydration drifts (the runtime TZ
  // differs between them). A UTC day is the canonical rendering — the
  // same contract GitHub uses for absolute timestamps.
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** Offer-expiry countdown grammar — minute/hour/day rungs landing on
 *  "Expired". The single formatter every offer deadline reads through
 *  (offers list rows, inbox offer cards, the confirm sheet) so they all
 *  print the same deadline the same way. */
export function formatOfferTimeLeft(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m left`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h left`;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  // UTC-pinned — see timeAgo's absolute branch for the hydration contract.
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
