import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, type CreatorDocument } from '../../core/projectStore/composition';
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
