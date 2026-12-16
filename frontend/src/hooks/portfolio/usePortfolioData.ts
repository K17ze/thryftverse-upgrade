import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useBackendData } from '../../context/BackendDataContext';
import { fetchCoOwnPortfolioPositions, type CoOwnPositionVM, type CoOwnPortfolioSummary } from '../../services/coOwnPortfolio';
import { parseApiError } from '../../lib/apiClient';

const EMPTY_SUMMARY: CoOwnPortfolioSummary = {
  totalValueGbp: 0, totalUnits: 0, totalUnrealizedGbp: null,
  totalRealizedGbp: null, positionCount: 0,
};

/**
 * Owns the portfolio data lifecycle: positions + summary state, the
 * latest-wins guarded fetch, the focus refetch (positions reconcile after
 * a trade ticket commits/cancels while this screen stayed mounted), and
 * pull-to-refresh.
 */
export function usePortfolioData() {
  const currentUser = useStore((state) => state.currentUser);
  const { show } = useToast();
  const { listings } = useBackendData();

  const [resultViewerId, setResultViewerId] = React.useState<string | null>(null);
  const [positions, setPositions] = React.useState<CoOwnPositionVM[]>([]);
  const [summary, setSummary] = React.useState<CoOwnPortfolioSummary>(EMPTY_SUMMARY);
  const [isLoading, setIsLoading] = React.useState(true);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `isError` is the LOAD channel: the read has never succeeded, so nothing
  // is on screen and the full error screen is the honest surface.
  // `refreshError` is the REFRESH channel: the positions are on screen and a
  // later read failed — they stay, and the inline notice carries the failure
  // instead of a toast alarming over a portfolio the user can still read.
  const [isError, setIsError] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [isPartial, setIsPartial] = React.useState(false);
  // Whether a read has ever succeeded for the current viewer. An empty
  // portfolio is a legitimate result, so the positions cannot answer this —
  // the ledger lives here. Reset on identity change: a new viewer's first
  // read is a load, never a refresh over the previous viewer's positions.
  const hasLoadedRef = React.useRef(false);

  // U40: Latest-wins request token. When a focus refresh and a manual
  // refresh overlap, the older request's result must not replace the
  // newer one. Each load increments the token; results are discarded
  // unless their token matches the current value.
  const requestTokenRef = React.useRef(0);

  React.useEffect(() => {
    requestTokenRef.current += 1;
    setPositions([]);
    setSummary(EMPTY_SUMMARY);
    setIsPartial(false);
    setIsError(false);
    // The positions above belonged to the previous viewer — a new viewer's
    // first read is the load channel, never a refresh failure over someone
    // else's portfolio.
    hasLoadedRef.current = false;
    setRefreshError(null);
  }, [currentUser?.id]);

  const loadPortfolio = React.useCallback((mode: 'initial' | 'refresh' = 'initial') => {
    const token = ++requestTokenRef.current;
    if (!currentUser?.id) {
      setIsLoading(false);
      setRefreshing(false);
      return;
    }
    let cancelled = false;
    if (mode === 'refresh') setRefreshing(true);
    else setIsLoading(true);
    setIsError(false);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);

    fetchCoOwnPortfolioPositions(currentUser.id, listings)
      .then((result) => {
        if (cancelled || token !== requestTokenRef.current || useStore.getState().currentUser?.id !== currentUser.id) return;
        // The read succeeded: these positions are now last-good data, so a
        // later failed refetch is a refresh failure over them, not a load
        // failure.
        hasLoadedRef.current = true;
        setResultViewerId(currentUser.id);
        setPositions(result.positions);
        setSummary(result.summary);
        setIsPartial(result.partial ?? false);
      })
      .catch((err) => {
        if (cancelled || token !== requestTokenRef.current || useStore.getState().currentUser?.id !== currentUser.id) return;
        const parsed = parseApiError(err, 'Unable to load portfolio');
        // With positions on screen a failed refetch is a REFRESH failure:
        // the retained data stays and the failure rides the inline notice.
        // The toast and the full error are reserved for the load channel — a
        // read that never succeeded, so nothing is on screen to keep, and a
        // background refetch must not alarm over readable holdings.
        if (hasLoadedRef.current) {
          setIsError(false);
          setRefreshError(parsed.message);
          return;
        }
        show(parsed.message, 'error');
        setIsError(true);
        // F23: do NOT clear isPartial here. The previously-fetched positions
        // and summary stay on screen, so the flag must keep describing that
        // retained data — clearing it would drop the "totals may be
        // incomplete" qualifier and present partial data as complete.
      })
      .finally(() => {
        if (!cancelled && token === requestTokenRef.current) {
          setIsLoading(false);
          setRefreshing(false);
        }
      });

    return () => { cancelled = true; };
  }, [currentUser?.id, show, listings]);

  // Portfolio is often left mounted behind a trade ticket. Reconcile on
  // focus so a committed/cancelled order cannot leave an old position mark
  // visible until a full remount or manual pull-to-refresh.
  useFocusEffect(
    React.useCallback(() => {
      const cleanup = loadPortfolio();
      return () => {
        cleanup?.();
        requestTokenRef.current += 1;
      };
    }, [loadPortfolio]),
  );

  const handleRefresh = React.useCallback(() => {
    loadPortfolio('refresh');
  }, [loadPortfolio]);

  return {
    positions: resultViewerId === currentUser?.id ? positions : [],
    summary: resultViewerId === currentUser?.id ? summary : EMPTY_SUMMARY,
    isLoading,
    isError,
    /** Refresh failure with positions on screen — the inline-notice channel.
     *  `isError` stays false whenever this is set. */
    refreshError,
    refreshing,
    isPartial,
    loadPortfolio,
    handleRefresh,
  };
}
