import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  baseLayer,
  createEmptyDocument,
  type CreatorDocument,
  type CreatorLayer,
  type CreatorPage,
} from '../projectStore/composition';
import { usePageOps } from './usePageOps';
import { MAX_PAGES } from './constants';

function mount(initial: CreatorDocument) {
  const pushHistory = vi.fn();
  const setIsDirty = vi.fn();
  const setSelectedLayerId = vi.fn();
  let current!: { document: CreatorDocument; activePageIndex: number; ops: ReturnType<typeof usePageOps> };
  function Harness() {
    const [document, setDocumentState] = React.useState(initial);
    const [activePageIndex, setActivePageIndex] = React.useState(0);
    const ops = usePageOps({ document, setDocumentState, pushHistory,
      setIsDirty, setActivePageIndex, setSelectedLayerId });
    current = { document, activePageIndex, ops };
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return { read: () => current, pushHistory, unmount: () => act(() => renderer.unmount()) };
}

describe('usePageOps duplicate selection', () => {
  it('does not move selection when duplication is rejected at the page cap', () => {
    const doc = createEmptyDocument('poster');
    doc.pages = Array.from({ length: MAX_PAGES }, (_, index) => ({
      ...doc.pages[0], id: `page_${index + 1}`, layers: [],
    }));
    const editor = mount(doc);
    act(() => editor.read().ops.duplicatePage(MAX_PAGES - 1));
    expect(editor.read().document.pages).toHaveLength(MAX_PAGES);
    expect(editor.read().activePageIndex).toBe(0);
    expect(editor.pushHistory).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('does not move selection for a stale page index', () => {
    const editor = mount(createEmptyDocument('poster'));
    act(() => editor.read().ops.duplicatePage(5));
    expect(editor.read().document.pages).toHaveLength(1);
    expect(editor.read().activePageIndex).toBe(0);
    expect(editor.pushHistory).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('selects the newly duplicated page after a valid operation', () => {
    const editor = mount(createEmptyDocument('poster'));
    act(() => editor.read().ops.duplicatePage(0));
    expect(editor.read().document.pages).toHaveLength(2);
    expect(editor.read().activePageIndex).toBe(1);
    expect(editor.pushHistory).toHaveBeenCalledOnce();
    editor.unmount();
  });
});

describe('usePageOps duplicatePage timeline placement', () => {
  // Overlay timeRange is stored in ABSOLUTE timeline ms. Duplicating a
  // page inserts the clone at index + 1, so (a) the clone's overlays must
  // shift by the source page's projected span and (b) every later page's
  // stored ranges must reflow by the insertion delta — the same contract
  // duplicateClipPage + reflowOverlayTimeRanges uphold for clip
  // duplication. Without both, cloned overlays render inside the source
  // page's window and later pages' overlays float at stale positions.
  it('shifts the clone\'s overlays by the source span and reflows later pages', () => {
    const doc = createEmptyDocument('poster');
    const imageMedia = (id: string, zIndex: number): CreatorLayer => ({
      ...baseLayer(id, zIndex),
      type: 'media',
      payload: { mediaUri: `file:///${id}.jpg`, mediaType: 'image', contentFit: 'cover', opacity: 1 },
    });
    const timedText = (id: string, zIndex: number, startMs: number, endMs: number): CreatorLayer => ({
      ...baseLayer(id, zIndex),
      type: 'text',
      timeRange: { startMs, endMs },
      payload: { text: id, textStyle: 'clean', textColor: '#fff', alignment: 'center', opacity: 1 },
    });
    doc.pages = [
      // Image pages hold for their authored durationMs — the projected
      // span duplicatePage must shift by (4000ms / 2000ms).
      { id: 'page_a', durationMs: 4000, layers: [imageMedia('media_a', 0), timedText('text_a', 1, 1000, 3000)] },
      { id: 'page_b', durationMs: 2000, layers: [imageMedia('media_b', 0), timedText('text_b', 1, 5000, 6000)] },
    ];
    const editor = mount(doc);
    act(() => editor.read().ops.duplicatePage(0));

    const pages = editor.read().document.pages;
    expect(pages).toHaveLength(3);
    const textRange = (page: CreatorPage | undefined) =>
      page?.layers.find((l) => l.type === 'text')?.timeRange;

    // The source page keeps its window and its stored ranges verbatim.
    expect(pages[0].id).toBe('page_a');
    expect(textRange(pages[0])).toEqual({ startMs: 1000, endMs: 3000 });

    // The clone sits at index + 1 with fresh layer ids and its overlays
    // shifted by the source page's projected span (4000ms).
    expect(pages[1].id).not.toBe('page_a');
    expect(pages[1].layers.some((l) => l.id === 'media_a' || l.id === 'text_a')).toBe(false);
    expect(textRange(pages[1])).toEqual({ startMs: 5000, endMs: 7000 });

    // The page after the insertion moved 4000ms later on the absolute
    // timeline — its stored overlay range reflowed with it.
    expect(pages[2].id).toBe('page_b');
    expect(textRange(pages[2])).toEqual({ startMs: 9000, endMs: 10000 });
    expect(editor.pushHistory).toHaveBeenCalledOnce();
    editor.unmount();
  });
});

describe('usePageOps cover maintenance', () => {
  // The cover is an index into `pages` — every page mutation must keep it
  // naming the page the user chose. A cover that silently points at a
  // different page after a delete/reorder/split is the draft tile, the
  // publish review and the published story all rendering the wrong frame.
  function docWithCover(coverPageIndex: number | undefined): CreatorDocument {
    const doc = createEmptyDocument('poster');
    doc.pages = [
      { id: 'page_a', layers: [] },
      { id: 'page_b', layers: [] },
      { id: 'page_c', layers: [] },
    ];
    if (coverPageIndex !== undefined) doc.metadata.coverPageIndex = coverPageIndex;
    return doc;
  }

  it('clears the cover when the cover page is deleted', () => {
    const editor = mount(docWithCover(1));
    act(() => editor.read().ops.removePage(1));
    expect(editor.read().document.metadata.coverPageIndex).toBeUndefined();
    expect(editor.read().document.pages).toHaveLength(2);
    editor.unmount();
  });

  it('shifts a later cover left when an earlier page is deleted', () => {
    const editor = mount(docWithCover(2));
    act(() => editor.read().ops.removePage(0));
    expect(editor.read().document.metadata.coverPageIndex).toBe(1);
    editor.unmount();
  });

  it('keeps an earlier cover unchanged when a later page is deleted', () => {
    const editor = mount(docWithCover(0));
    act(() => editor.read().ops.removePage(2));
    expect(editor.read().document.metadata.coverPageIndex).toBe(0);
    editor.unmount();
  });

  it('shifts the cover right when a page is duplicated before it', () => {
    const editor = mount(docWithCover(1));
    act(() => editor.read().ops.duplicatePage(0));
    // Clone lands at index 1; the cover page moved from 1 to 2.
    expect(editor.read().document.metadata.coverPageIndex).toBe(2);
    editor.unmount();
  });

  it('shifts the cover right when a page is inserted before it', () => {
    const editor = mount(docWithCover(2));
    act(() => editor.read().ops.insertPage({ id: 'page_new', layers: [] }, 0));
    expect(editor.read().document.metadata.coverPageIndex).toBe(3);
    editor.unmount();
  });

  it('follows the cover page through a reorder', () => {
    // [a,b,c] cover=c(2); move a(0)→2 → [b,c,a]; c is now at index 1.
    const editor = mount(docWithCover(2));
    act(() => editor.read().ops.reorderPages(0, 2));
    expect(editor.read().document.metadata.coverPageIndex).toBe(1);
    editor.unmount();
  });

  it('maps the cover to its destination when the cover page is moved', () => {
    // [a,b,c] cover=b(1); move b(1)→0 → [b,a,c]; b is now at index 0.
    const editor = mount(docWithCover(1));
    act(() => editor.read().ops.reorderPages(1, 0));
    expect(editor.read().document.metadata.coverPageIndex).toBe(0);
    editor.unmount();
  });

  it('leaves an unset cover unset through every mutation', () => {
    const editor = mount(docWithCover(undefined));
    act(() => editor.read().ops.duplicatePage(0));
    act(() => editor.read().ops.removePage(0));
    act(() => editor.read().ops.reorderPages(0, 1));
    expect(editor.read().document.metadata.coverPageIndex).toBeUndefined();
    editor.unmount();
  });
});
