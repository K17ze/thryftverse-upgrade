import { useCallback } from 'react';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { inventoryTabLabel, type InventoryFilterTab } from './types';

/**
 * The word for each filter tab, in the reader's language.
 *
 * A status tab is a filter for one listing status, so it takes the status vocabulary's own word —
 * the same word that row's badge uses (packages/domain/listingStatus.js → listing:status.*.label).
 * Only 'all' and 'offers' carry copy of their own, because neither is a status.
 *
 * This is one function on purpose. Two surfaces need a tab's word — the rail renders it, and the
 * search-empty message has to name the filter the reader is standing in. When only the rail knew
 * how to resolve it, the empty message passed the internal key instead and a seller read
 * `No results for "nike" in underReview`.
 */
export function useInventoryTabLabels(): (tab: InventoryFilterTab) => string {
  const { t: inventoryWord } = useAppTranslation('inventory');
  const { t: statusWord } = useAppTranslation('listing');

  return useCallback((tab: InventoryFilterTab): string => {
    const label = inventoryTabLabel(tab);
    return label.namespace === 'listing' ? statusWord(label.key) : inventoryWord(label.key);
  }, [inventoryWord, statusWord]);
}
