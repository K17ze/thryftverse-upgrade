import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../projectStore/composition';
import { updateLayerInPage } from '../projectStore/composition';
import {
  remapCoverForInsertion,
  remapCoverForRemoval,
  remapCoverForReorder,
} from '../projectStore/composition/coverSelection';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { reflowOverlayTimeRanges } from '../projectStore/composition/timelineDocOps';
import { projectedPageSpanMs } from '../playback/TimelineProjector';
import { makeStableId } from '../../../utils/createStableId';
import { duplicatePageGraph } from '../projectStore/composition/duplicatePage';
import { MAX_PAGES } from './constants';
import { layerEditHistoryKey, type HistoryCoalescing } from '../projectStore/history';
import { namespaceT } from '../../../i18n/i18n';

export interface UsePageOpsOptions {
  document: CreatorDocument;
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  pushHistory: (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  setActivePageIndex: Dispatch<SetStateAction<number>>;
  setSelectedLayerId: Dispatch<SetStateAction<string | null>>;
}

export interface UsePageOps {
  addPage: () => void;
  duplicatePage: (index: number) => void;
  removePage: (index: number) => void;
  reorderPages: (fromIndex: number, toIndex: number) => void;
  updatePageDuration: (index: number, durationMs: number) => void;
  /** Insert a pre-built page at a specific index. */
  insertPage: (page: CreatorPage, index: number) => void;
  /** Update a layer on a specific page, bypassing activePageIndex. */
  updateLayerOnPage: (pageIndex: number, layerId: string, updates: Partial<CreatorLayer>, label?: string) => void;
}

/** Page-level mutations: add/duplicate/remove/reorder plus per-page writes. */
export function usePageOps({
  document,
  setDocumentState,
  pushHistory,
  setIsDirty,
  setActivePageIndex,
  setSelectedLayerId,
}: UsePageOpsOptions): UsePageOps {
  const addPage = useCallback(() => {
    // Guard the follow-up writes, not just the updater: when the add is
    // rejected at MAX_PAGES, the index bump must not run — an out-of-range
    // activePageIndex crashes page-indexed readers (copyLayer's
    // `pages[i].layers`, the composer's `document.pages[activePageIndex]`).
    if (document.pages.length >= MAX_PAGES) return;
    setDocumentState((prev) => {
      if (prev.pages.length >= MAX_PAGES) return prev;
      const doc = {
        ...prev,
        pages: [...prev.pages, { id: makeStableId('page'), layers: [] }],
        updatedAt: new Date().toISOString(),
      };
      pushHistory(doc, namespaceT('creator')('composer.history.addPage'), false);
      setIsDirty(true);
      return doc;
    });
    // The new page is appended at the end — land on it. `prev + 1` pointed
    // at the wrong page whenever the active page wasn't the last one.
    setActivePageIndex(document.pages.length);
    setSelectedLayerId(null);
    CreatorAnalytics.pageAdd(document.type, document.pages.length + 1);
  }, [pushHistory, document.type, document.pages.length, setDocumentState, setIsDirty, setActivePageIndex, setSelectedLayerId]);

  const duplicatePage = useCallback((index: number) => {
    // Keep the follow-up selection in lockstep with the guarded document
    // mutation. At the page cap (or for a stale index) there is no inserted
    // page to select, and index + 1 could point past the document's end.
    if (document.pages.length >= MAX_PAGES || !document.pages[index]) return;
    setDocumentState((prev) => {
      if (prev.pages.length >= MAX_PAGES) return prev;
      const sourcePage = prev.pages[index];
      if (!sourcePage) return prev;
      // The clone lands immediately after the source page, so its
      // absolute overlay timeRanges shift by the source page's
      // projected wall-clock span — the same rule duplicateClipPage
      // applies for clip duplication. The span MUST be the projected
      // one: page.durationMs is denormalized and trim/speed ops leave
      // it stale.
      const newPage: CreatorPage = duplicatePageGraph(sourcePage, {
        timeShiftMs: projectedPageSpanMs(sourcePage),
      });
      const newPages = [...prev.pages];
      newPages.splice(index + 1, 0, newPage);
      // Every page after the insertion point moves later on the absolute
      // timeline — reflow their stored overlay timeRanges so they track
      // the new position (same as reorderPages). The clone is skipped by
      // the reflow: its layers were already placed by timeShiftMs above.
      // The cover index shifts with its page (insertion at index + 1).
      const doc = {
        ...reflowOverlayTimeRanges(prev, { ...prev, pages: newPages }),
        metadata: {
          ...prev.metadata,
          coverPageIndex: remapCoverForInsertion(prev.metadata.coverPageIndex, index + 1),
        },
        updatedAt: new Date().toISOString(),
      };
      pushHistory(doc, namespaceT('creator')('composer.history.duplicatePage'), false);
      setIsDirty(true);
      return doc;
    });
    setActivePageIndex(index + 1);
    setSelectedLayerId(null);
  }, [document.pages, pushHistory, setDocumentState, setIsDirty, setActivePageIndex, setSelectedLayerId]);

  const reorderPages = useCallback((fromIndex: number, toIndex: number) => {
    setDocumentState((prev) => {
      if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= prev.pages.length || toIndex < 0 || toIndex >= prev.pages.length) return prev;
      const newPages = [...prev.pages];
      const [moved] = newPages.splice(fromIndex, 1);
      newPages.splice(toIndex, 0, moved);
      // Reorder shifts every moved page's absolute timeline window — reflow
      // stored overlay timeRanges so they track their page's new position.
      // The cover index follows its page through the move.
      const doc = {
        ...reflowOverlayTimeRanges(prev, { ...prev, pages: newPages }),
        metadata: {
          ...prev.metadata,
          coverPageIndex: remapCoverForReorder(prev.metadata.coverPageIndex, fromIndex, toIndex),
        },
        updatedAt: new Date().toISOString(),
      };
      pushHistory(doc, namespaceT('creator')('composer.history.reorderPages'), false);
      setIsDirty(true);
      return doc;
    });
    setActivePageIndex(toIndex);
    setSelectedLayerId(null);
  }, [pushHistory, setDocumentState, setIsDirty, setActivePageIndex, setSelectedLayerId]);

