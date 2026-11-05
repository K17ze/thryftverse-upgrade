import { useCallback } from 'react';

import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
// Side-effect import: initializes i18next for namespaced copy in the toast.
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface UseBrowseSavedSearchOptions {
  searchQuery?: string;
  title: string;
  categoryId: string;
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
  title,
  categoryId }: UseBrowseSavedSearchOptions) {
  const browseFilters = useStore((state) => state.browseFilters);
  const addSavedSearch = useStore((state) => state.addSavedSearch);
  const savedSearches = useStore((state) => state.savedSearches);
  const { show } = useToast();
  const { t } = useAppTranslation('browse');

  // Save search — only available when there's a query or category to save
  const saveSearchLabel = searchQuery || title;
  const savedCategory = categoryId !== 'search' && categoryId !== 'all' ? categoryId : undefined;
  // Truthful saved-state: the pill only reports "Saved" when a stored search
  // matches the FULL live selection — query + every filter dimension +
  // sort + category. Comparing a subset would tell the user a search is
  // saved while silently dropping their price bounds or sort choice.
  const isCurrentSaved = savedSearches.some(
    (s) => s.query === saveSearchLabel &&
    s.filters.brands.join(',') === browseFilters.brands.join(',') &&
    s.filters.sizes.join(',') === browseFilters.sizes.join(',') &&
    s.filters.condition === browseFilters.condition &&
    s.filters.sort === browseFilters.sort &&
    (s.filters.minPrice ?? null) === browseFilters.priceMin &&
    (s.filters.maxPrice ?? null) === browseFilters.priceMax &&
    (s.filters.category ?? undefined) === savedCategory &&
    // The offers/rating facets count too — the replay (SavedSearchesScreen)
    // and the server alert matcher both honour them, so a stored search
    // carrying either constraint is not "saved" once it is cleared here.
    Boolean(s.filters.openToOffers) === Boolean(browseFilters.openToOffers) &&
    (s.filters.minSellerRating ?? null) === (browseFilters.minSellerRating ?? null)
  );

  const handleSaveSearch = useCallback(() => {
    if (!saveSearchLabel || saveSearchLabel === 'Browse All') return;
    addSavedSearch({
      query: saveSearchLabel,
      filters: {
        brands: browseFilters.brands,
        sizes: browseFilters.sizes,
        condition: browseFilters.condition,
        sort: browseFilters.sort,
        minPrice: browseFilters.priceMin ?? undefined,
        maxPrice: browseFilters.priceMax ?? undefined,
        // Persist the offer/rating facets too — without them the replay and
        // the server alert matcher apply a wider search than the one saved
        // (same contract UnifiedDiscoveryScreen's save-search already keeps).
        openToOffers: browseFilters.openToOffers || undefined,
        minSellerRating: browseFilters.minSellerRating ?? undefined,
        category: savedCategory },
      alertsEnabled: true });
    show(t('filterBar.savedToast'), 'success');
  }, [saveSearchLabel, browseFilters, savedCategory, addSavedSearch, show, t]);

  return { saveSearchLabel, isCurrentSaved, handleSaveSearch };
}
