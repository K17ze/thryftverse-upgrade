import { useState, useCallback, useRef } from 'react';
import type { CreatorDocument } from './composition';
import { HistoryStack, type HistoryCoalescing, type HistoryContext, type HistoryPushOptions, type HistoryRestore } from './history';

export interface UseHistoryStack {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undo: () => HistoryRestore | null;
  redo: () => HistoryRestore | null;
  push: (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing, options?: HistoryPushOptions) => void;
  /** Records an uncommitted live preview so undo discards it instead of
      popping the last committed entry. `previewKey` identifies the commit
      that finalizes the preview (e.g. the slider's property key). */
  notePreview: (doc: CreatorDocument, previewKey: string) => void;
  current: () => CreatorDocument;
  reset: (doc: CreatorDocument) => void;
}

/**
 * Manages the undo/redo history stack for the Creator document.
 *
 * Wraps the `HistoryStack` class (capped at 50 entries with FIFO shift) and
 * mirrors its `canUndo`/`canRedo`/`undoLabel`/`redoLabel` into React state so
 * the UI can react to history changes. The `syncHistoryButtons` logic that
 * previously lived in `CreatorContext` is internal to this hook — callers
 * only need to invoke `push`/`undo`/`redo`/`reset` and read the state flags.
 *
 * `getContext` is invoked at push time to stamp each entry with where the
 * edit happened (active page + selection); undo/redo hand it back so the
 * caller can restore that context.
 */
export function useHistoryStack(initialDoc: CreatorDocument, getContext?: () => HistoryContext): UseHistoryStack {
  const historyRef = useRef(new HistoryStack(initialDoc));
  const getContextRef = useRef(getContext);
  getContextRef.current = getContext;
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  const [redoLabel, setRedoLabel] = useState<string | null>(null);

  const syncHistoryButtons = useCallback(() => {
    const h = historyRef.current;
    setCanUndo(h.canUndo());
    setCanRedo(h.canRedo());
    setUndoLabel(h.getUndoLabel());
    setRedoLabel(h.getRedoLabel());
  }, []);

  const push = useCallback((doc: CreatorDocument, label: string, coalesce: HistoryCoalescing = true, options?: HistoryPushOptions) => {
    historyRef.current.push(doc, label, coalesce, {
      context: options?.context ?? getContextRef.current?.(),
      previewKey: options?.previewKey,
    });
    syncHistoryButtons();
  }, [syncHistoryButtons]);

  const notePreview = useCallback((doc: CreatorDocument, previewKey: string) => {
    historyRef.current.notePreview(doc, previewKey);
    syncHistoryButtons();
  }, [syncHistoryButtons]);

  const reset = useCallback((doc: CreatorDocument) => {
    historyRef.current.reset(doc);
    syncHistoryButtons();
  }, [syncHistoryButtons]);

  const undo = useCallback((): HistoryRestore | null => {
    const restore = historyRef.current.undo();
    if (restore) {
      syncHistoryButtons();
    }
    return restore;
  }, [syncHistoryButtons]);

  const redo = useCallback((): HistoryRestore | null => {
    const restore = historyRef.current.redo();
    if (restore) {
      syncHistoryButtons();
    }
    return restore;
  }, [syncHistoryButtons]);

  const current = useCallback((): CreatorDocument => {
    return historyRef.current.current();
  }, []);

  return { canUndo, canRedo, undoLabel, redoLabel, undo, redo, push, notePreview, current, reset };
}
