import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, validateDocument, type CreatorLayer } from '../../core/projectStore/composition';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import { useHistoryStack } from '../../core/projectStore/useHistoryStack';
import { useLayerOps } from '../../studio/context/useLayerOps';
import { useLookLayoutState } from './useLookLayoutState';

vi.mock('../../../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: [] }) }));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { layerTransform: vi.fn() } }));

function mount() {
  const initial = createEmptyDocument('look');
  initial.pages[0].layers = ['a', 'b', 'locked', 'placed'].map((id, index): CreatorLayer => ({
    ...baseLayer(id, index), type: 'media', locked: id === 'locked', manuallyPositioned: id === 'placed',
    payload: { mediaUri: `file:///${id}.jpg`, mediaType: 'image', contentFit: 'cover', opacity: 1 },
  }));
  let current!: {
    document: typeof initial; layout: ReturnType<typeof useLookLayoutState>; ops: ReturnType<typeof useLayerOps>;
    undo: () => void; redo: () => void; replacePage: () => void; closePanel: () => void; canRedo: boolean;
  };
  function Harness() {
    const [document, setDocumentState] = React.useState(initial);
    const [isLayoutPanelOpen, setLayoutPanelOpen] = React.useState(true);
    const [, setIsDirty] = React.useState(false);
    const [, setSelectedLayerId] = React.useState<string | null>(null);
    const history = useHistoryStack(initial);
    const ops = useLayerOps({ document, activePageIndex: 0, setDocumentState, pushHistory: history.push, setIsDirty, setSelectedLayerId });
    const layout = useLookLayoutState({ page: document.pages[0], canvasWidth: 320, canvasHeight: 400, isLayoutPanelOpen,
      applyLayerLayout: ops.applyLayerLayout, haptic: { selection: vi.fn() } });
    current = { document, layout, ops, canRedo: history.canRedo,
      undo: () => { const restored = history.undo(); if (restored) setDocumentState(restored.document); },
      redo: () => { const restored = history.redo(); if (restored) setDocumentState(restored.document); },
      replacePage: () => setDocumentState(prev => ({ ...prev, pages: [{ ...prev.pages[0], id: 'replacement' }] })),
      closePanel: () => setLayoutPanelOpen(false),
    };
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Harness />); });
  return { initial, read: () => current, unmount: () => act(() => tree.unmount()) };
}

