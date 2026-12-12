import { useState, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { fetchListingByIdFromApi, type ListingApiItem } from '../../services/listingsApi';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

interface UseEditListingDataParams {
  itemId: string;
  /** Called with the fetched listing record to hydrate form + media state. */
  onHydrate: (listing: ListingApiItem) => void;
}

/**
 * Owns the edit-listing fetch lifecycle: initial load on mount, the retry
 * path used by the error state, `isLoading`/`loadError` flags and the raw
 * `listing` record. Extracted verbatim from EditListingScreen — the mount
 * fetch toasts on failure while the manual retry only flags the error state
 * (the user is already looking at it), and both paths share one hydration
 * callback so the field/media seeding lives in exactly one place.
 */
export function useEditListingData({ itemId, onHydrate }: UseEditListingDataParams) {
  const { t } = useAppTranslation('listing');
  const { show: showToast } = useToast();
  const scope = useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const identity = JSON.stringify([itemId, scope.generation]);
  const currentIdentityRef = useRef(identity);
  currentIdentityRef.current = identity;
  const [dataState, setDataState] = useState<{
    identity: string;
    listing: ListingApiItem | null;
    isLoading: boolean;
    loadError: boolean;
  }>({ identity: '', listing: null, isLoading: true, loadError: false });
  const mountedRef = useRef(true);
  // A request can outlive its route params (or a later manual retry). Only
  // the most recently started request owns the editor's record and hydration.
  const requestEpochRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback((notifyOnError: boolean) => {
    const requestEpoch = ++requestEpochRef.current;
    const requestItemId = itemId;
    const requestIdentity = identity;
    const requestScope = scope;
    const isCurrentRequest = () => mountedRef.current
      && requestEpoch === requestEpochRef.current
      && currentIdentityRef.current === requestIdentity
      && isAccountScopeCurrent(requestScope);
    setDataState({ identity: requestIdentity, listing: null, isLoading: true, loadError: false });
    fetchListingByIdFromApi(requestItemId)
      .then((res) => {
        if (!isCurrentRequest()) return;
        if (res.ok && res.listing) {
          setDataState({ identity: requestIdentity, listing: res.listing, isLoading: true, loadError: false });
          onHydrate(res.listing);
        } else {
          setDataState({ identity: requestIdentity, listing: null, isLoading: true, loadError: true });
          if (notifyOnError) showToast(t('listing:edit.couldNotLoad'), 'error');
        }
      })
      .catch(() => {
        if (!isCurrentRequest()) return;
        setDataState({ identity: requestIdentity, listing: null, isLoading: true, loadError: true });
        if (notifyOnError) showToast(t('listing:edit.couldNotLoad'), 'error');
      })
      .finally(() => {
        if (isCurrentRequest()) {
          setDataState((current) => current.identity === requestIdentity ? { ...current, isLoading: false } : current);
        }
      });
  }, [identity, itemId, onHydrate, scope, showToast, t]);

  /* ── fetch listing on mount ── */
  useEffect(() => {
    load(true);
  }, [load]);

  /** Error-state retry — identical fetch, no toast (the error UI is visible). */
  const retry = useCallback(() => {
    load(false);
  }, [load]);

  // Route and account changes can render before their passive fetch effect
  // runs. Keep the previous identity's record out of the screen immediately.
  const matchesCurrentIdentity = dataState.identity === identity;
  return {
    listing: matchesCurrentIdentity ? dataState.listing : null,
    isLoading: !matchesCurrentIdentity || dataState.isLoading,
    loadError: matchesCurrentIdentity && dataState.loadError,
    retry,
  };
}
