import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { AppState } from 'react-native';
import type { CreatorDocument } from '../projectStore/composition';
import { duplicateDocument } from '../projectStore/composition/duplicateDocument';
import { CreatorDraftService, DraftPendingDeletionError, subscribeDraftRemovalUndo } from '../projectStore/drafts';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { AutosaveScheduler } from '../recovery/autosaveScheduler';
import { getAccountScope, isAccountScopeCurrent } from '../../../lib/accountScope';
import type { CreatorDraftStorageHandle } from '../projectStore/draftStorage';

const AUTOSAVE_INTERVAL_MS = 5000;
type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export class DraftDocumentChangedDuringSaveError extends Error {
  constructor() {
    super('The active draft changed while it was being saved.');
    this.name = 'DraftDocumentChangedDuringSaveError';
  }
}

export class DraftAccountChangedDuringSaveError extends Error {
  constructor() {
    super('The account changed while this draft was being saved.');
    this.name = 'DraftAccountChangedDuringSaveError';
  }
}

export interface UseAutosaveOptions {
  document: CreatorDocument;
  documentRef: MutableRefObject<CreatorDocument>;
  isDirty: boolean;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  lastSavedDocRef: MutableRefObject<string>;
  /** The editor's original identity remains valid, including guest sessions. */
  isDraftSessionCurrent?: () => boolean;
  getDocumentRevision?: () => number;
  /** Undefined retains legacy callers; null is an unavailable editor scope. */
  draftStorage?: CreatorDraftStorageHandle | null;
}

export interface UseAutosave {
  autosaveStatus: AutosaveStatus;
  saveDraft: () => Promise<void>;
  saveDraftSnapshot: (reviewedDocument?: CreatorDocument) => Promise<CreatorDocument>;
  retryAutosave: () => Promise<void>;
  /** Explicitly preserve a snapshot as an unassigned device-local copy. */
  saveDeviceRecoveryCopy: () => Promise<void>;
}