describe('Look layout proposal and document transactions', () => {
  it('rearranges placed photos only after explicit opt-in while preserving locks and authored flags', () => {
    const editor = mount();
    expect(editor.read().layout.mediaAssetUris).toHaveLength(2);
    act(() => editor.read().layout.setIncludePositionedPhotos(true));
    expect(editor.read().layout.mediaAssetUris).toHaveLength(3);
    act(() => editor.read().layout.handleLayoutSelect(editor.read().layout.allLayouts[0].id));
    const layers = editor.read().document.pages[0].layers;
    expect(layers[3]).not.toBe(editor.initial.pages[0].layers[3]);
    expect(layers[3].manuallyPositioned).toBe(true);
    expect(layers[2]).toBe(editor.initial.pages[0].layers[2]);
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(editor.initial);
    editor.unmount();
  });

  it('enforces protected photos at the mutation owner and rejects a non-finite batch without a partial write', () => {
    const editor = mount(); const page = editor.initial.pages[0];
    const transform = { x: 0.2, y: 0.2, width: 0.3, height: 0.3, scale: 1, rotation: 0, zIndex: 0 };
    act(() => editor.read().ops.applyLayerLayout(page.id, [
      { id: 'a', updates: transform }, { id: 'b', updates: { ...transform, x: Number.NaN } },
    ], 'Invalid layout'));
    expect(editor.read().document).toBe(editor.initial);
    act(() => editor.read().ops.applyLayerLayout(page.id, page.layers.map(layer => ({ id: layer.id, updates: transform })), 'Layout'));
    const layers = editor.read().document.pages[0].layers;
    expect(layers[0].x).toBe(0.2); expect(layers[1].x).toBe(0.2);
    expect(layers[2]).toBe(page.layers[2]); expect(layers[3]).toBe(page.layers[3]);
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(editor.initial);
    editor.unmount();
  });

  it('dismisses a held proposal when the layout panel closes without requiring a press-out event', () => {
    const editor = mount();
    act(() => editor.read().layout.handleLayoutPreview(editor.read().layout.allLayouts[0].id));
    expect(editor.read().layout.layoutPreviewPage).not.toBeNull();
    act(() => editor.read().closePanel());
    expect(editor.read().layout.layoutPreviewPage).toBeNull();
    expect(editor.read().document).toBe(editor.initial);
    editor.unmount();
  });

  it('renders a temporary proposal without changing the serializable draft or restoring stale geometry', () => {
    const editor = mount(); const before = JSON.stringify(editor.read().document);
    const id = editor.read().layout.allLayouts[0].id;
    act(() => editor.read().layout.handleLayoutPreview(id));
    expect(editor.read().layout.layoutPreviewPage).not.toBeNull();
    expect(editor.read().layout.layoutPreviewPage!.layers[0]).not.toEqual(editor.initial.pages[0].layers[0]);
    expect(JSON.stringify(editor.read().document)).toBe(before);
    expect(editor.read().layout.layoutPreviewPage!.layers[2]).toBe(editor.initial.pages[0].layers[2]);
    act(() => editor.read().ops.commitLayerTransform('a', { x: 0.7 }, 'Move object'));
    expect(editor.read().layout.layoutPreviewPage).toBeNull();
    act(() => editor.read().layout.handleLayoutPreviewEnd());
    expect(editor.read().document.pages[0].layers[0].x).toBe(0.7);
    editor.unmount();
  });

  it('applies all eligible photos atomically and restores the selected layout through Undo and Redo', () => {
    const editor = mount();
    const first = editor.read().layout.allLayouts[0].id;
    act(() => editor.read().layout.handleLayoutSelect(first));
    const applied = editor.read().document;
    expect(applied.pages[0].layers[2]).toBe(editor.initial.pages[0].layers[2]);
    expect(applied.pages[0].layers[3]).toBe(editor.initial.pages[0].layers[3]);
    expect(applied.pages[0].layers.slice(0, 2).every(layer => !layer.manuallyPositioned)).toBe(true);
    expect(editor.read().layout.selectedLayoutId).not.toBeNull();
    const selected = editor.read().layout.selectedLayoutId;
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(editor.initial);
    expect(editor.read().layout.selectedLayoutId).toBeNull();
    act(() => editor.read().redo());
    expect(editor.read().document).toBe(applied);
    expect(editor.read().layout.selectedLayoutId).toBe(selected);
    const serialized = validateDocument(JSON.parse(JSON.stringify(applied)));
    expect(serialized.pages[0].layers.map(layer => [layer.x, layer.y, layer.width, layer.height]))
      .toEqual(applied.pages[0].layers.map(layer => [layer.x, layer.y, layer.width, layer.height]));
    editor.unmount();
  });

  it('keeps two quick layout choices separate and preserves Redo across a no-op application', () => {
    const editor = mount(); const layouts = editor.read().layout.allLayouts;
    act(() => editor.read().layout.handleLayoutSelect(layouts[0].id));
    const first = editor.read().document;
    const secondId = layouts.find(layout => JSON.stringify(layout.transforms) !== JSON.stringify(layouts[0].transforms))!.id;
    act(() => editor.read().layout.handleLayoutSelect(secondId));
    const second = editor.read().document;
    expect(second).not.toBe(first);
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(first);
    act(() => editor.read().layout.handleLayoutSelect(layouts[0].id));
    expect(editor.read().document).toBe(first); expect(editor.read().canRedo).toBe(true);
    act(() => editor.read().redo());
    expect(editor.read().document).toBe(second);
    editor.unmount();
  });

  it('re-derives the applied layout at a committed spacing as one undoable edit', () => {
    const editor = mount();
    // Two eligible media layers → default layout is 'pair'.
    act(() => editor.read().layout.handleLayoutSelect('pair'));
    const applied = editor.read().document;
    expect(applied.pages[0].layers[0].width).toBeCloseTo(0.48, 5);
    // Committing zero spacing re-derives pair with flush cells.
    act(() => editor.read().layout.handleLayoutSpacingCommit(0));
    const spaced = editor.read().document;
    expect(spaced).not.toBe(applied);
    expect(spaced.pages[0].layers[0].width).toBeCloseTo(0.5, 5);
    expect(spaced.pages[0].layers[0].x).toBeCloseTo(0.25, 5);
    // Protected layers are untouched by the spacing commit.
    expect(spaced.pages[0].layers[2]).toBe(applied.pages[0].layers[2]);
    expect(spaced.pages[0].layers[3]).toBe(applied.pages[0].layers[3]);
    // One undo returns to the applied layout, not to the pre-layout doc.
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(applied);
    editor.unmount();
  });

  it('commits nothing on spacing release before any layout is applied', () => {
    const editor = mount();
    const before = editor.read().document;
    act(() => editor.read().layout.handleLayoutSpacingCommit(0.1));
    expect(editor.read().document).toBe(before);
    // …but the previews now describe the new spacing, so the next layout
    // tap applies it (pair cells at margin=gutter=0.1).
    const pair = editor.read().layout.allLayouts.find(l => l.id === 'pair')!;
    expect(pair.transforms[0].width).toBeCloseTo(0.35, 5);
    act(() => editor.read().layout.handleLayoutSelect('pair'));
    expect(editor.read().document.pages[0].layers[0].width).toBeCloseTo(0.35, 5);
    editor.unmount();
  });

  it('expires previews on page replacement and rejects an old page layout request', () => {
    const editor = mount(); const oldPage = editor.read().document.pages[0];
    act(() => editor.read().layout.handleLayoutPreview(editor.read().layout.allLayouts[0].id));
    act(() => editor.read().replacePage());
    const replacement = editor.read().document;
    expect(editor.read().layout.layoutPreviewPage).toBeNull();
    act(() => editor.read().ops.applyLayerLayout(oldPage.id, [{ id: 'a', updates: {
      x: 0.1, y: 0.1, width: 0.2, height: 0.2, scale: 1, rotation: 0, zIndex: 0,
    } }], 'Old layout'));
    expect(editor.read().document).toBe(replacement);
    editor.unmount();
  });
});
