import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from './useHaptic';
import { ProductAnalytics } from '../platform/product/productAnalytics';

/** Shared Saved-list interaction for discovery, product details and filing. */
export function useProductSave(itemId: string, onOrganize?: () => void) {
  const saved = useStore((state) => state.savedProducts.includes(itemId));
  const setSavedProduct = useStore((state) => state.setSavedProduct);
  const { show } = useToast();
  const haptic = useHaptic();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const currentItem = useRef(itemId);
  useEffect(() => {
    currentItem.current = itemId;
    return () => { currentItem.current = ''; };
  }, [itemId]);

  const toggle = useCallback(async () => {
    if (!itemId || inFlight.current) return;
    const nextSaved = !useStore.getState().isSavedProduct(itemId);
    inFlight.current = true;
    setPending(true);
    try {
      const result = await setSavedProduct(itemId, nextSaved);
      if (currentItem.current !== itemId) return;
      // Semantic haptic on confirmed outcome only: 'save' pattern for a
      // new save, light tap for removal. Nothing fires on failure.
      if (nextSaved) haptic.patterns.save(); else haptic.light();
      if (nextSaved) ProductAnalytics.itemSave(itemId);
      // Pinterest saved-view grammar: name the destination board when the
      // item lands in exactly one named collection; fail closed to a generic
      // "Saved" when there is no single named destination (never invent one).
      const destination = nextSaved && result.persisted
        ? useStore.getState().getItemCollections(itemId)
        : [];
      const savedLabel = result.persisted
        ? (destination.length === 1 && destination[0].name ? `Saved to ${destination[0].name}` : 'Saved')
        : 'Saved on this device';
      show(nextSaved ? savedLabel : 'Removed from Saved',
        result.persisted ? 'success' : 'info',
        nextSaved && onOrganize ? { action: { label: 'Organize', onPress: onOrganize } } : undefined);
    } catch {
      if (currentItem.current === itemId) {
        show("Couldn't confirm the change. Try again.", 'error');
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [itemId, setSavedProduct, haptic, show, onOrganize]);

  return { saved, pending, toggle };
}
