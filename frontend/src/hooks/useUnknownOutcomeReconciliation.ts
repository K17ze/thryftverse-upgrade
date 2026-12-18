/**
 * Generic unknown-outcome reconciliation for money mutations.
 *
 * When a money mutation (offer, payout, bid) is submitted but the response
 * is lost (network timeout, app killed), the outcome is ambiguous — the
 * server may have committed the mutation or may not have. Telling the user
 * "it failed" invites an unsafe retry that could create a duplicate. Telling
 * the user "it succeeded" without verification is dishonest.
 *
 * The correct UX is:
 *   1. Show an "unknown_outcome" state — "We are checking your request."
 *   2. Poll the backend's lookup-by-idempotency-key endpoint.
 *   3. If the lookup reports the mutation committed → treat as succeeded.
 *   4. If the lookup reports safe_to_retry → the caller may treat the
 *      mutation as not committed, but only because the lookup's source of
 *      truth makes absence conclusive. That is a proof obligation on the
 *      lookup adapter, not a property of this loop: a lookup that reads
 *      the mutation's own row races the mutation's transaction (the payout
 *      POST commits behind FOR UPDATE locks that can outlive the client's
 *      timeout), so it must answer 'processing' on absence — never
 *      safe_to_retry. See lookupPayoutByIdempotencyKey and the 1ZE
 *      conversions lookup for the shipped grammar.
 *   5. If the lookup endpoint is transiently unavailable → keep polling
 *      up to a maximum, then surface a "check your account later" state.
 *
 * This hook encapsulates that polling loop so every money-mutation screen
 * gets the same reconciliation behaviour without duplicating the logic.
 *
 * ## Usage
 *
 * ```ts
 * const { reconcile, isReconciling } = useUnknownOutcomeReconciliation();
 *
 * // In the catch block of a money mutation:
 * if (isNetworkError && idempotencyKey) {
 *   setStage('unknown_outcome');
 *   const result = await reconcile({
 *     lookup: () => lookupOfferByIdempotencyKey(idempotencyKey),
 *     onAcknowledged: (offer) => { /* handle success *\/ },
 *     onSafeToRetry: () => { /* reset to form *\/ },
 *     shouldContinue: () => isMountedRef.current,
 *   });
 * }
 * ```
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Maximum number of poll attempts before giving up. */
const MAX_POLL_ATTEMPTS = 8;

/** Base delay between polls (ms). Doubles each attempt (exponential backoff). */
const BASE_POLL_INTERVAL_MS = 1_500;

/** Maximum delay between polls (ms). */
const MAX_POLL_INTERVAL_MS = 10_000;

/** Result of a single lookup call. */
export type LookupResult<T> =
  | { status: 'acknowledged'; value: T }
  /** Proof-bearing: only an adapter whose source of truth makes absence
   *  conclusive may report this. An adapter that reads the mutation's own
   *  row can race an uncommitted mutation and must report 'processing' on
   *  absence instead. */
  | { status: 'safe_to_retry' }
  | { status: 'processing' };

/** Final reconciliation outcome. */
export type ReconciliationOutcome<T> =
  | { outcome: 'acknowledged'; value: T }
  | { outcome: 'safe_to_retry' }
  | { outcome: 'unresolved' };

function wait(ms: number, shouldContinue: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (continued: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(interval);
      resolve(continued);
    };
    const timer = setTimeout(() => finish(true), ms);
    // If the caller signals stop, resolve early with false so the loop
    // can break without waiting.
    const interval = setInterval(() => {
      if (!shouldContinue()) {
        finish(false);
      }
    }, 200);
  });
}

/**
 * Hook for unknown-outcome reconciliation polling.
 *
 * Returns a `reconcile` function that polls a lookup endpoint and a
 * `isReconciling` flag for UI state.
 */