/** One persistence path for explicit saves, debounce, background and exit. */
export function useAutosave({
  document,
  documentRef,
  isDirty,
  setIsDirty,
  lastSavedDocRef,
  isDraftSessionCurrent,
  getDocumentRevision,
  draftStorage,
}: UseAutosaveOptions): UseAutosave {
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('idle');
  const mountedRef = useRef(true);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const deferredSaveRef = useRef(false);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const schedulerRef = useRef<AutosaveScheduler | null>(null);
  const recoveryCopyRef = useRef<Promise<void> | null>(null);
  const documentId = document.id;
  const documentRevision = getDocumentRevision?.();

  const updateStatus = useCallback((status: AutosaveStatus) => {
    if (mountedRef.current) setAutosaveStatus(status);
  }, []);

  const saveDraftSnapshot = useCallback((reviewedDocument?: CreatorDocument): Promise<CreatorDocument> => {
    // Bind an explicit save to the document visible when it was requested,
    // even when it must wait behind another persistence operation.
    const requestedId = reviewedDocument?.id ?? documentRef.current.id;
    const scope = getAccountScope();
    const ensureCurrent = () => {
      if (draftStorage === null || !isAccountScopeCurrent(scope) || (isDraftSessionCurrent && !isDraftSessionCurrent())) {
        throw new DraftAccountChangedDuringSaveError();
      }
    };
    const result = queueRef.current.then(async () => {
      updateStatus('saving');
      deferredSaveRef.current = false;
      const id = requestedId;
      try {
        ensureCurrent();
        if (documentRef.current.id !== id) throw new DraftDocumentChangedDuringSaveError();
        // Drain edits that arrive during file copying before Save & Close
        // resolves; a newer revision must never be marked saved by an old one.
        while (documentRef.current.id === id) {
          const snapshot = documentRef.current;
          if (reviewedDocument && snapshot !== reviewedDocument) throw new DraftDocumentChangedDuringSaveError();
          const serialized = JSON.stringify(snapshot);
          ensureCurrent();
          const persisted = draftStorage
            ? await draftStorage.saveDraft(snapshot)
            : await CreatorDraftService.saveDraft(snapshot);
          ensureCurrent();
          if (documentRef.current.id !== id) throw new DraftDocumentChangedDuringSaveError();
          lastSavedDocRef.current = serialized;
          if (JSON.stringify(documentRef.current) !== serialized) continue;
          dirtyRef.current = false;
          if (mountedRef.current) setIsDirty(false);
          updateStatus('saved');
          CreatorAnalytics.draftSave(snapshot.type);
          return persisted;
        }
        throw new DraftDocumentChangedDuringSaveError();
      } catch (error) {
        // Delete-undo window: the draft is leaving, so the write is
        // skipped rather than failed — no 'failed' toast for an expected
        // veto. Dirty state is kept so a save after an undo still lands.
        if (error instanceof DraftPendingDeletionError) {
          deferredSaveRef.current = true;
          updateStatus('idle');
          // Explicit callers (Save & Close, quick save, publish save-as-draft)
          // must not interpret a veto as a successful persistence.
          throw error;
        }
        updateStatus('failed');
        // Callers use rejection to keep the editor open and show recovery.
        throw error;
      }
    });
    queueRef.current = result.catch(() => {});
    return result;
  }, [documentRef, draftStorage, isDraftSessionCurrent, lastSavedDocRef, setIsDirty, updateStatus]);

  const saveDraft = useCallback(async () => { await saveDraftSnapshot(); }, [saveDraftSnapshot]);

  // Latest-callback refs so the scheduler (created once) always invokes
  // the current saveDraft/updateStatus closures.
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;
  const updateStatusRef = useRef(updateStatus);
  updateStatusRef.current = updateStatus;

  // Autosave cadence — the tested AutosaveScheduler owns trailing
  // debounce (idleMs after the last edit), the max-interval cap during
  // edit storms, immediate flushes, and bounded retry-with-backoff on
  // failure. The previous hand-rolled 5s timer fired once per dirty
  // transition and NEVER retried: a failed autosave left the draft
  // dirty with no pending timer until the next edit (F4).
  useEffect(() => {
    const scheduler = new AutosaveScheduler({
      onSave: async () => {
        deferredSaveRef.current = false;
        try {
          await saveDraftRef.current();
        } catch (error) {
          if (error instanceof DraftDocumentChangedDuringSaveError) return 'rerun';
          if (!deferredSaveRef.current) throw error;
        }
        return deferredSaveRef.current ? 'deferred' : undefined;
      },
      idleMs: AUTOSAVE_INTERVAL_MS,
      // Defaults: 30s max-interval cap, 2 retries at 1.5s/3s backoff.
      onRetry: () => updateStatusRef.current('failed'),
      onExhausted: () => updateStatusRef.current('failed'),
    });
    schedulerRef.current = scheduler;
    return () => {
      schedulerRef.current = null;
      scheduler.dispose();
    };
  }, []);

  // A deferred save is intentionally parked while the draft is in its
  // delete-undo window. Wake it only when the matching draft is restored;
  // otherwise a timer retry could recreate a draft after deletion expires.
  useEffect(() => {
    if (draftStorage === null) return;
    const subscribe = draftStorage ? draftStorage.subscribeDraftRemovalUndo.bind(draftStorage) : subscribeDraftRemovalUndo;
    const wake = () => {
      const scheduler = schedulerRef.current;
      // The undo can race an in-flight deletion veto.
      if (deferredSaveRef.current || scheduler?.hasPendingEdits || scheduler?.isSaving) {
        scheduler?.wakeDeferred();
      }
    };
    try { return subscribe(documentId, wake); } catch { return; }
  }, [documentId, draftStorage]);

  // Drive the cadence from document/isDirty transitions:
  //   - dirty + document changed → noteEdit() re-arms the debounce;
  //   - clean → markClean() cancels pending autosave timers (an explicit
  //     Save & Close already persisted this revision).
  // The scheduler's own dirty flag mirrors isDirty closely enough: its
  // saves clear React isDirty via saveDraft → this effect markCleans;
  // its failures leave isDirty true and its internal retry timer keeps
  // firing without needing further React renders.
  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler) return;
    if (!isDirty) {
      scheduler.markClean();
      return;
    }
    updateStatus('idle');
    scheduler.noteEdit();
  }, [document, isDirty, updateStatus]);

  const retryAutosave = useCallback(async () => {
    if (!dirtyRef.current || JSON.stringify(documentRef.current) === lastSavedDocRef.current) return;
    await saveDraft();
  }, [documentRef, lastSavedDocRef, saveDraft]);

  const saveDeviceRecoveryCopy = useCallback((): Promise<void> => {
    if (recoveryCopyRef.current) return recoveryCopyRef.current;
    if (documentRef.current.id !== documentId || (getDocumentRevision && getDocumentRevision() !== documentRevision)) {
      return Promise.reject(new DraftDocumentChangedDuringSaveError());
    }
    let copy: CreatorDocument;
    try {
      copy = duplicateDocument(documentRef.current);
    } catch (error) {
      return Promise.reject(error);
    }
    const operation = CreatorDraftService.saveDraft(copy).then(() => undefined).finally(() => {
      if (recoveryCopyRef.current === operation) recoveryCopyRef.current = null;
    });
    recoveryCopyRef.current = operation;
    return operation;
  }, [documentId, documentRef, documentRevision, getDocumentRevision]);

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        // Immediate flush — the same save-on-background trigger Snap's
        // draft container uses. Guarded exactly like retryAutosave so a
        // clean document never pays for a no-op write.
        if (dirtyRef.current && JSON.stringify(documentRef.current) !== lastSavedDocRef.current) {
          schedulerRef.current?.requestSaveNow();
        }
      }
    });
    return () => {
      mountedRef.current = false;
      subscription.remove();
      // Unmount flush — drain whatever the queue holds so a navigation
      // away never strands the newest revision (scheduler timers are
      // already disposed by the cadence effect's cleanup).
      void retryAutosave().catch(() => {});
    };
  }, [retryAutosave, documentRef, lastSavedDocRef]);

  return { autosaveStatus, saveDraft, saveDraftSnapshot, retryAutosave, saveDeviceRecoveryCopy };
}
