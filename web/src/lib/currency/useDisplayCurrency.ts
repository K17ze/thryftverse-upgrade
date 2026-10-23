'use client';

/**
 * useDisplayCurrency — the web port of native useCurrencyPref +
 * useFormattedPrice's formatFromFiat.
 *
 * Reads the persisted `preferredCurrency` pref (settingsPrefs) and the
 * mode-aware rate table:
 *  - fixture mode resolves the registry's static demo table;
 *  - live mode reads GET /fx/rates?base=USD (2-minute cadence, mirroring
 *    the native CurrencyContext poll) and keeps only supported, finite,
 *    positive USD-anchored legs;
 *  - any failure resolves `rates: null` — conversion then refuses and
 *    the source currency renders, never a fabricated number.
 *
 * HYDRATION CONTRACT: `formatPrice`/`formatFromFiat` render the source
 * currency (GBP grammar) until mounted — SSR and the first client render
 * agree byte-for-byte, then the pref + rates take over post-hydration.
 * The rate fetch itself is gated on hydration AND a non-GBP pref: a
 * GBP reader never pays for a table they don't need.
 */

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { getFxRates } from '@/lib/api/services/fx';
import {
  CURRENCIES,
  DEFAULT_CURRENCY_CODE,
  toSupportedCurrency,
  type SupportedCurrencyCode,
} from '@/lib/constants/currencies';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { useHydrated } from '@/lib/store/useStore';
import {
  formatFromFiat as formatFromFiatUtil,
  type DisplayPriceTarget,
} from '@/lib/utils/format';
import { FIXTURE_FX_RATES, type FxRates } from './rates';

const RATES_QUERY_KEY = ['fx', 'display-rates'] as const;
const RATES_TTL_MS = 120_000;

interface DisplayRatesResult {
  rates: FxRates | null;
  rateSource: 'fixture' | 'server' | 'unavailable';
}

async function fetchDisplayRates(signal?: AbortSignal): Promise<DisplayRatesResult> {
  if (DATA_MODE !== 'live') {
    return { rates: { ...FIXTURE_FX_RATES }, rateSource: 'fixture' };
  }
  try {
    const payload = await getFxRates('USD', signal);
    const rates: FxRates = {};
    for (const leg of payload.rates) {
      // Only USD-anchored legs are consumed at face value — an inverse or
      // cross leg would need flipping, and an uninterpretable leg is
      // skipped rather than guessed.
      if (leg.base.toUpperCase() !== 'USD') continue;
      const code = toSupportedCurrency(leg.quote);
      const rate = Number(leg.rate);
      if (code && Number.isFinite(rate) && rate > 0) {
        rates[code] = rate;
      }
    }
    return Object.keys(rates).length > 0
      ? { rates, rateSource: 'server' }
      : { rates: null, rateSource: 'unavailable' };
  } catch {
    return { rates: null, rateSource: 'unavailable' };
  }
}

export interface UseDisplayCurrency {
  /**
   * The reader's pref — the persisted value lands on the FIRST client
   * render (zustand rehydrates synchronously), so any SSR-rendered
   * consumer must gate it behind `hydrated` itself. The formatters below
   * already do that internally.
   */
  currencyCode: SupportedCurrencyCode;
  setCurrencyCode: (code: SupportedCurrencyCode) => void;
  currencySymbol: string;
  /** Ready to pass to utils' formatPrice/formatFromFiat `display` arg. */
  target: DisplayPriceTarget;
  /** True once client mount landed — conversion never runs before it. */
  hydrated: boolean;
  /** False while the table is absent — every formatter is in source mode. */
  ratesReady: boolean;
  rateSource: 'fixture' | 'server' | 'unavailable';
  /**
   * Drop-in for utils' `formatPrice(amount, currency)` — same call
   * signature; converts to the pref post-hydration when a rate exists,
   * renders the source currency otherwise.
   */
  formatPrice: (amount: number | null | undefined, currency?: string) => string;
  /** Explicit name — mirrors native useFormattedPrice().formatFromFiat. */
  formatFromFiat: (amount: number | null | undefined, sourceCurrency?: string) => string;
}

export function useDisplayCurrency(): UseDisplayCurrency {
  const hydrated = useHydrated();
  const rawPref = useSettingsPrefs((s) => s.preferredCurrency);
  const setCurrencyCode = useSettingsPrefs((s) => s.setPreferredCurrency);
  // A stale/foreign persisted value resolves to the default rather than
  // reaching the formatters.
  const currencyCode = toSupportedCurrency(rawPref) ?? DEFAULT_CURRENCY_CODE;

  const ratesQuery = useQuery({
    queryKey: RATES_QUERY_KEY,
    queryFn: ({ signal }) => fetchDisplayRates(signal),
    // No fetch on the server (no table, no conversion — SSR is source
    // currency) and none for a GBP reader (identity conversion needs no
    // table). Switching the pref non-GBP arms the fetch on the spot.
    enabled: hydrated && currencyCode !== DEFAULT_CURRENCY_CODE,
    staleTime: RATES_TTL_MS,
    refetchInterval: DATA_MODE === 'live' ? RATES_TTL_MS : false,
    retry: false, // queryFn never throws — it resolves the honest fallback
  });
  const rates = hydrated ? (ratesQuery.data?.rates ?? null) : null;
  const rateSource = ratesQuery.data?.rateSource ?? 'unavailable';

  const target = useMemo<DisplayPriceTarget>(
    () => ({ currency: currencyCode, rates }),
    [currencyCode, rates],
  );

  const formatFromFiat = useCallback(
    (amount: number | null | undefined, sourceCurrency = 'GBP') =>
      hydrated
        ? formatFromFiatUtil(amount, sourceCurrency, target)
        : formatFromFiatUtil(amount, sourceCurrency),
    [hydrated, target],
  );

  return {
    currencyCode,
    setCurrencyCode,
    currencySymbol: CURRENCIES[currencyCode].symbol,
    target,
    hydrated,
    ratesReady: rates != null,
    rateSource,
    formatPrice: formatFromFiat,
    formatFromFiat,
  };
}
