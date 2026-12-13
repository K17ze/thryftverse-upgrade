import { useCallback, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from './useHaptic';
import { useSignupWall } from './useSignupWall';

// Session-scoped guard — a plain module binding so the teaching toast can
// appear at most once per app session across every surface. The persisted
// `hasSeenSaveToListHint` store flag is the cross-session guard.
let hintShownThisSession = false;

interface SavePickerListing {
  id: string;
  title?: string | null;
  images?: readonly string[];
  brand?: string | null;
}

/**
 * Two-tier save wiring shared by every discovery surface.
 *
 * Tier 1 — quick-save: `handleQuickSave` awaits the canonical saved action.
 * Tier 2 — file to a list: `handleSaveLongPress` (or the one-shot teaching
 * toast) opens the collection picker via `savePickerItemId`.
 *
 * Teaching the second gesture (Instagram audit P1): the first time a user
 * quick-saves an item that isn't already filed in a collection, a single
 * quiet toast offers "Add to a list". It shows at most once per session
 * and stops permanently once the picker has been used or the hint has been
 * dismissed — it teaches, it never nags.
 */
export function useSaveToCollectionPicker() {
  const { show } = useToast();
  const haptic = useHaptic();
  const { requireAuth } = useSignupWall();

  const setSavedProduct = useStore((s) => s.setSavedProduct);
  const pendingItems = useRef(new Set<string>());
  const isSavedProduct = useStore((s) => s.isSavedProduct);
  const getItemCollections = useStore((s) => s.getItemCollections);
  const hasSeenSaveToListHint = useStore((s) => s.hasSeenSaveToListHint);
  const markSaveToListHintSeen = useStore((s) => s.markSaveToListHintSeen);

  const [savePickerItem, setSavePickerItem] = useState<{
    id: string;
    preview?: { title: string; imageUri?: string; brand?: string };
  } | null>(null);

  const openSavePicker = useCallback(({ id, title, images, brand }: SavePickerListing) => {
    // Opening the picker — from any entry point — means the second save
    // gesture has been learned. Never teach it again.
    markSaveToListHintSeen();
    setSavePickerItem({ id, preview: title ? { title, imageUri: images?.[0], brand: brand ?? undefined } : undefined });
  }, [markSaveToListHintSeen]);

  const closeSavePicker = useCallback(() => setSavePickerItem(null), []);

  const handleSaveLongPress = useCallback((item: SavePickerListing) => {
    // "File to a list" is account-backed — collections live on the API.
    if (!requireAuth('save_item')) return;
    haptic.selection();
    openSavePicker(item);
  }, [requireAuth, haptic, openSavePicker]);

  const handleQuickSave = useCallback(async (item: SavePickerListing) => {
    if (pendingItems.current.has(item.id)) return;
    pendingItems.current.add(item.id);
    // No haptic here: every caller routes the toggle through the discovery
    // tile's save control, which owns the punctuation exactly once (save
    // pattern on affirm, light tap on cancel — §27.9). A second punctuation
    // from the commit path would double-tap the affirmation.
    const wasSaved = isSavedProduct(item.id);
    try {
      const result = await setSavedProduct(item.id, !wasSaved);

      // Teach organizing only after a confirmed save and at most once.
      if (wasSaved || hasSeenSaveToListHint || hintShownThisSession) return;
      if (getItemCollections(item.id).length > 0) return;

      hintShownThisSession = true;
      show(result.persisted ? 'Saved' : 'Saved on this device', result.persisted ? 'success' : 'info', {
        action: {
          label: 'Add to a list',
          onPress: () => {
            if (!requireAuth('save_item')) return;
            openSavePicker(item);
          },
        },
        onDismiss: markSaveToListHintSeen,
      });
    } catch {
      show("Couldn't confirm the change. Try again.", 'error');
    } finally {
      pendingItems.current.delete(item.id);
    }
  }, [getItemCollections, hasSeenSaveToListHint, isSavedProduct, markSaveToListHintSeen, openSavePicker, requireAuth, show, setSavedProduct]);

  /**
   * Teaches the hold-to-file gesture on surfaces where items are already
   * saved (the Closet) — there is no quick-save tap to piggyback on there.
   * Same guards as the quick-save hint: once per session, never again once
   * the gesture has been learned or dismissed.
   */
  const teachLongPressHint = useCallback(() => {
    if (hasSeenSaveToListHint || hintShownThisSession) return;
    hintShownThisSession = true;
    show('Hold a saved item to add it to a list', 'info', {
      onDismiss: markSaveToListHintSeen,
    });
  }, [hasSeenSaveToListHint, markSaveToListHintSeen, show]);

  return {
    savePickerItemId: savePickerItem?.id ?? null,
    savePickerPreview: savePickerItem?.preview,
    handleQuickSave,
    handleSaveLongPress,
    closeSavePicker,
    teachLongPressHint,
  };
}
