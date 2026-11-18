import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Share } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { useStore } from '../../store/useStore';
import { createOutfit } from '../../services/styleGraph';
import { haptics } from '../../utils/haptics';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope, type AccountScope } from '../../lib/accountScope';
import {
  buildShareMessage,
  OUTFIT_SLOTS,
  type OutfitItemsMap } from '../../components/outfitbuilder/outfitBuilderViewModels';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface BuilderConfirmSheetState {
  visible: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  confirmLabel?: string;
  variant?: 'default' | 'danger';
}

export interface UseOutfitBuilderActionsOptions {
  outfitItems: OutfitItemsMap;
  backgroundColor: string | undefined;
  filledCount: number;
  /** Clear-confirm callback — owned by the selection hook. */
  clearSelection: () => void;
}

export interface UseOutfitBuilderActionsResult {
  confirmSheet: BuilderConfirmSheetState;
  setConfirmSheet: Dispatch<SetStateAction<BuilderConfirmSheetState>>;
  isSaving: boolean;
  handleSave: () => Promise<void>;
  handleShare: () => Promise<void>;
  handleClear: () => void;
}

/**
 * Owns the builder's action domain: save-to-collection, share sheet, the
 * destructive clear-confirmation, and the confirmation-sheet state they
 * drive. Selection mechanics live in useOutfitBuilderSelection.
 */
