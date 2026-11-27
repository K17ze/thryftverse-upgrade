import { useMemo } from 'react';

import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  AUCTION_SORT_VALUE,
  contextualSortValues,
  isSortOptionValue,
  type SortOption,
} from './filterTypes';

// The single owner of the sort words. Values are a persisted contract (see
// filterTypes.ts); every surface that displays a sort — the browse dropdown,
// the category sort pill and menu, the filter sheet's sort section, the search
// results sort sheet, the applied-sort chip — renders through this hook, so a
// translation of one string is a translation of all of them and the label a
// screen reader reads is always the label the eye reads.

/** A sort the UI can render: the persisted value, the visible words, and the
 *  spoken form of those same words. */
export interface SortOptionChoice {
  value: SortOption;
  label: string;
  accessibilityLabel: string;
}

// Keyed off the stable value, never off display text, so a translation can
// never change which option a row refers to.
const SORT_LABEL_KEY: Record<SortOption, string> = {
  Recommended: 'sortOptions.recommended',
  Newest: 'sortOptions.newest',
  'Price: Low to High': 'sortOptions.priceLowest',
  'Price: High to Low': 'sortOptions.priceHighest',
  'Most liked': 'sortOptions.mostLiked',
  'Ending soon': 'sortOptions.endingSoonest',
};

/** Resolve one persisted sort value to its words. An unknown value — a sort
 *  written by an older build, or one the backend rejected — is shown as
 *  itself rather than silently renamed to a different sort. */
export function useSortLabel(): (value: string) => string {
  const { t } = useAppTranslation('filters');
  return useMemo(() => (value: string): string => {
    if (!isSortOptionValue(value)) return value;
    return t(SORT_LABEL_KEY[value]);
  }, [t]);
}

/**
 * The selectable sort options for one browse/search context, with words.
 *
 * `selectedSort` is the value the surface is currently applying. A sort the
 * user already chose never drops out of the list because this context happens
 * not to offer it: the row has to stay selectable so the trigger keeps naming
 * the sort it is really applying and the user can move off it knowingly. The
 * filter sheet and the search results sheet each used to pass a literal
 * `'auction'` in place of the query to force this; the rule lives here now.
 */
export function useContextualSortOptions(
  categoryId: string,
  searchQuery?: string,
  selectedSort?: string,
): SortOptionChoice[] {
  const { t } = useAppTranslation('filters');
  const values = useMemo(() => {
    const contextual = contextualSortValues(categoryId, searchQuery);
    if (selectedSort === AUCTION_SORT_VALUE && !contextual.includes(AUCTION_SORT_VALUE)) {
      contextual.push(AUCTION_SORT_VALUE);
    }
    return contextual;
  }, [categoryId, searchQuery, selectedSort]);
  return useMemo(() => values.map((value) => {
    const label = t(SORT_LABEL_KEY[value]);
    return {
      value,
      label,
      accessibilityLabel: t('sortOptions.sortByA11y', { label }),
    };
  }), [values, t]);
}
