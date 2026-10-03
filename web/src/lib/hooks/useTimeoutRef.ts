'use client';

/**
 * useTimeoutRef — tracked setTimeout for handler-scheduled work.
 *
 * Charter timer hygiene: a setTimeout fired from an event handler (a
 * staged progress animation, a simulated fixture delay) must not outlive
 * the component — an uncleared timer that fires after unmount is a
 * state-update-on-unmounted-component leak. `scheduleTimeout` registers
 * every handle in a ref; the unmount effect clears whatever is still
 * pending. Timers self-remove as they fire so the set stays small.
 *
 * Effect-scoped timers still belong in their effect's cleanup — this
 * helper is for the handler case that can't reach a cleanup.
 */
import { useCallback, useEffect, useRef } from 'react';

export function useTimeoutRef() {
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
    };
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  const cancelTimeout = useCallback((id: ReturnType<typeof setTimeout>) => {
    if (timersRef.current.delete(id)) clearTimeout(id);
  }, []);

  return { scheduleTimeout, cancelTimeout };
}
