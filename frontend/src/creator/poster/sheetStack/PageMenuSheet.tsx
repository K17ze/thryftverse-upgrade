/**
 * PageMenuSheet — the frame-options sheet branch of PosterSheetStack
 * (cover + duration + duplicate + reorder + delete). Extracted verbatim from
 * PosterSheetStack.tsx.
 */
import React from 'react';
import { PageMenu } from '../PageMenu';
import type { CreatorDocument } from '../../core/projectStore/composition';

interface PageMenuSheetProps {
  pageMenuIndex: number | null;
  pageCount: number;
  document: CreatorDocument;
  setPageMenuIndex: (v: number | null) => void;
  updatePageDuration: (pageIndex: number, ms: number) => void;
  duplicatePage: (pageIndex: number) => void;
  removePage: (pageIndex: number) => void;
  reorderPages: (from: number, to: number) => void;
  setActivePageIndex: (index: number) => void;
  /** History-backed metadata write — "Set as cover" records the choice
   *  through the same undo stack as every other document edit. */
  updateMetadata: (updates: Partial<CreatorDocument['metadata']>) => void;
}

export function PageMenuSheet({
  pageMenuIndex,
  pageCount,
  document,
  setPageMenuIndex,
  updatePageDuration,
  duplicatePage,
  removePage,
  reorderPages,
  setActivePageIndex,
  updateMetadata }: PageMenuSheetProps) {
  return (
    <>
      {/* Frame options sheet (cover + duration + duplicate + reorder + delete) */}
      {pageMenuIndex !== null && (
        <PageMenu
          pageIndex={pageMenuIndex}
          pageCount={pageCount}
          currentDuration={document.pages[pageMenuIndex]?.durationMs ?? 5000}
          isCover={document.metadata.coverPageIndex === pageMenuIndex}
          onClose={() => setPageMenuIndex(null)}
          onSetDuration={(ms) => { updatePageDuration(pageMenuIndex, ms); }}
          onDuplicate={() => { duplicatePage(pageMenuIndex); setPageMenuIndex(null); }}
          onDelete={() => { removePage(pageMenuIndex); setPageMenuIndex(null); }}
          onMoveLeft={() => { if (pageMenuIndex > 0) { reorderPages(pageMenuIndex, pageMenuIndex - 1); setActivePageIndex(pageMenuIndex - 1); } setPageMenuIndex(null); }}
          onMoveRight={() => { if (pageMenuIndex < pageCount - 1) { reorderPages(pageMenuIndex, pageMenuIndex + 1); setActivePageIndex(pageMenuIndex + 1); } setPageMenuIndex(null); }}
          onSetCover={() => {
            // The cover is a document fact, not sheet-local state: one
            // history-backed metadata write, and the menu closes onto the
            // same cover the draft tile, the publish review and the
            // published story will all render.
            updateMetadata({ coverPageIndex: pageMenuIndex });
            setPageMenuIndex(null);
          }}
        />
      )}
    </>
  );
}