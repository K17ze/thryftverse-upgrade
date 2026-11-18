import { useCallback, useMemo } from 'react';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useHaptic } from '../useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { savedSearchFilterSignature, savedSearchQueryKey } from '../../utils/savedSearchIdentity';

interface Params {
  imageUri: string | null;
  description: string;
  selectedCategory: string | null;
  brand: string;
  minPrice: string;
  maxPrice: string;
}

// Save-search domain for VisualSearchScreen: derives the saved-search label,
// detects whether the current scope is already saved, and persists the
// text/facet filters truthfully. Visual query images are not yet persisted
// as a durable query representation, so alerts are disabled — enabling
// alerts on a visual search with no retained image would be deceptive (the
// alert would match on text/facets only, not the photo). When a retained
// visual-query contract exists, this can be upgraded to alertsEnabled: true
// with a clear disclosure.
export function useVisualSearchSaveSearch({
  imageUri,
  description,
  selectedCategory,
  brand,
  minPrice,
  maxPrice }: Params) {
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('visualSearch');
  const addSavedSearch = useStore((state) => state.addSavedSearch);
  const savedSearches = useStore((state) => state.savedSearches);

  const saveSearchLabel = useMemo(() => {
    const parts: string[] = [];
    if (description.trim()) parts.push(description.trim());
    else if (selectedCategory) parts.push(selectedCategory);
    if (brand.trim()) parts.push(brand.trim());
    return parts.join(' · ') || t('results.fallbackLabel');
  }, [description, selectedCategory, brand, t]);

  const isCurrentSaved = useMemo(() => {
    // Same identity contract as the store dedupe and the other save-search
    // surfaces: query + the full filter selection this save would write.
    // Comparing only category+brand used to report "saved" for a stored
    // search whose price bounds or sort differed from the live scope.
    const minPriceNum = minPrice.trim() ? Number(minPrice) : undefined;
    const maxPriceNum = maxPrice.trim() ? Number(maxPrice) : undefined;
    const liveSignature = savedSearchFilterSignature({
      brands: brand.trim() ? [brand.trim()] : [],
      sizes: [],
      condition: 'Any',
      sort: 'Newest',
      category: selectedCategory ?? null,
      minPrice: typeof minPriceNum === 'number' && !Number.isNaN(minPriceNum) ? minPriceNum : null,
      maxPrice: typeof maxPriceNum === 'number' && !Number.isNaN(maxPriceNum) ? maxPriceNum : null,
    });
    const liveQueryKey = savedSearchQueryKey(saveSearchLabel);
    return savedSearches.some(
      (s) =>
        s.syncStatus === 'confirmed' &&
        savedSearchQueryKey(s.query) === liveQueryKey &&
        savedSearchFilterSignature(s.filters) === liveSignature,
    );
  }, [savedSearches, saveSearchLabel, selectedCategory, brand, minPrice, maxPrice]);

  const handleSaveSearch = useCallback(async function saveSearch() {
    if (!imageUri) return;
    const minPriceNum = minPrice.trim() ? Number(minPrice) : undefined;
    const maxPriceNum = maxPrice.trim() ? Number(maxPrice) : undefined;
    const result = await addSavedSearch({
      query: saveSearchLabel,
      filters: {
        brands: brand.trim() ? [brand.trim()] : [],
        sizes: [],
        condition: 'Any',
        sort: 'Newest',
        category: selectedCategory ?? undefined,
        minPrice: typeof minPriceNum === 'number' && !Number.isNaN(minPriceNum) ? minPriceNum : undefined,
        maxPrice: typeof maxPriceNum === 'number' && !Number.isNaN(maxPriceNum) ? maxPriceNum : undefined },
      alertsEnabled: false });
    if (result.status === 'confirmed') {
      haptic.success();
      show(t('results.saveToast'), 'success');
    } else if (result.status === 'queued') {
      show(t('results.queuedToast', { defaultValue: 'Saved on this device. Sync is pending.' }), 'info');
    } else if (result.status === 'unknown') {
      show(t('results.unknownToast', { defaultValue: 'Could not confirm the save. Check your saved searches, then retry if it is missing.' }), 'info', {
        action: { label: t('results.retryToast', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
      });
    } else {
      show(t('results.failedToast', { defaultValue: 'Saved on this device, but could not sync.' }), 'error', {
        action: { label: t('results.retryToast', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
      });
    }
  }, [imageUri, saveSearchLabel, brand, selectedCategory, minPrice, maxPrice, addSavedSearch, show, haptic, t]);

  return {
    isCurrentSaved,
    handleSaveSearch };
}