export function useOutfitBuilderActions({
  outfitItems,
  backgroundColor,
  filledCount,
  clearSelection,
}: UseOutfitBuilderActionsOptions): UseOutfitBuilderActionsResult {
  const navigation = useNavigation<NavT>();
  const createCollectionFn = useStore((s) => s.createCollectionOnApi);
  const addToCollection = useStore((s) => s.addToCollectionOnApi);
  const addOutfitToStore = useStore((s) => s.addOutfit);

  const [confirmSheet, setConfirmSheet] = useState<BuilderConfirmSheetState>({
    visible: false, title: '', message: '', onConfirm: () => {} });
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeAttemptRef = useRef(0);
  const activeScopeRef = useRef<AccountScope | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = subscribeAccountScope(() => {
      const activeScope = activeScopeRef.current;
      if (activeScope && !isAccountScopeCurrent(activeScope)) {
        activeAttemptRef.current += 1;
        activeScopeRef.current = null;
        savingRef.current = false;
        setIsSaving(false);
        setConfirmSheet((current) => ({ ...current, visible: false }));
      }
    });
    return () => {
      mountedRef.current = false;
      activeAttemptRef.current += 1;
      activeScopeRef.current = null;
      unsubscribe();
    };
  }, []);

  const syncOutfit = useCallback(async (
    outfit: ReturnType<typeof createOutfit>,
    itemIds: string[],
    scope: AccountScope,
    attempt: number,
  ) => {
    const canPublish = () => mountedRef.current
      && activeAttemptRef.current === attempt
      && isAccountScopeCurrent(scope);
    const closeSheet = () => setConfirmSheet((current) => ({ ...current, visible: false }));
    const openOutcome = (title: string, message: string, confirmLabel: string, onConfirm: () => void) => {
      if (!canPublish()) return;
      setConfirmSheet({ visible: true, title, message, confirmLabel, onConfirm });
    };

    try {
      const collectionId = await createCollectionFn(
        outfit.name,
        `Outfit with ${itemIds.length} items — score ${outfit.score}`,
      );
      if (!isAccountScopeCurrent(scope)) return;

      const additionResults: Array<'confirmed' | 'queued' | 'unknown' | 'failed'> = [];
      for (const itemId of itemIds) {
        if (!isAccountScopeCurrent(scope)) return;
        try {
          await addToCollection(collectionId, itemId);
          additionResults.push('confirmed');
        } catch (error) {
          const details = error instanceof Error && 'details' in error ? error.details : undefined;
          const status = typeof details === 'object' && details !== null
            ? (details as { status?: unknown }).status
            : undefined;
          if (status === 'queued') additionResults.push('queued');
          else if (status === 'unknown') additionResults.push('unknown');
          else {
            if (error instanceof Error && 'status' in error) {
              const httpStatus = (error as Error & { status?: unknown }).status;
              if (typeof httpStatus === 'number' && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) {
                additionResults.push('failed');
              } else {
                additionResults.push('unknown');
              }
            } else {
              additionResults.push('unknown');
            }
          }
        }
        // Each store action performs a membership POST followed by a full
        // collection read. Wait for that read before starting the next item,
        // and stop if account ownership changed while it was in flight.
        if (!isAccountScopeCurrent(scope)) return;
      }
      if (!canPublish()) return;

      const confirmed = additionResults.filter((result) => result === 'confirmed').length;
      const queued = additionResults.filter((result) => result === 'queued').length;
      const unknown = additionResults.filter((result) => result === 'unknown').length;
      const failed = additionResults.filter((result) => result === 'failed').length;
      if (confirmed === itemIds.length) {
        haptics.success();
        openOutcome(
          'Outfit saved',
          `“${outfit.name}” is saved on this device and in your collections.`,
          'Done',
          () => navigation.goBack(),
        );
        return;
      }

      const statusParts: string[] = [];
      if (confirmed > 0) statusParts.push(`${confirmed} ${confirmed === 1 ? 'item' : 'items'} confirmed`);
      if (queued > 0) statusParts.push(`${queued} ${queued === 1 ? 'item' : 'items'} queued to sync`);
      if (unknown > 0) statusParts.push(`${unknown} ${unknown === 1 ? 'item' : 'items'} could not be confirmed`);
      if (failed > 0) statusParts.push(`${failed} ${failed === 1 ? 'item' : 'items'} could not be added`);
      openOutcome(
        'Outfit saved on this device',
        `The collection was created. ${statusParts.join('; ')}.`,
        'Done',
        () => navigation.navigate('CollectionDetail', { collectionId }),
      );
    } catch (error) {
      if (!canPublish()) return;
      const details = error instanceof Error && 'details' in error ? error.details : undefined;
      const detailsStatus = typeof details === 'object' && details !== null
        ? (details as { status?: unknown }).status
        : undefined;
      const httpStatus = error instanceof Error && 'status' in error
        ? (error as Error & { status?: unknown }).status
        : undefined;
      if (detailsStatus === 'not_sent') {
        openOutcome(
          'Outfit saved on this device',
          'The collection request was not sent. Reconnect, then retry the collection sync.',
          'Retry sync',
          () => { void retrySync(); },
        );
      } else if (detailsStatus === 'unknown' || httpStatus === 408 || (typeof httpStatus === 'number' && httpStatus >= 500)) {
        openOutcome(
          'Outfit saved on this device',
          'We could not confirm whether the collection was created. Check your collections before retrying.',
          'Done',
          closeSheet,
        );
      } else {
        openOutcome(
          'Outfit saved on this device',
          'The collection could not be created. Your outfit is still saved on this device.',
          'Done',
          closeSheet,
        );
      }
    }

    async function retrySync() {
      if (!canPublish() || savingRef.current) return;
      savingRef.current = true;
      activeScopeRef.current = scope;
      setIsSaving(true);
      const nextAttempt = activeAttemptRef.current + 1;
      activeAttemptRef.current = nextAttempt;
      try {
        await syncOutfit(outfit, itemIds, scope, nextAttempt);
      } finally {
        if (activeAttemptRef.current === nextAttempt) {
          savingRef.current = false;
          activeScopeRef.current = null;
          if (mountedRef.current) setIsSaving(false);
        }
      }
    }
  }, [createCollectionFn, addToCollection, navigation]);

  const handleSave = useCallback(async () => {
    if (filledCount < 2) {
      setConfirmSheet({
        visible: true,
        title: 'Need more items',
        message: 'Select at least 2 items to save an outfit.',
        confirmLabel: 'OK',
        onConfirm: () => {} });
      return;
    }
    // The ref is set before local state updates so same-tick presses share
    // one local outfit and one non-idempotent collection creation.
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    const scope = getAccountScope();
    activeScopeRef.current = scope;
    const attempt = activeAttemptRef.current + 1;
    activeAttemptRef.current = attempt;

    try {
      const outfit = createOutfit(outfitItems);
      const itemIds = OUTFIT_SLOTS.map((slot) => outfitItems[slot]?.id).filter(Boolean) as string[];
      addOutfitToStore({
        id: outfit.id,
        name: outfit.name,
        itemIds,
        backgroundColor,
        createdAt: outfit.createdAt,
        updatedAt: outfit.createdAt });
      setConfirmSheet({
        visible: true,
        title: 'Saving outfit',
        message: 'Saved on this device. Creating its collection now.',
        confirmLabel: 'Saving…',
        onConfirm: () => {}, });
      await syncOutfit(outfit, itemIds, scope, attempt);
    } catch {
      if (mountedRef.current && activeAttemptRef.current === attempt && isAccountScopeCurrent(scope)) {
        setConfirmSheet({
          visible: true,
          title: 'Outfit could not be saved',
          message: 'We could not save this outfit on your device. Try again.',
          confirmLabel: 'Done',
          onConfirm: () => setConfirmSheet((current) => ({ ...current, visible: false })),
        });
      }
    } finally {
      if (activeAttemptRef.current === attempt) {
        savingRef.current = false;
        activeScopeRef.current = null;
        if (mountedRef.current) setIsSaving(false);
      }
    }
  }, [filledCount, outfitItems, backgroundColor, addOutfitToStore, syncOutfit]);

  const handleShare = useCallback(async () => {
    if (filledCount < 1) {
      setConfirmSheet({
        visible: true,
        title: 'No items',
        message: 'Add at least one item to share your outfit.',
        confirmLabel: 'OK',
        onConfirm: () => {} });
      return;
    }
    const outfit = createOutfit(outfitItems);
    try {
      await Share.share({
        message: buildShareMessage(outfit.name, outfitItems) });
    } catch { /* user cancelled */ }
  }, [filledCount, outfitItems]);

  const handleClear = useCallback(() => {
    setConfirmSheet({
      visible: true,
      title: 'Clear Outfit?',
      message: 'This will remove all selected items.',
      confirmLabel: 'Clear',
      variant: 'danger',
      onConfirm: clearSelection });
  }, [clearSelection]);

  return {
    confirmSheet,
    setConfirmSheet,
    isSaving,
    handleSave,
    handleShare,
    handleClear };
}
