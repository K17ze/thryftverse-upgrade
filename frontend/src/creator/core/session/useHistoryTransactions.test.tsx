import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, validateDocument, type CreatorDocument, type CreatorLayer } from '../projectStore/composition';
import { baseLayer } from '../projectStore/composition/baseLayer';
import { HistoryStack, type HistoryContext, type HistoryRestore } from '../projectStore/history';
import { useHistoryStack } from '../projectStore/useHistoryStack';
import { useLayerOps } from './useLayerOps';
import { useMultiSelectOps } from './useMultiSelectOps';
import { useDocumentOps } from './useDocumentOps';

vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: {
  layerAdd: vi.fn(), layerTransform: vi.fn(), layerRemove: vi.fn(), layerDuplicate: vi.fn(), layerReorder: vi.fn(),
} }));

function fixture() {
  const document = createEmptyDocument('look');
  document.pages[0].layers = ['a', 'b', 'c'].map((id, index): CreatorLayer => ({
    ...baseLayer(id, index), type: 'text',
    payload: { text: id, textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 },
  }));
  return document;
}

function mount(getContext?: () => HistoryContext) {
  const initial = fixture();
  let current!: {
    document: CreatorDocument; layers: ReturnType<typeof useLayerOps>;
    multi: ReturnType<typeof useMultiSelectOps>; settings: ReturnType<typeof useDocumentOps>;
    history: ReturnType<typeof useHistoryStack>; undo: () => void; redo: () => void;
    select: React.Dispatch<React.SetStateAction<string[]>>;
  };
  function Harness() {
    const [document, setDocumentState] = React.useState(initial);
    const [, setDirty] = React.useState(false);
    const [, setSelectedLayerId] = React.useState<string | null>(null);
    const [selectedLayerIds, select] = React.useState<string[]>([]);
    const history = useHistoryStack(initial, getContext);
    const owner = { document, activePageIndex: 0, setDocumentState, pushHistory: history.push,
      notePreview: history.notePreview, setIsDirty: setDirty, setSelectedLayerId };
    const layers = useLayerOps(owner);
    const multi = useMultiSelectOps({ ...owner, selectedLayerIds, setSelectedLayerIds: select });
    const settings = useDocumentOps(owner);
    current = { document, layers, multi, settings, history, select,
      undo: () => { const restored = history.undo(); if (restored) setDocumentState(restored.document); },
      redo: () => { const restored = history.redo(); if (restored) setDocumentState(restored.document); } };
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Harness />); });
  return { read: () => current, initial, unmount: () => act(() => tree.unmount()) };
}

