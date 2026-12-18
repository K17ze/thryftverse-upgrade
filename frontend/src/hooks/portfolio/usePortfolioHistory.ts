import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import {
  fetchCoOwnPortfolioHistory,
  type CoOwnPortfolioHistory,
} from '../../services/coOwnPortfolioHistory';

interface HistoryState {
  viewerId: string;
  history: CoOwnPortfolioHistory;
}

/**
 * Owns the portfolio valuation-history read: the daily snapshot series the
 * insights tab charts. An augmentation, not a dependency — a failed read
 * degrades this section to an honest "history unavailable" state and never
 * touches the positions list, whose lifecycle usePortfolioData owns.
 *
 * The series changes at most once a day (the backend's daily capture), so
 * a focus refetch is ample: it picks up the day's snapshot without polling.
 * Latest-wins guarded and viewer-scoped (a new viewer's first read is a
 * load, never someone else's series), and silent — the section itself
 * renders the honest states.
 */
export function usePortfolioHistory() {
  const currentUser = useStore((state) => state.currentUser);

  const [state, setState] = React.useState<HistoryState | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isError, setIsError] = React.useState(false);
  // Latest-wins request token — same guard as usePortfolioData: an older
  // request's result must not replace a newer one.
  const requestTokenRef = React.useRef(0);

  React.useEffect(() => {
    requestTokenRef.current += 1;
    setState(null);
    setIsError(false);
    setIsLoading(true);
  }, [currentUser?.id]);

  const loadHistory = React.useCallback(() => {
    const token = ++requestTokenRef.current;
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setIsError(false);

    fetchCoOwnPortfolioHistory()
      .then((result) => {
        if (cancelled || token !== requestTokenRef.current || useStore.getState().currentUser?.id !== currentUser.id) return;
        setState({ viewerId: currentUser.id, history: result });
        setIsError(false);
      })
      .catch(() => {
        if (cancelled || token !== requestTokenRef.current || useStore.getState().currentUser?.id !== currentUser.id) return;
        // The section degrades honestly; the positions list is unaffected
        // and its own error channels stay untouched.
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled && token === requestTokenRef.current) {
          setIsLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [currentUser?.id]);

  useFocusEffect(
    React.useCallback(() => {
      const cleanup = loadHistory();
      return () => {
        cleanup?.();
        requestTokenRef.current += 1;
      };
    }, [loadHistory]),
  );

  return {
    // Viewer-scoped: the previous viewer's series never bleeds into a new
    // viewer's first load (same guard shape as usePortfolioData).
    history: state != null && state.viewerId === currentUser?.id ? state.history : null,
    isLoading,
    isError,
  };
}
