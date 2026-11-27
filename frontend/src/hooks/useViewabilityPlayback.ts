import { useCallback, useEffect, useState } from 'react';
import type { ViewabilityConfig } from 'react-native';

// Report exits immediately. Only the entry into playback needs a delay.
const viewabilityConfig: ViewabilityConfig = { itemVisiblePercentThreshold: 60, minimumViewTime: 0 };

/** Settle a visible clip by media identity so list edits cannot transfer playback. */
export function useViewabilityPlayback(enabled: boolean, settlementMs = 350) {
  const [candidateKey, setCandidateKey] = useState<string | null>(null);
  const [settledKey, setSettledKey] = useState<string | null>(null);

  useEffect(() => {
    setSettledKey(null);
    if (!enabled || candidateKey == null) return;
    const timer = setTimeout(() => setSettledKey(candidateKey), settlementMs);
    return () => clearTimeout(timer);
  }, [candidateKey, enabled, settlementMs]);

  const reset = useCallback(() => {
    setCandidateKey(null);
    setSettledKey(null);
  }, []);

  return {
    activeKey: enabled && settledKey === candidateKey ? settledKey : null,
    viewabilityConfig,
    setCandidateKey,
    reset,
  };
}