describe('creator document edit transactions', () => {
  it('coalesces one control but isolates another layer and another property with the same label', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.8 }));
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.6 }));
    act(() => editor.read().layers.updateLayer('b', { opacity: 0.4 }));
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers.map(layer => layer.opacity)).toEqual([0.6, 1, 1]);
    act(() => editor.read().layers.updateLayer('a', { x: 0.7 }));
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0]).toMatchObject({ x: 0.5, opacity: 0.6 });
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(1);
    editor.unmount();
  });

  it('keeps a multi-delete atomic and distinct from an immediately preceding single delete', () => {
    const editor = mount();
    act(() => editor.read().layers.removeLayer('c'));
    act(() => editor.read().select(['a', 'b']));
    act(() => editor.read().multi.deleteMultiSelected());
    expect(editor.read().document.pages[0].layers).toHaveLength(0);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers.map(layer => layer.id)).toEqual(['a', 'b']);
    const restored = validateDocument(JSON.parse(JSON.stringify(editor.read().document)));
    expect(restored.pages[0].layers.map(layer => layer.id)).toEqual(['a', 'b']);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers.map(layer => layer.id)).toEqual(['a', 'b', 'c']);
    act(() => editor.read().redo());
    act(() => editor.read().redo());
    expect(editor.read().document.pages[0].layers).toHaveLength(0);
    editor.unmount();
  });

  it('keeps consecutive group transforms reversible and serializes the restored transforms', () => {
    const editor = mount();
    act(() => editor.read().multi.commitMultiLayerTransform([{ id: 'a', updates: { x: 0.7 } }, { id: 'b', updates: { x: 0.8 } }], 'Move objects'));
    act(() => editor.read().multi.commitMultiLayerTransform([{ id: 'a', updates: { y: 0.7 } }, { id: 'b', updates: { y: 0.8 } }], 'Move objects'));
    act(() => editor.read().undo());
    const saved = validateDocument(JSON.parse(JSON.stringify(editor.read().document)));
    expect(saved.pages[0].layers.slice(0, 2).map(layer => [layer.x, layer.y])).toEqual([[0.7, 0.5], [0.8, 0.5]]);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].x).toBe(0.5);
    editor.unmount();
  });

  it('keeps completed same-object manipulations separate without relying on elapsed time', () => {
    const editor = mount();
    act(() => editor.read().layers.commitLayerTransform('a', { x: 0.6 }, 'Transform object'));
    act(() => editor.read().layers.commitLayerTransform('a', { scale: 1.5, rotation: 30 }, 'Transform object'));
    act(() => editor.read().layers.commitLayerTransform('b', { x: 0.7 }, 'Transform object'));
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[1].x).toBe(0.5);
    expect(editor.read().document.pages[0].layers[0]).toMatchObject({ x: 0.6, scale: 1.5, rotation: 30 });
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0]).toMatchObject({ x: 0.6, scale: 1, rotation: 0 });
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0]).toMatchObject({ x: 0.5, scale: 1, rotation: 0 });
    editor.unmount();
  });

  it('does not merge independent settings fields or add history for a missing layer', () => {
    const editor = mount();
    act(() => editor.read().settings.updateMetadata({ caption: 'A' }));
    act(() => editor.read().settings.updateMetadata({ title: 'Style' }));
    act(() => editor.read().undo());
    expect(editor.read().document.metadata.caption).toBe('A');
    const before = editor.read().document;
    act(() => editor.read().layers.updateLayer('missing', { opacity: 0.5 }));
    act(() => editor.read().layers.removeLayer('missing'));
    act(() => editor.read().multi.commitMultiLayerTransform([{ id: 'missing', updates: { x: 0.8 } }], 'Move objects'));
    expect(editor.read().document).toBe(before);
    expect(editor.read().history.canRedo).toBe(true);
    editor.unmount();
  });
});

describe('history branching boundaries', () => {
  it.each(['undo', 'redo'] as const)('starts a new continuous edit after %s instead of rewriting its predecessor', action => {
    const initial = fixture();
    const stack = new HistoryStack(initial);
    const first = { ...initial, metadata: { ...initial.metadata, caption: 'first' } };
    const second = { ...initial, metadata: { ...initial.metadata, caption: 'second' } };
    stack.push(first, 'Edit caption');
    stack.push(second, 'Other action', false);
    stack.undo();
    if (action === 'redo') stack.redo();
    const before = stack.current();
    const label = action === 'undo' ? 'Edit caption' : 'Other action';
    stack.push({ ...before, metadata: { ...before.metadata, caption: 'new branch' } }, label);
    expect(stack.undo()?.document).toBe(before);
    expect(stack.current()).not.toBe(initial);
  });
});

