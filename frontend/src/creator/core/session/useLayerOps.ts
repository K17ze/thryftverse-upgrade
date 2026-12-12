import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CreatorDocument, CreatorLayer } from '../projectStore/composition';
import {
  addLayerToPage,
  updateLayerInPage,
  removeLayerFromPage,
  getAllLayersSorted,
  reorderLayerZ,
  moveLayerToIndex,
  duplicateLayerInPage,
} from '../projectStore/composition';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { layerEditHistoryKey, type HistoryCoalescing, type HistoryPushOptions } from '../projectStore/history';
import { namespaceT } from '../../../i18n/i18n';
import { layerTypeLabel } from '../../shared/layerUtils';

export interface UseLayerOpsOptions {
  document: CreatorDocument;
  activePageIndex: number;
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  pushHistory: (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing, options?: HistoryPushOptions) => void;
  /** Registers a live (no-history) preview doc with the history stack so
      undo discards it instead of popping the last committed entry.
      `previewKey` identifies the commit that finalizes the preview. */
  notePreview?: (doc: CreatorDocument, previewKey: string) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  setSelectedLayerId: Dispatch<SetStateAction<string | null>>;
}

export interface UseLayerOps {
  /** Adds a layer. Returns false when the add was rejected — currently
   *  a second media layer on a poster page that is not an image
   *  photo-overlay — so the caller can offer a fallback (e.g. "add as
   *  new frame") instead of failing silently. */
  addLayer: (layer: CreatorLayer) => boolean;
  updateLayer: (id: string, updates: Partial<CreatorLayer>, label?: string, options?: { discrete?: boolean }) => void;
  /** Live (no-history) layer update — mutates document state without pushing
      to the undo/redo stack. */
  updateLayerLive: (id: string, updates: Partial<CreatorLayer>) => void;
  commitLayerTransform: (id: string, updates: Partial<CreatorLayer>, label: string) => void;
  applyLayerLayout: (pageId: string, updates: Array<{ id: string; updates: LayoutTransform }>, label: string, options?: { includePositioned: boolean }) => void;
  /** Removes a layer from its page. `pageIndex` targets a specific page —
      the timeline's clip delete passes the clip's OWNING page, because
      `activePageIndex` can point elsewhere during playback-follow and a
      wrong-page removal silently no-ops while the caller believes it
      deleted. Omitted = the active page (canvas layer actions). */
  removeLayer: (id: string, pageIndex?: number) => void;
  duplicateLayer: (id: string) => void;
  reorderLayer: (id: string, direction: 'front' | 'forward' | 'backward' | 'back') => void;
  moveLayerInStack: (pageId: string, id: string, anchorId: string, side: 'front' | 'back') => void;
  toggleLayerLock: (id: string) => void;
  toggleLayerVisibility: (id: string) => void;
  alignLayerToCenter: (layerId: string) => void;
  alignLayerToHorizontalCenter: (layerId: string) => void;
  alignLayerToVerticalCenter: (layerId: string) => void;
}

export type LayoutTransform = Pick<CreatorLayer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'zIndex' | 'scale'>;

