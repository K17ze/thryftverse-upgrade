import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { AppState } from 'react-native';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { CreatorDraftService, DraftPendingDeletionError } from '../../core/projectStore/drafts';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';

const AUTOSAVE_INTERVAL_MS = 5000;
type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export interface UseAutosaveOptions {
  document: CreatorDocument;
  documentRef: MutableRefObject<CreatorDocument>;
  isDirty: boolean;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  lastSavedDocRef: MutableRefObject<string>;
}

export interface UseAutosave {
  autosaveStatus: AutosaveStatus;
  saveDraft: () => Promise<void>;
  retryAutosave: () => Promise<void>;
}

/** One persistence path for explicit saves, debounce, background and exit. */
export function useAutosave({
  document,
  documentRef,
  isDirty,
  setIsDirty,
  lastSavedDocRef,
}: UseAutosaveOptions): UseAutosave {
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  const updateStatus = useCallback((status: AutosaveStatus) => {
    if (mountedRef.current) setAutosaveStatus(status);
  }, []);

  const saveDraft = useCallback((): Promise<void> => {
    const result = queueRef.current.then(async () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      updateStatus('saving');
      const id = documentRef.current.id;
      try {
        // Drain edits that arrive during file copying before Save & Close
        // resolves; a newer revision must never be marked saved by an old one.
        while (documentRef.current.id === id) {
          const snapshot = documentRef.current;
          const serialized = JSON.stringify(snapshot);
          await CreatorDraftService.saveDraft(snapshot);
          if (documentRef.current.id !== id) return;
          lastSavedDocRef.current = serialized;
          if (JSON.stringify(documentRef.current) !== serialized) continue;
          dirtyRef.current = false;
          if (mountedRef.current) setIsDirty(false);
          updateStatus('saved');
          CreatorAnalytics.draftSave(snapshot.type);
          return;
        }
      } catch (error) {
        // Delete-undo window: the draft is leaving, so the write is
        // skipped rather than failed — no 'failed' toast for an expected
        // veto. Dirty state is kept so a save after an undo still lands.
        if (error instanceof DraftPendingDeletionError) {
          updateStatus('idle');
          return;
        }
        updateStatus('failed');
        // Callers use rejection to keep the editor open and show recovery.
        throw error;
      }
    });
    queueRef.current = result.catch(() => {});
    return result;
  }, [documentRef, lastSavedDocRef, setIsDirty, updateStatus]);

  const retryAutosave = useCallback(async () => {
    if (!dirtyRef.current || JSON.stringify(documentRef.current) === lastSavedDocRef.current) return;
    await saveDraft();
  }, [documentRef, lastSavedDocRef, saveDraft]);

  useEffect(() => {
    if (!isDirty) return;
    updateStatus('idle');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void retryAutosave().catch(() => {});
    }, AUTOSAVE_INTERVAL_MS);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [document, isDirty, retryAutosave, updateStatus]);

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void retryAutosave().catch(() => {});
      }
    });
    return () => {
      mountedRef.current = false;
      subscription.remove();
      if (timerRef.current) clearTimeout(timerRef.current);
      void retryAutosave().catch(() => {});
    };
  }, [retryAutosave]);

  return { autosaveStatus, saveDraft, retryAutosave };
}
