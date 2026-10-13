import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../../core/projectStore/composition/operations';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import { PlaybackClock } from '../../core/playback/PlaybackClock';
import { DrawingWorkspaceAdapter } from './DrawingWorkspaceAdapter';
import type { DrawingWorkspace } from './DrawingWorkspace';

let workspace: React.ComponentProps<typeof DrawingWorkspace>;
vi.mock('./DrawingWorkspace', () => ({
  DrawingWorkspace: (props: typeof workspace) => {
    workspace = props;
    return null;
  },
}));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: { background: '#ffffff', textPrimary: '#111111', brand: '#9b0202' },
  }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('canonical drawing session and commit', () => {
  it('creates a full-canvas drawing above existing content and keeps the authored aspect', () => {
    const document = createEmptyDocument('look');
    document.canvas.aspectRatio = 1.5;
    document.pages[0].layers = [
      CreatorLayerSchema.parse({
        id: 'photo',
        type: 'media',
        zIndex: 31,
        payload: { mediaUri: 'https://cdn.example.com/owned-photo.png', mediaType: 'image' },
      }),
    ];
    const onAddLayer = vi.fn();
    const onClose = vi.fn();
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter
          scene={{ document, page: document.pages[0] }}
          onAddLayer={onAddLayer}
          onClose={onClose}
        />,
      );
    });
    expect(workspace.layer).toMatchObject({ width: 1, height: 1, x: 0.5, y: 0.5, zIndex: 32 });
    expect(workspace.canvasWidth / workspace.canvasHeight).toBeCloseTo(1.5);
    act(() =>
      workspace.onCommit({
        width: workspace.canvasWidth,
        height: workspace.canvasHeight,
        strokes: [
          { id: 'stroke', brushType: 'pen', color: '#ffffff', size: 8, points: [{ x: 0, y: 0 }] },
        ],
      }),
    );
    expect(onAddLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'draw',
        width: 1,
        height: 1,
        payload: expect.objectContaining({
          strokes: [expect.objectContaining({ points: [{ x: 0, y: 0 }], sourceWidth: 360 })],
        }),
      }),
    );
    expect(document.pages[0].layers).toHaveLength(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => view!.unmount());
  });

  it('reopens an existing transformed layer and preserves its geometry, animation, visibility and alpha on commit', () => {
    const document = createEmptyDocument('poster');
    const editingLayer = CreatorLayerSchema.parse({
      id: 'ink',
      type: 'draw',
      x: 0.2,
      y: 0.7,
      width: 0.4,
      height: 0.6,
      scale: 1.5,
      rotation: 45,
      opacity: 0.6,
      hidden: true,
      payload: {
        opacity: 0.4,
        strokes: [
          {
            points: [{ x: 0.5, y: 0.5 }],
            width: 8,
            color: '#ffffff',
            tool: 'pen',
            sourceWidth: 320,
          },
        ],
      },
    });
    if (editingLayer.type !== 'draw') throw new Error('Expected drawing');
    document.pages[0].layers = [editingLayer];
    const clock = new PlaybackClock();
    clock.setTotalDurationMs(1000);
    clock.seek(300);
    clock.play();
    const onAddLayer = vi.fn();
    const onClose = vi.fn();
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter
          editingLayer={editingLayer}
          scene={{ document, page: document.pages[0], playbackClock: clock, currentTimeMs: 300 }}
          onAddLayer={onAddLayer}
          onClose={onClose}
        />,
      );
    });
    expect(clock.getSnapshot()).toMatchObject({ isPlaying: false, currentTimeMs: 300 });
    expect(workspace.initialDrawing?.strokes).toHaveLength(1);
    act(() => workspace.onCommit(workspace.initialDrawing!));
    const saved = onAddLayer.mock.calls[0][0];
    expect(saved).toMatchObject({
      id: 'ink',
      x: 0.2,
      y: 0.7,
      width: 0.4,
      height: 0.6,
      scale: 1.5,
      rotation: 45,
      opacity: 0.6,
      hidden: true,
      payload: { opacity: 0.4 },
    });
    expect(saved.payload.strokes[0].points).toEqual([{ x: 0.5, y: 0.5 }]);
    act(() => view!.unmount());
    clock.dispose();
  });

  it('refuses a stale page commit while retaining the editable strokes', () => {
    const document = createEmptyDocument('look');
    const page = document.pages[0];
    const onAddLayer = vi.fn();
    const onClose = vi.fn();
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter
          scene={{ document, page }}
          onAddLayer={onAddLayer}
          onClose={onClose}
        />,
      );
    });
    const sessionLayer = workspace.layer;
    act(() =>
      view!.update(
        <DrawingWorkspaceAdapter
          scene={{ document, page: { ...page, id: 'different-page' } }}
          onAddLayer={onAddLayer}
          onClose={onClose}
        />,
      ),
    );
    expect(workspace.commitEnabled).toBe(false);
    expect(workspace.layer).toBe(sessionLayer);
    act(() => workspace.onCommit({ width: 360, height: 450, strokes: [] }));
    expect(onAddLayer).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    act(() => view!.unmount());
  });

  it.each(['deleted', 'changed'] as const)(
    'does not overwrite an existing drawing when its target is %s during editing',
    (change) => {
      const document = createEmptyDocument('look');
      const layer = CreatorLayerSchema.parse({
        id: 'ink',
        type: 'draw',
        payload: { strokes: [], opacity: 1 },
      });
      document.pages[0].layers = [layer];
      const onAddLayer = vi.fn();
      const onClose = vi.fn();
      let view: TestRenderer.ReactTestRenderer;
      act(() => {
        view = TestRenderer.create(
          <DrawingWorkspaceAdapter
            editingLayer={layer}
            scene={{ document, page: document.pages[0] }}
            onAddLayer={onAddLayer}
            onClose={onClose}
          />,
        );
      });
      const updatedPage = {
        ...document.pages[0],
        layers: change === 'deleted' ? [] : [{ ...layer, rotation: 90 }],
      };
      const updatedDocument = { ...document, pages: [updatedPage] };
      act(() =>
        view!.update(
          <DrawingWorkspaceAdapter
            editingLayer={change === 'deleted' ? null : updatedPage.layers[0]}
            scene={{ document: updatedDocument, page: updatedPage }}
            onAddLayer={onAddLayer}
            onClose={onClose}
          />,
        ),
      );
      expect(workspace.commitEnabled).toBe(false);
      act(() => workspace.onCommit(workspace.initialDrawing!));
      expect(onAddLayer).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      act(() => view!.unmount());
    },
  );
});
