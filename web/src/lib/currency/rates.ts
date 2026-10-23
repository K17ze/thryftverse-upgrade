/**
 * Display-currency rates — the web port of native utils/currency.ts's
 * units-per-USD table (services/onezeQuoteApi.ts fetches the live table;
 * the hook in ./useDisplayCurrency owns the mode-aware read so this file
 * stays a pure, import-anywhere leaf — lib/utils/format.ts consumes it).
 *
 * Rate convention (same as native FxRates): rates[code] = units of `code`
 * per 1 USD. A GBP→EUR display conversion is a USD cross —
 * `amount * rates.EUR / rates.GBP`.
 *
 * Honesty contract: a missing rate yields `null` from `convertFiat`, and
 * callers then render the SOURCE currency — never a number built on a
 * rate that doesn't exist. The static table is the fixture-mode demo
 * conversion only (lib/constants/currencies documents it as such); live
 * mode never falls back to it.
 */

import {
  CURRENCIES,
  type SupportedCurrencyCode,
} from '@/lib/constants/currencies';

/** Units of each currency per 1 USD — the native FxRates shape. */
export type FxRates = Partial<Record<SupportedCurrencyCode, number>>;

/** The registry's static table — fixture-mode demo conversion only. */
export const FIXTURE_FX_RATES: FxRates = Object.fromEntries(
  Object.entries(CURRENCIES).map(([code, meta]) => [code, meta.fxRatePerUnit]),
) as FxRates;

/**
 * Convert a fiat amount between two supported currencies via the USD
 * cross. Returns null when either leg has no usable rate — the caller's
 * honesty gate (render the source amount unconverted instead).
 */
export function convertFiat(
  amount: number,
  from: SupportedCurrencyCode,
  to: SupportedCurrencyCode,
  rates: FxRates | null | undefined,
): number | null {
  if (!Number.isFinite(amount)) return null;
  if (from === to) return amount;
  const fromRate = rates?.[from];
  const toRate = rates?.[to];
  if (!fromRate || !toRate || fromRate <= 0 || toRate <= 0) return null;
  return amount * (toRate / fromRate);
}
