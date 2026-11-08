import { useEffect, useState } from 'react';

/**
 * useDebouncedValue — returns `value` trailing the input by `delayMs`.
 *
 * Ported from web/src/lib/hooks/useDebouncedValue.ts for the app runtime.
 * For typeahead network calls and trailing-edge writes: the consumer only
 * advances once the input pauses, so in-flight work restarts instead of
 * stacking per keystroke.
 *
 * `initialValue` exists for callers whose debounce must also cover the
 * mount commit — the original hand-rolled `setTimeout` fired `delayMs`
 * after the first effect run, so a fetch/persist triggered by the
 * debounced value would otherwise fire immediately on mount. Passing an
 * `initialValue` (e.g. `null`) keeps that first commit inside the delay
 * window; omitting it preserves the web hook's immediate-initial contract.
 */
export function useDebouncedValue<T>(value: T, delayMs = 200, initialValue?: T): T {
  const [debounced, setDebounced] = useState<T>(() =>
    initialValue === undefined ? value : initialValue);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
