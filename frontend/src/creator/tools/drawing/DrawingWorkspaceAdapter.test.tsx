import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../../core/projectStore/composition/operations';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { DrawingEditSession, type DrawingLayer } from '../../core/projectStore/DrawingEditSession';
import { PlaybackClock } from '../../core/playback/PlaybackClock';
import { DrawingWorkspaceAdapter } from './DrawingWorkspaceAdapter';
import type { DrawingWorkspace } from './DrawingWorkspace';

let workspace: React.ComponentProps<typeof DrawingWorkspace>;
let currentDocument: CreatorDocument;
const persist = vi.fn<() => Promise<void>>();
const commit = vi.fn();
vi.mock('./DrawingWorkspace', () => ({
  DrawingWorkspace: (props: typeof workspace) => {
    workspace = props;
    return null;
  },
}));
vi.mock('../../core/session/CreatorContext', () => ({
  useCreatorSelector: (selector: (value: { beginDrawingEdit: unknown }) => unknown) =>
    selector({
      beginDrawingEdit: (pageId: string, layer: DrawingLayer, existing: boolean) =>
      new DrawingEditSession(
        {
          read: () => currentDocument,
          preview: (next) => {
            currentDocument = next;
          },
          persist,
          commit,
        },
        pageId,
        layer,
        existing,
      ),
  }),
}));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: { background: '#ffffff', textPrimary: '#111111', brand: '#9b0202' },
  }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

beforeEach(() => {
  persist.mockReset();
  persist.mockResolvedValue();
  commit.mockReset();
});
describe('canonical drawing session and commit', () => {
  it('creates a full-canvas drawing above existing content and confirms persistence before closing', async () => {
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
    currentDocument = document;
    const onClose = vi.fn();
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter scene={{ document, page: document.pages[0] }} onClose={onClose} />,
      );
    });
    expect(workspace.layer).toMatchObject({ width: 1, height: 1, x: 0.5, y: 0.5, zIndex: 32 });
    expect(workspace.canvasWidth / workspace.canvasHeight).toBeCloseTo(1.5);
    await act(async () => {
      workspace.onCommit({
        width: workspace.canvasWidth,
        height: workspace.canvasHeight,
        strokes: [
          { id: 'corner', brushType: 'pen', color: '#ffffff', size: 8, points: [{ x: 0, y: 0 }] },
        ],
      });
    });
    const saved = currentDocument.pages[0].layers.find((item) => item.type === 'draw');
    expect(saved).toMatchObject({
      width: 1,
      height: 1,
      payload: { strokes: [{ points: [{ x: 0, y: 0 }] }] },
    });
    expect(document.pages[0].layers).toHaveLength(1);
    expect(persist).toHaveBeenCalled();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => view!.unmount());
  });

  it('reopens a transformed hidden layer without changing its geometry, timing or alpha', async () => {
    const document = createEmptyDocument('poster');
    const layer = CreatorLayerSchema.parse({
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
    document.pages[0].layers = [layer];
    currentDocument = document;
    const clock = new PlaybackClock();
    clock.setTotalDurationMs(1000);
    clock.seek(300);
    clock.play();
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter
          editingLayer={layer}
          scene={{ document, page: document.pages[0], playbackClock: clock, currentTimeMs: 300 }}
          onClose={vi.fn()}
        />,
      );
    });
    expect(clock.getSnapshot()).toMatchObject({ isPlaying: false, currentTimeMs: 300 });
    await act(async () => {
      workspace.onCommit(workspace.initialDrawing!);
    });
    expect(currentDocument.pages[0].layers[0]).toMatchObject({
      id: 'ink',
      x: 0.2,
      y: 0.7,
      width: 0.4,
      height: 0.6,
      scale: 1.5,
      rotation: 45,
      opacity: 0.6,
      hidden: true,
      payload: { opacity: 0.4, strokes: [{ points: [{ x: 0.5, y: 0.5 }] }] },
    });
    act(() => view!.unmount());
    clock.dispose();
  });

  it.each(['page', 'deleted', 'changed'] as const)(
    'refuses a stale %s commit without closing or mutating the replacement',
    async (change) => {
      const document = createEmptyDocument('look');
      const layer = CreatorLayerSchema.parse({
        id: 'ink',
        type: 'draw',
        payload: { strokes: [], opacity: 1 },
      });
      document.pages[0].layers = [layer];
      currentDocument = document;
      const onClose = vi.fn();
      let view: TestRenderer.ReactTestRenderer;
      act(() => {
        view = TestRenderer.create(
          <DrawingWorkspaceAdapter
            editingLayer={layer}
            scene={{ document, page: document.pages[0] }}
            onClose={onClose}
          />,
        );
      });
      const page = {
        ...document.pages[0],
        id: change === 'page' ? 'different' : document.pages[0].id,
        layers: change === 'deleted' ? [] : [{ ...layer, rotation: 90 }],
      };
      currentDocument = { ...document, pages: [page] };
      const replacement = currentDocument;
      act(() =>
        view!.update(
          <DrawingWorkspaceAdapter
            editingLayer={change === 'deleted' ? null : page.layers[0]}
            scene={{ document: currentDocument, page }}
            onClose={onClose}
          />,
        ),
      );
      expect(workspace.commitEnabled).toBe(false);
      await act(async () => {
        workspace.onCommit(workspace.initialDrawing!);
      });
      expect(commit).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(currentDocument).toBe(replacement);
      act(() => view!.unmount());
    },
  );

  it('keeps failed completion open and retries the actual save before committing history', async () => {
    const document = createEmptyDocument('look');
    currentDocument = document;
    const onClose = vi.fn();
    persist.mockRejectedValueOnce(new Error('Disk full'));
    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(
        <DrawingWorkspaceAdapter scene={{ document, page: document.pages[0] }} onClose={onClose} />,
      );
    });
    await act(async () => {
      workspace.onCommit({
        width: 360,
        height: 450,
        strokes: [
          { id: 'ink', brushType: 'pen', color: '#ffffff', size: 8, points: [{ x: 10, y: 10 }] },
        ],
      });
    });
    expect(workspace.persistence.status).toBe('failed');
    expect(onClose).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    await act(async () => workspace.persistence.retry());
    expect(commit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => view!.unmount());
  });
});