export function useUnknownOutcomeReconciliation() {
  const [isReconciling, setIsReconciling] = useState(false);
  const activeReconciliationRef = useRef(false);
  const mountedRef = useRef(false);

  // Effect setup/cleanup may replay in StrictMode. Set ownership in both
  // directions so a replayed setup restores it before user work can begin.
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const reconcile = useCallback(async <T,>(
    options: {
      /** The lookup function to call on each poll. */
      lookup: () => Promise<LookupResult<T>>;
      /** Called when the mutation is confirmed to exist. */
      onAcknowledged?: (value: T) => void | Promise<void>;
      /** Handles a local acknowledgement side-effect failure without changing the confirmed mutation outcome. */
      onAcknowledgedError?: (error: unknown, value: T) => void;
      /** Called when the mutation is confirmed to not exist (safe to retry). */
      onSafeToRetry?: () => void;
      /** Called when the grace period expires without resolution. */
      onUnresolved?: () => void;
      /** Returns false to abort the polling loop (e.g. component unmounted). */
      shouldContinue: () => boolean;
    },
  ): Promise<ReconciliationOutcome<T>> => {
    const shouldContinue = () => mountedRef.current && options.shouldContinue();
    // Prevent concurrent reconciliation loops for the same screen.
    if (!shouldContinue() || activeReconciliationRef.current) {
      return { outcome: 'unresolved' };
    }
    activeReconciliationRef.current = true;
    setIsReconciling(true);

    try {
      let delayMs = BASE_POLL_INTERVAL_MS;

      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
        if (!shouldContinue()) {
          return { outcome: 'unresolved' };
        }

        // Wait before polling (skip on first attempt for immediate check).
        if (attempt > 0) {
          const waited = await wait(delayMs, shouldContinue);
          if (!waited) {
            return { outcome: 'unresolved' };
          }
          delayMs = Math.min(delayMs * 2, MAX_POLL_INTERVAL_MS);
        }

        if (!shouldContinue()) {
          return { outcome: 'unresolved' };
        }

        let result: LookupResult<T>;
        try {
          result = await options.lookup();
        } catch {
          // Network error during lookup — treat as 'processing' and retry.
          if (!shouldContinue()) {
            return { outcome: 'unresolved' };
          }
          continue;
        }

        // The screen may have unmounted while the lookup was in flight.
        // Do not run UI callbacks against a screen that no longer owns it.
        if (!shouldContinue()) {
          return { outcome: 'unresolved' };
        }

        if (result.status === 'acknowledged') {
          try {
            await options.onAcknowledged?.(result.value);
          } catch (error) {
            // The lookup has already proved the mutation committed. A local
            // follow-up (for example opening its conversation) cannot turn
            // that into an unknown or failed mutation.
            if (options.onAcknowledgedError) {
              options.onAcknowledgedError(error, result.value);
            } else {
              console.error('Acknowledged mutation follow-up failed:', error);
            }
          }
          return { outcome: 'acknowledged', value: result.value };
        }

        if (result.status === 'safe_to_retry') {
          // The hook acts on the lookup adapter's classification; it does
          // not derive proof. safe_to_retry is only sound when the
          // adapter's source of truth makes absence conclusive — an
          // adapter that reads the mutation's own row can race an
          // uncommitted mutation and must answer 'processing' instead
          // (the payout / 1ZE-conversions grammar). A consumer that
          // clears its idempotency key on this outcome is only safe
          // behind that adapter-level proof.
          options.onSafeToRetry?.();
          return { outcome: 'safe_to_retry' };
        }

        // 'processing' — the server returned a transient error or the
        // mutation is still being committed. Keep polling.
      }

      // Exhausted all attempts without resolution.
      if (!shouldContinue()) {
        return { outcome: 'unresolved' };
      }
      options.onUnresolved?.();
      return { outcome: 'unresolved' };
    } finally {
      activeReconciliationRef.current = false;
      if (mountedRef.current) setIsReconciling(false);
    }
  }, []);

  return { reconcile, isReconciling };
}