describe('live preview undo integrity', () => {
  it('discards an updateLayerLive preview on undo without losing the last commit', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.8 }));
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.2 }));
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(0.2);
    expect(editor.read().history.canUndo).toBe(true);
    expect(editor.read().history.undoLabel).toBe('Adjust');
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(0.8);
    expect(editor.read().history.canUndo).toBe(true);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(1);
    editor.unmount();
  });

  it('merges a slider live preview into its own commit as one undo step', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.8 }));
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.5 }));
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.2 }));
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.2 }, 'Adjust opacity'));
    expect(editor.read().history.undoLabel).toBe('Adjust opacity');
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(1);
    expect(editor.read().history.canUndo).toBe(false);
    editor.unmount();
  });

  it('keeps a live preview as its own step when the commit touches a different property', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.2 }));
    act(() => editor.read().layers.updateLayer('a', { x: 0.9 }, 'Move object'));
    act(() => editor.read().undo());
    expect([editor.read().document.pages[0].layers[0].opacity,
      editor.read().document.pages[0].layers[0].x]).toEqual([0.2, 0.5]);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(1);
    editor.unmount();
  });

  it('keeps an unrelated live preview as its own step before a different commit', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.2 }));
    act(() => editor.read().layers.commitLayerTransform('b', { x: 0.7 }, 'Move object'));
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(0.2);
    expect(editor.read().document.pages[0].layers[1].x).toBe(0.5);
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(1);
    editor.unmount();
  });

  it('restores redo after discarding a live preview', () => {
    const editor = mount();
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.8 }));
    act(() => editor.read().undo());
    expect(editor.read().history.canRedo).toBe(true);
    act(() => editor.read().layers.updateLayerLive('a', { opacity: 0.2 }));
    expect(editor.read().history.canRedo).toBe(false);
    act(() => editor.read().undo());
    expect(editor.read().history.canRedo).toBe(true);
    act(() => editor.read().redo());
    expect(editor.read().document.pages[0].layers[0].opacity).toBe(0.8);
    editor.unmount();
  });

  it('records multi-layer drag previews as a discardable pending preview', () => {
    const editor = mount();
    act(() => editor.read().multi.updateLayersLive([{ id: 'a', x: 0.9 }]));
    expect(editor.read().document.pages[0].layers[0].x).toBe(0.9);
    expect(editor.read().history.undoLabel).toBe('Adjust');
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers[0].x).toBe(0.5);
    editor.unmount();
  });

  it('merges a multi-drag live preview into its commit as one undo step', () => {
    const editor = mount();
    act(() => editor.read().multi.updateLayersLive([{ id: 'a', x: 0.8 }, { id: 'b', x: 0.9 }]));
    act(() => editor.read().multi.commitMultiLayerTransform(
      [{ id: 'a', updates: { x: 0.8 } }, { id: 'b', updates: { x: 0.9 } }], 'Move objects'));
    expect(editor.read().history.undoLabel).toBe('Move objects');
    act(() => editor.read().undo());
    expect(editor.read().document.pages[0].layers.slice(0, 2).map((layer) => layer.x)).toEqual([0.5, 0.5]);
    expect(editor.read().history.canUndo).toBe(false);
    editor.unmount();
  });
});

describe('history context capture', () => {
  it('hands back the page and selection context captured at push time', () => {
    const context: HistoryContext = { pageId: 'page-2', selectedLayerIds: ['b'] };
    const editor = mount(() => context);
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.5 }));
    let restore!: HistoryRestore | null;
    act(() => { restore = editor.read().history.undo(); });
    expect(restore?.document.pages[0].layers[0].opacity).toBe(1);
    expect(restore?.context).toEqual(context);
    editor.unmount();
  });

  it('reads getContext at push time, not at mount time', () => {
    let context: HistoryContext = { pageId: 'page-1', selectedLayerIds: ['a'] };
    const editor = mount(() => context);
    act(() => editor.read().layers.updateLayer('a', { opacity: 0.5 }));
    context = { pageId: 'page-2', selectedLayerIds: ['b'] };
    act(() => editor.read().layers.updateLayer('b', { opacity: 0.5 }));
    let second!: HistoryRestore | null;
    act(() => { second = editor.read().history.undo(); });
    expect(second?.context).toEqual({ pageId: 'page-2', selectedLayerIds: ['b'] });
    let first!: HistoryRestore | null;
    act(() => { first = editor.read().history.undo(); });
    expect(first?.context).toEqual({ pageId: 'page-1', selectedLayerIds: ['a'] });
    editor.unmount();
  });
});