  const updatePageDuration = useCallback((index: number, durationMs: number) => {
    setDocumentState((prev) => {
      const newPages = [...prev.pages];
      if (!newPages[index]) return prev;
      newPages[index] = { ...newPages[index], durationMs };
      const doc = { ...prev, pages: newPages, updatedAt: new Date().toISOString() };
      pushHistory(doc, namespaceT('creator')('composer.history.updateDuration'), JSON.stringify(['duration', prev.pages[index]?.id]));
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  // Insert a pre-built page at a specific index. Used by split to create
  // a new page for the second half of a split clip, so the projector
  // (which renders one media layer per page) can render both halves.
  const insertPage = useCallback((page: CreatorPage, index: number) => {
    setDocumentState((prev) => {
      if (prev.pages.length >= MAX_PAGES) return prev;
      const clampedIndex = Math.max(0, Math.min(index, prev.pages.length));
      const newPages = [...prev.pages];
      newPages.splice(clampedIndex, 0, page);
      // The cover index shifts with its page past the insertion point.
      const doc = {
        ...prev,
        pages: newPages,
        metadata: {
          ...prev.metadata,
          coverPageIndex: remapCoverForInsertion(prev.metadata.coverPageIndex, clampedIndex),
        },
        updatedAt: new Date().toISOString(),
      };
      pushHistory(doc, namespaceT('creator')('composer.history.insertPage'), false);
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  // Update a layer on a specific page, bypassing activePageIndex. Used by
  // timeline operations (split, trim, speed, volume) that target clips on
  // non-active pages. Without this, edits silently target the wrong page.
  const updateLayerOnPage = useCallback((
    pageIndex: number,
    layerId: string,
    updates: Partial<CreatorLayer>,
    label?: string,
  ) => {
    setDocumentState((prev) => {
      const page = prev.pages[pageIndex];
      if (!page?.layers.some((layer) => layer.id === layerId)) return prev;
      const doc = updateLayerInPage(prev, pageIndex, layerId, updates);
      pushHistory(doc, label ?? namespaceT('creator')('composer.history.updateLayerOnPage'), layerEditHistoryKey(page.id, layerId, updates));
      setIsDirty(true);
      return doc;
    });
  }, [pushHistory, setDocumentState, setIsDirty]);

  const removePage = useCallback((index: number) => {
    setDocumentState((prev) => {
      if (prev.pages.length <= 1) return prev;
      // Deleting the cover page clears the choice — the read-side resolver
      // then falls back to the first page instead of rendering whatever
      // page the stale index happens to land on.
      const doc = {
        ...prev,
        pages: prev.pages.filter((_, i) => i !== index),
        metadata: {
          ...prev.metadata,
          coverPageIndex: remapCoverForRemoval(prev.metadata.coverPageIndex, index),
        },
        updatedAt: new Date().toISOString(),
      };
      pushHistory(doc, namespaceT('creator')('composer.history.removePage'), false);
      setIsDirty(true);
      return doc;
    });
    setActivePageIndex((prev) => Math.max(0, prev > index ? prev - 1 : prev === index ? Math.max(0, index - 1) : prev));
    setSelectedLayerId(null);
  }, [pushHistory, setDocumentState, setIsDirty, setActivePageIndex, setSelectedLayerId]);

  return {
    addPage,
    duplicatePage,
    removePage,
    reorderPages,
    updatePageDuration,
    insertPage,
    updateLayerOnPage,
  };
}
