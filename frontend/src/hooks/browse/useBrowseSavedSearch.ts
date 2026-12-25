import { useCallback } from 'react';

import { useStore, type BrowseFilterState } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
// Side-effect import: initializes i18next for namespaced copy in the toast.
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { browseFilterSignature, savedSearchFilterSignature, savedSearchQueryKey } from '../../utils/savedSearchIdentity';

interface UseBrowseSavedSearchOptions {
  searchQuery: string;
  categoryId: string;
  subcategory?: string;
  browseFilters: BrowseFilterState;
}

/**
 * Save-search state for BrowseScreen: the label shown on the pill, whether
 * the current query+filter combination is already saved, and the save action
 * (persists the search to the server with match alerts enabled — the
 * backend matcher pushes a notification when a new listing matches — and
 * confirms via toast). Extracted verbatim.
 */
export function useBrowseSavedSearch({
  searchQuery,
  categoryId,
  subcategory,
  browseFilters,
}: UseBrowseSavedSearchOptions) {
  const addSavedSearch = useStore((state) => state.addSavedSearch);
  const savedSearches = useStore((state) => state.savedSearches);
  const { show } = useToast();
  const { t } = useAppTranslation('browse');

  const query = searchQuery.trim();
  const savedCategory = categoryId !== 'search' && categoryId !== 'all' ? categoryId : undefined;
  // Alerts currently have no subcategory matcher. Saving here would widen them.
  const canSaveSearch = !subcategory && Boolean(query || savedCategory
    || browseFilters.brands.length || browseFilters.sizes.length
    || browseFilters.condition !== 'Any' || browseFilters.priceMin != null
    || browseFilters.priceMax != null || browseFilters.openToOffers
    || browseFilters.freeDelivery
    || browseFilters.minSellerRating != null);
  // Truthful saved-state: the pill only reports "Saved" when a stored search
  // matches the FULL live selection — the same query+filters identity the
  // store dedupes on and the server matcher keys on. Comparing a subset
  // would tell the user a search is saved while silently dropping their
  // price bounds, sort choice, or category.
  const liveFilterSignature = browseFilterSignature({ ...browseFilters, category: savedCategory ?? null });
  const liveQueryKey = savedSearchQueryKey(query);
  const isCurrentSaved = savedSearches.some(
    (s) => s.syncStatus === 'confirmed' && savedSearchQueryKey(s.query) === liveQueryKey &&
    savedSearchFilterSignature(s.filters) === liveFilterSignature
  );

  const handleSaveSearch = useCallback(async function saveSearch() {
    if (!canSaveSearch) return;
    const result = await addSavedSearch({
      query,
      filters: {
        brands: browseFilters.brands,
        sizes: browseFilters.sizes,
        condition: browseFilters.condition,
        sort: browseFilters.sort,
        minPrice: browseFilters.priceMin ?? undefined,
        maxPrice: browseFilters.priceMax ?? undefined,
        // Persist the offer/rating/delivery facets too — without them the replay and
        // the server alert matcher apply a wider search than the one saved
        // (same contract UnifiedDiscoveryScreen's save-search already keeps).
        openToOffers: browseFilters.openToOffers || undefined,
        freeDelivery: browseFilters.freeDelivery || undefined,
        minSellerRating: browseFilters.minSellerRating ?? undefined,
        category: savedCategory },
      alertsEnabled: true });
    if (result.status === 'confirmed') show(t('filterBar.savedToast'), 'success');
    else if (result.status === 'queued') show(t('filterBar.queuedToast', { defaultValue: 'Saved on this device. Sync is pending.' }), 'info');
    else if (result.status === 'unknown') show(t('filterBar.unknownToast', { defaultValue: 'Could not confirm the save. Check your saved searches, then retry if it is missing.' }), 'info', {
      action: { label: t('filterBar.retryToast', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
    });
    else show(t('filterBar.failedToast', { defaultValue: 'Saved on this device, but could not sync.' }), 'error', {
      action: { label: t('filterBar.retryToast', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
    });
  }, [canSaveSearch, query, browseFilters, savedCategory, addSavedSearch, show, t]);

  return { canSaveSearch, isCurrentSaved, handleSaveSearch };
}