/** Layer CRUD mutations committed through the history stack. */
export function useLayerOps({
  document,
  activePageIndex,
  setDocumentState,
  pushHistory,
  notePreview,
  setIsDirty,
  setSelectedLayerId,
}: UseLayerOpsOptions): UseLayerOps {
  const pendingRemovals = useRef(new Map<string, { pageId: string; type: CreatorLayer['type'] }>());
  const [removalAttemptRevision, setRemovalAttemptRevision] = useState(0);

  // Observe committed document state before reporting a deletion. A queued
  // removal can be rejected by a newer locked-layer state even when its
  // callback was created from an unlocked render snapshot.
  useEffect(() => {
    if (pendingRemovals.current.size === 0) return;
    for (const [id, pending] of pendingRemovals.current) {
      const page = document.pages.find(candidate => candidate.id === pending.pageId);
      if (!page) {
        pendingRemovals.current.delete(id);
        continue;
      }
      const layer = page?.layers.find(candidate => candidate.id === id);
      if (layer) {
        // The committed revision retained the target, so this intent did not
        // remove it. Retire it now to prevent an unrelated later edit from
        // being attributed to this request.
        pendingRemovals.current.delete(id);
        continue;
      }
      pendingRemovals.current.delete(id);
      setSelectedLayerId(selected => selected === id ? null : selected);
      CreatorAnalytics.layerRemove(document.type, pending.type);
    }
  }, [document, removalAttemptRevision, setSelectedLayerId]);

  const addLayer = useCallback((layer: CreatorLayer): boolean => {
    // Secondary media on poster pages is allowed only in the photo-overlay
    // grammar: a sub-frame IMAGE layer on an image-primary page. That
    // combination is real end-to-end — the canvas and preview render it
    // like any layer, the still export (jsExportImage + backend
    // compositionRenderer) composites every visible media layer, and the
    // baked-viewer adapter drops the duplicate live copy.
    //
    // Everything else stays rejected:
    //  - a full-bleed second media would silently cover the primary;
    //  - a secondary VIDEO layer bleeds audio in preview and renders only
    //    its thumbnail in the still path;
    //  - a video-primary page refuses ANY secondary media at the backend
    //    renderer (renderComposition returns null), so publishing it would
    //    fail.
    // Reject at write time; the caller is told so the rejection is never
    // silent ("add as new frame" escape hatch).
    if (layer.type === 'media' && document.type === 'poster') {
      const pageMedia = document.pages[activePageIndex]?.layers.filter((l) => l.type === 'media') ?? [];
      if (pageMedia.length > 0) {
        const isOverlayImage = layer.payload.mediaType === 'image'
          && (layer.width < 1 || layer.height < 1);
        const pageHasVideoMedia = pageMedia.some(
          (l) => l.type === 'media' && l.payload.mediaType === 'video',
        );
        if (!isOverlayImage || pageHasVideoMedia) return false;
      }
    }
    setDocumentState((prev) => {
      const doc = addLayerToPage(prev, activePageIndex, layer);
      pushHistory(doc, namespaceT('creator')('composer.history.addLayerTyped', { type: layerTypeLabel(layer.type, document.type) }), false);
      setIsDirty(true);
      return doc;
    });
    setSelectedLayerId(layer.id);
    CreatorAnalytics.layerAdd(document.type, layer.type);
    return true;
  }, [activePageIndex, pushHistory, document.type, document.pages, setDocumentState, setIsDirty, setSelectedLayerId]);

  const updateLayer = useCallback<UseLayerOps['updateLayer']>((id, updates, label, options) => {
    setDocumentState((prev) => {
      const page = prev.pages[activePageIndex];
      if (!page?.layers.some((layer) => layer.id === id)) return prev;
      const doc = updateLayerInPage(prev, activePageIndex, id, updates);
      doc.updatedAt = new Date().toISOString();
      // A continuous control may merge its own updates, never another
      // layer's edit or a different property set with the same UI label.
      // The same key finalizes a live preview of this property set, so a
      // slider drag lands as ONE entry instead of 'Adjust' + the commit.
      const editKey = layerEditHistoryKey(page.id, id, updates);
      pushHistory(doc, label ?? namespaceT('creator')('composer.history.updateLayer'), options?.discrete ? false : editKey, { previewKey: editKey });
      setIsDirty(true);
      return doc;
    });
    CreatorAnalytics.layerTransform(document.type, updates.type ?? 'update');
  }, [activePageIndex, pushHistory, document.type, setDocumentState, setIsDirty]);

  // Live (no-history) layer update. Mutates the document state so the canvas
  // reflects the change immediately, but does NOT push to the undo/redo stack.
  // Used for transient previews (live filter preview during effect-rail
  // scroll). The caller must commit via updateLayer (with a history label) or
  // revert by writing the previous value back through this same method.
  const updateLayerLive = useCallback((id: string, updates: Partial<CreatorLayer>) => {
    setDocumentState((prev) => {
      const page = prev.pages[activePageIndex];
      if (!page?.layers.some((layer) => layer.id === id)) return prev;
      const doc = updateLayerInPage(prev, activePageIndex, id, updates);
      doc.updatedAt = new Date().toISOString();
      notePreview?.(doc, layerEditHistoryKey(page.id, id, updates));
      return doc;
    });
  }, [activePageIndex, setDocumentState, notePreview]);

  const commitLayerTransform = useCallback((id: string, updates: Partial<CreatorLayer>, label: string) => {
    const finalUpdates = { ...updates, manuallyPositioned: true };
    setDocumentState((prev) => {
      const page = prev.pages[activePageIndex];
      if (!page?.layers.some((layer) => layer.id === id)) return prev;
      const doc = updateLayerInPage(prev, activePageIndex, id, finalUpdates);
      doc.updatedAt = new Date().toISOString();
      // The gesture engine commits one completed manipulation. A second
      // gesture is a second action, even if it finishes within 600ms.
      pushHistory(doc, label, false);
      setIsDirty(true);
      return doc;
    });
    CreatorAnalytics.layerTransform(document.type, updates.type ?? 'transform');
  }, [activePageIndex, pushHistory, document.type, setDocumentState, setIsDirty]);

  const applyLayerLayout = useCallback((pageId: string, updates: Array<{ id: string; updates: LayoutTransform }>, label: string, options?: { includePositioned: boolean }) => {
    if (updates.length === 0 || updates.some(entry => Object.values(entry.updates).some(value => !Number.isFinite(value)))) return;
    const byId = new Map(updates.map(entry => [entry.id, entry.updates]));
    setDocumentState(prev => {
      const page = prev.pages[activePageIndex];
      if (!page || page.id !== pageId) return prev;
      let changed = false;
      const layers = page.layers.map(layer => {
        const transform = byId.get(layer.id);
        if (!transform || layer.type !== 'media' || layer.locked || layer.hidden || (layer.manuallyPositioned && !options?.includePositioned)) return layer;
        if ((Object.keys(transform) as Array<keyof LayoutTransform>).every(key => layer[key] === transform[key])) return layer;
        changed = true;
        return { ...layer, ...transform };
      });
      if (!changed) return prev;
      const pages = [...prev.pages];
      pages[activePageIndex] = { ...page, layers };
      const doc = { ...prev, pages, updatedAt: new Date().toISOString() };
      pushHistory(doc, label, false);
      setIsDirty(true);
      return doc;
    });
  }, [activePageIndex, pushHistory, setDocumentState, setIsDirty]);

  const removeLayer = useCallback((id: string, pageIndex?: number) => {
    // The caller may target a specific page (the timeline's clip delete
    // passes the clip's owning page); otherwise the active page is the
    // canvas context this hook was built for.
    const targetIndex = pageIndex ?? activePageIndex;
    const target = document.pages[targetIndex]?.layers.find((layer) => layer.id === id);
    // A locked layer is protected from destructive edits in every surface,
    // including swipe actions and automation callers.
    if (!target || target.locked) return;
    const layerType = target.type;
    const pageId = document.pages[targetIndex]?.id;
    if (!pageId) return;
    pendingRemovals.current.set(id, { pageId, type: layerType });
    // Force the observer to run even if the document updater returns the
    // exact same state. This retires rejected intents before later edits.
    setRemovalAttemptRevision(revision => revision + 1);
    setDocumentState((prev) => {
      const page = prev.pages[targetIndex];
      if (page?.id !== pageId || !page.layers.some((layer) => layer.id === id && !layer.locked)) return prev;
      const doc = removeLayerFromPage(prev, targetIndex, id);
      pushHistory(doc, namespaceT('creator')('composer.history.removeLayer'), false);
      setIsDirty(true);
      return doc;
    });
  }, [activePageIndex, pushHistory, document.pages, setDocumentState, setIsDirty]);

  const duplicateLayer = useCallback((id: string) => {
    const layerType = document.pages[activePageIndex]?.layers.find((l) => l.id === id)?.type ?? 'unknown';
    setDocumentState((prev) => {
      const doc = duplicateLayerInPage(prev, activePageIndex, id);
      if (doc === prev) return prev;
      pushHistory(doc, namespaceT('creator')('composer.history.duplicateLayer'), false);
      setIsDirty(true);
      return doc;
    });
    CreatorAnalytics.layerDuplicate(document.type, layerType);
  }, [activePageIndex, pushHistory, document.type, document.pages, setDocumentState, setIsDirty]);

  const reorderLayer = useCallback((id: string, direction: 'front' | 'forward' | 'backward' | 'back') => {
    setDocumentState((prev) => {
      const doc = reorderLayerZ(prev, activePageIndex, id, direction);
      if (doc === prev) return prev;
      pushHistory(doc, namespaceT('creator')('composer.history.moveLayerDir', { direction: namespaceT('creator')(`composer.history.zOrder.${direction}`) }), false);
      setIsDirty(true);
      return doc;
    });
    CreatorAnalytics.layerReorder(document.type, direction);
  }, [activePageIndex, pushHistory, document.type, setDocumentState, setIsDirty]);

  const toggleLayerLock = useCallback((id: string) => {
    setDocumentState((prev) => {
      const layer = prev.pages[activePageIndex]?.layers.find((l) => l.id === id);
      if (!layer) return prev;
      const doc = updateLayerInPage(prev, activePageIndex, id, { locked: !layer.locked });
      pushHistory(doc, namespaceT('creator')(layer.locked ? 'composer.history.unlockLayer' : 'composer.history.lockLayer'), false);
      setIsDirty(true);
      return doc;
    });
  }, [activePageIndex, pushHistory, setDocumentState, setIsDirty]);

  const moveLayerInStack = useCallback<UseLayerOps['moveLayerInStack']>((pageId, id, anchorId, side) => {
    setDocumentState(prev => {
      const page = prev.pages[activePageIndex];
      if (!page || page.id !== pageId) return prev;
      // The drag preview uses a snapshot. Resolve its destination in the
      // current draw order so intervening edits cannot retarget the drop.
      const remaining = getAllLayersSorted(page).filter(layer => layer.id !== id);
      const anchorIndex = remaining.findIndex(layer => layer.id === anchorId);
      if (anchorIndex < 0) return prev;
      const doc = moveLayerToIndex(prev, activePageIndex, id, anchorIndex + (side === 'front' ? 1 : 0));
      if (doc === prev) return prev;
      pushHistory(doc, namespaceT('creator')('composer.history.reorderLayer'), false);
      setIsDirty(true);
      return doc;
    });
  }, [activePageIndex, pushHistory, setDocumentState, setIsDirty]);

  const toggleLayerVisibility = useCallback((id: string) => {
    setDocumentState((prev) => {
      const layer = prev.pages[activePageIndex]?.layers.find((l) => l.id === id);
      if (!layer) return prev;
      const doc = updateLayerInPage(prev, activePageIndex, id, { hidden: !layer.hidden });
      pushHistory(doc, namespaceT('creator')(layer.hidden ? 'composer.history.showLayer' : 'composer.history.hideLayer'), false);
      setIsDirty(true);
      return doc;
    });
  }, [activePageIndex, pushHistory, setDocumentState, setIsDirty]);

  // ─── Alignment Tools ─────────────────────────────────────────────────────
  const alignLayerToCenter = useCallback((layerId: string) => {
    updateLayer(layerId, { x: 0.5, y: 0.5 });
  }, [updateLayer]);

  const alignLayerToHorizontalCenter = useCallback((layerId: string) => {
    updateLayer(layerId, { x: 0.5 });
  }, [updateLayer]);

  const alignLayerToVerticalCenter = useCallback((layerId: string) => {
    updateLayer(layerId, { y: 0.5 });
  }, [updateLayer]);

  return {
    addLayer,
    updateLayer,
    updateLayerLive,
    commitLayerTransform,
    applyLayerLayout,
    removeLayer,
    duplicateLayer,
    reorderLayer,
    moveLayerInStack,
    toggleLayerLock,
    toggleLayerVisibility,
    alignLayerToCenter,
    alignLayerToHorizontalCenter,
    alignLayerToVerticalCenter,
  };
}
