/**
 * useDynamicAlgorithmSignals Hook
 *
 * Reactive hook that drives in-feed quick signal chips on HomeScreen,
 * category & style bars in Discover, and suggestions in Search & Browse.
 * Fuses the user's active algorithm profile, recommendation items,
 * and implicit browsing vectors into ranked dynamic signals.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import {
  deriveDynamicSignals,
  boostAlgorithmicSignal,
  matchesSignal,
  CURATED_BASELINE_SIGNALS,
  normalizeFilterKey,
  type DynamicSignalChip,
} from '../services/algorithmicSignalsService';
import {
  fetchAlgorithmProfile,
  type AlgorithmTransparencyProfile,
} from '../services/algorithmTransparencyApi';
import { loadRecentSearchStrings } from '../services/searchHistory';
import type { RecommendationItemVM } from '../domain/recommendation';

export interface UseDynamicAlgorithmSignalsOptions {
  surface?: 'home' | 'discover' | 'search' | 'discovery' | 'browse';
  initialSignalKey?: string;
  onSelectSignal?: (signal: DynamicSignalChip) => void;
  /**
   * The consuming screen's already-fetched recommendation slate, supplied as a
   * getter so this hook reads the latest render without subscribing to the feed.
   *
   * This hook used to call `useForYouFeed(surface)` itself "to derive chips".
   * That is a second independent serve: it wrote its own 24 impression rows under a
   * fresh random session id (so the client's request dedupe could not collapse it),
   * which inflated serve/impression counts roughly 2x on Home and Discovery and
   * wrote a phantom serve on Browse whose items were never rendered. When no source
   * is provided the hook performs **no** recommendation request at all.
   *
   * Pass a memoised callback (`useCallback(() => feed.items, [feed.items])`) so the
   * derived-signal memo is not invalidated on every render.
   */
  recommendationItemsSource?: () => RecommendationItemVM[];
}

export function useDynamicAlgorithmSignals(options: UseDynamicAlgorithmSignalsOptions = {}) {
  const { surface = 'home', initialSignalKey = 'all', onSelectSignal, recommendationItemsSource } = options;

  const currentUser = useStore((state) => state.currentUser);
  const wishlist = useStore((state) => state.wishlist);
  const { listings } = useBackendData();
  const { categories: taxonomyCategories } = useTaxonomy();

  const recommendationItems = useMemo<RecommendationItemVM[]>(
    () => (recommendationItemsSource ? recommendationItemsSource() : []),
    [recommendationItemsSource],
  );

  const [profile, setProfile] = useState<AlgorithmTransparencyProfile | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [activeSignalKey, setActiveSignalKey] = useState<string>(initialSignalKey);

  // Load algorithm transparency profile
  const loadProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    try {
      const prof = await fetchAlgorithmProfile();
      setProfile(prof);
    } catch {
      setProfile(null);
    } finally {
      setIsLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, currentUser?.id]);

  // Load recent searches
  useEffect(() => {
    loadRecentSearchStrings(currentUser?.id)
      .then(setRecentSearches)
      .catch(() => setRecentSearches([]));
  }, [currentUser?.id]);

  // Extract brand affinities from user's wishlist
  const wishlistBrands = useMemo(() => {
    if (!wishlist || wishlist.length === 0) return [];
    const brands = listings
      .filter((l) => wishlist.includes(l.id) && l.brand)
      .map((l) => l.brand as string);
    return Array.from(new Set(brands));
  }, [wishlist, listings]);

  // Derive ranked signals
  const signals = useMemo<DynamicSignalChip[]>(() => {
    return deriveDynamicSignals({
      profile,
      recommendationItems,
      taxonomyCategories,
      recentSearches,
      wishlistBrands,
      surface,
    });
  }, [profile, recommendationItems, taxonomyCategories, recentSearches, wishlistBrands, surface]);

  // Identify the currently selected chip
  const activeSignal = useMemo<DynamicSignalChip>(() => {
    const normalizedKey = normalizeFilterKey(activeSignalKey);
    const found = signals.find((s) => s.filterKey === normalizedKey || s.label.toLowerCase() === normalizedKey);
    return found || signals[0] || CURATED_BASELINE_SIGNALS[0];
  }, [signals, activeSignalKey]);

  // Closed-loop selection and boost
  const selectSignal = useCallback(
    (chip: DynamicSignalChip) => {
      setActiveSignalKey(chip.filterKey);
      void boostAlgorithmicSignal(currentUser?.id ?? null, chip);
      onSelectSignal?.(chip);
    },
    [currentUser?.id, onSelectSignal],
  );

  const selectSignalByKey = useCallback(
    (key: string) => {
      const normalized = normalizeFilterKey(key);
      const found = signals.find((s) => s.filterKey === normalized || s.label.toLowerCase() === normalized);
      if (found) {
        selectSignal(found);
      } else {
        setActiveSignalKey(key);
      }
    },
    [signals, selectSignal],
  );

  // Match predicate for filtering listings
  const matchesCurrentSignal = useCallback(
    (item: any): boolean => {
      return matchesSignal(item, activeSignal);
    },
    [activeSignal],
  );

  const isPersonalized = useMemo(() => {
    return signals.some((s) => s.isPersonalized && s.kind !== 'all');
  }, [signals]);

  return {
    signals,
    activeSignal,
    activeSignalKey,
    setActiveSignalKey: selectSignalByKey,
    selectSignal,
    matchesCurrentSignal,
    isPersonalized,
    isLoading: isLoadingProfile,
    refreshSignals: loadProfile,
  };
}
