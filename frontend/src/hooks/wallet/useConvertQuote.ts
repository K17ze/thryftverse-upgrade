import { useEffect, useMemo, useRef, useState } from 'react';

import {
  getConvertQuote,
  type ConvertQuotePayload } from '../../services/walletApi';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import { useDebouncedValue } from '../useDebouncedValue';

export interface UseConvertQuoteOptions {
  userId: string | undefined;
  izeValue: number;
  currencyCode: SupportedCurrencyCode;
  exceedsBalance: boolean;
}

/** Fetch inputs the quote debounce covers — every value that used to
 *  retrigger the hand-rolled effect timer. */
interface ConvertQuoteInputs {
  izeValue: number;
  currencyCode: SupportedCurrencyCode;
  exceedsBalance: boolean;
  userId: string | undefined;
  quoteNonce: number;
}

/** Trailing-edge delay before quote inputs fire getConvertQuote. */
const CONVERT_QUOTE_DEBOUNCE_MS = 400;

/**
 * useConvertQuote — owns the backend fee-quote lifecycle for the convert
 * surface: the debounced preview fetch, loading/error flags and the
 * nonce-based retry. The fee is transparent — fetched from the backend,
 * never hardcoded — so the breakdown matches exactly what execution
 * returns (MiCA EMT transparent-fee requirement).
 */
export function useConvertQuote({
  userId,
  izeValue,
  currencyCode,
  exceedsBalance,
}: UseConvertQuoteOptions) {
  // -- Fee quote from backend (transparent, not hardcoded) --
  // The full principal/fee/net breakdown comes from the backend preview
  // quote. The client never assumes a fee rate -- it discloses what the
  // backend returns (MiCA EMT transparent-fee requirement).
  const [quote, setQuote] = useState<ConvertQuotePayload | null>(null);
  const [isFetchingQuote, setIsFetchingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [quoteNonce, setQuoteNonce] = useState(0);

  // -- Fetch fee quote from backend (debounced) --
  // The fee is transparent -- fetched from the backend, never hardcoded.
  // We call the same convert endpoint with a preview flag so the breakdown
  // matches exactly what execution will return.
  //
  // The debounce covers the whole input set — amount, currency, balance
  // guard, user and retry nonce — so any of them moving restarts the same
  // trailing-edge window, exactly like the hand-rolled effect timer this
  // replaces. `initialValue: null` keeps the mount commit inside the delay
  // window: the first fetch still waits CONVERT_QUOTE_DEBOUNCE_MS.
  const quoteInputs = useMemo<ConvertQuoteInputs>(
    () => ({ izeValue, currencyCode, exceedsBalance, userId, quoteNonce }),
    [izeValue, currencyCode, exceedsBalance, userId, quoteNonce],
  );
  const debouncedQuoteInputs = useDebouncedValue<ConvertQuoteInputs | null>(
    quoteInputs,
    CONVERT_QUOTE_DEBOUNCE_MS,
    null,
  );
  // Monotonic id invalidating an in-flight quote fetch the moment any raw
  // input moves — the role the old effect cleanup's `isCancelled` played,
  // which fired immediately rather than at the next debounce commit.
  const quoteReqIdRef = useRef(0);

  // Immediate guard + invalidation: an unusable input clears the preview at
  // once (never after the debounce window), and every input change kills
  // any quote fetch still in flight — same as the original effect cleanup.
  useEffect(() => {
    quoteReqIdRef.current += 1;
    if (izeValue <= 0 || exceedsBalance || !userId) {
      setQuote(null);
      setQuoteError(false);
    }
  }, [izeValue, currencyCode, exceedsBalance, userId, quoteNonce]);

  // Debounced fetch — fires only when the inputs commit.
  useEffect(() => {
    const d = debouncedQuoteInputs;
    if (!d) return;
    if (d.izeValue <= 0 || d.exceedsBalance || !d.userId) {
      setQuote(null);
      setQuoteError(false);
      return;
    }
    const reqId = quoteReqIdRef.current;
    let isCancelled = false;
    setIsFetchingQuote(true);
    setQuoteError(false);
    getConvertQuote({
      userId: d.userId,
      izeAmount: d.izeValue,
      fiatCurrency: d.currencyCode })
      .then((response) => {
        if (!isCancelled && reqId === quoteReqIdRef.current) {
          setQuote(response.conversion);
        }
      })
      .catch(() => {
        if (!isCancelled && reqId === quoteReqIdRef.current) {
          setQuote(null);
          setQuoteError(true);
        }
      })
      .finally(() => {
        if (!isCancelled && reqId === quoteReqIdRef.current) {
          setIsFetchingQuote(false);
        }
      });
    return () => {
      isCancelled = true;
    };
  }, [debouncedQuoteInputs]);

  const handleRetryQuote = () => {
    setQuoteNonce((n) => n + 1);
  };

  return {
    quote,
    isFetchingQuote,
    quoteError,
    handleRetryQuote,
  };
}
