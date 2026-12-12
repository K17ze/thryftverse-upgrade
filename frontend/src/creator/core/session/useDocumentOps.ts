import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CreatorDocument } from '../projectStore/composition';
import type { HistoryCoalescing } from '../projectStore/history';
import { resizeDocumentAspect } from '../projectStore/composition';
import { namespaceT } from '../../../i18n/i18n';

export interface UseDocumentOpsOptions {
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  pushHistory: (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
}

export interface UseDocumentOps {
  updateMetadata: (updates: Partial<CreatorDocument['metadata']>) => void;
  /** No-history metadata write for session state that should persist into
      drafts but must not pollute undo (e.g. playheadMs). */
  updateMetadataLive: (updates: Partial<CreatorDocument['metadata']> | ((current: CreatorDocument['metadata']) => Partial<CreatorDocument['metadata']> | null)) => void;
  updateCanvas: (updates: Partial<CreatorDocument['canvas']>) => void;
  /** Change the canvas format and re-authorise the composition to fit the new frame. */
  resizeCanvasAspect: (aspectRatio: number) => void;
}

/** Document-level mutations: metadata and canvas settings. */
export function useDocumentOps({
  setDocumentState,
  pushHistory,
  setIsDirty,
}: UseDocumentOpsOptions): UseDocumentOps {
  const updateMetadata = useCallback((updates: Partial<CreatorDocument['metadata']>) => {
    setDocumentState((prev) => {
      const doc = { ...prev, metadata: { ...prev.metadata, ...updates }, updatedAt: new Date().toISOString() };
      pushHistory(doc, namespaceT('creator')('composer.history.updateSettings'), JSON.stringify(['metadata', Object.keys(updates).sort()]));
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  // No-history metadata write — same merge as updateMetadata but skips the
  // undo stack. For session state (playhead position) that must persist
  // into drafts via autosave/saveDraft without polluting undo.
  const updateMetadataLive = useCallback((updates: Partial<CreatorDocument['metadata']> | ((current: CreatorDocument['metadata']) => Partial<CreatorDocument['metadata']> | null)) => {
    setDocumentState((prev) => {
      const resolved = typeof updates === 'function' ? updates(prev.metadata) : updates;
      if (!resolved) return prev;
      const doc = { ...prev, metadata: { ...prev.metadata, ...resolved }, updatedAt: new Date().toISOString() };
      setIsDirty(true);
      return doc;
    });
  }, [setDocumentState, setIsDirty]);

  const updateCanvas = useCallback((updates: Partial<CreatorDocument['canvas']>) => {
    setDocumentState((prev) => {
      const doc = { ...prev, canvas: { ...prev.canvas, ...updates }, updatedAt: new Date().toISOString() };
      pushHistory(doc, namespaceT('creator')('composer.history.updateCanvas'), JSON.stringify(['canvas', Object.keys(updates).sort()]));
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  /**
   * Change the canvas format. Not `updateCanvas({ aspectRatio })`: layer boxes are normalized
   * per axis, so the frame's aspect is baked into the shape of everything on it, and a format
   * change that only writes the canvas field leaves every layer distorted. The composition layer
   * owns the answer; this wraps it in one undoable document write. An unusable ratio or the same
   * frame is a no-op that records nothing.
   */
  const resizeCanvasAspect = useCallback((aspectRatio: number) => {
    setDocumentState((prev) => {
      const resized = resizeDocumentAspect(prev, aspectRatio);
      if (resized === prev) return prev;
      const doc = { ...resized, updatedAt: new Date().toISOString() };
      pushHistory(doc, namespaceT('creator')('composer.history.resizeCanvas'), JSON.stringify(['canvas', 'aspectRatio']));
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  return { updateMetadata, updateMetadataLive, updateCanvas, resizeCanvasAspect };
}
