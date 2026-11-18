import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, CreatorLayerSchema } from '../../core/projectStore/composition';
import { DrawingEditSession } from '../../core/projectStore/DrawingEditSession';
import { useDrawingPersistence } from './useDrawingPersistence';
import type { DrawingDocument } from '../../core/projectStore/composition/drawingTypes';

function harness() {
  let document = createEmptyDocument('look');
  const layer = CreatorLayerSchema.parse({
    id: 'ink',
    type: 'draw',
    width: 1,
    height: 1,
    payload: { strokes: [] },
  });
  if (layer.type !== 'draw') throw new Error('Expected drawing');
  const pending: Array<() => void> = [];
  const commit = vi.fn();
  const onClose = vi.fn();
  const session = new DrawingEditSession(
    {
      read: () => document,
      preview: (next) => {
        document = next;
      },
      persist: () =>
        new Promise<void>((resolve) => {
          pending.push(resolve);
        }),
      commit,
    },
    document.pages[0].id,
    layer,
    false,
  );
  let persistence: ReturnType<typeof useDrawingPersistence>;
  const Harness = () => {
    persistence = useDrawingPersistence(session, layer, onClose);
    return null;
  };
  let view: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<Harness />);
  });
  const drawing = (x: number): DrawingDocument => ({
    width: 360,
    height: 450,
    strokes: [
      { id: 'stroke', brushType: 'pen', color: '#ffffff', size: 8, points: [{ x, y: 10 }] },
    ],
  });
  return {
    read: () => persistence!,
    document: () => document,
    view: view!,
    pending,
    commit,
    onClose,
    drawing,
  };
}

describe('drawing persistence state represents confirmed checkpoints', () => {
  it('does not announce an older checkpoint as saved while newer ink is still pending', async () => {
    const f = harness();
    await act(async () => f.read().checkpoint(f.drawing(10)));
    await act(async () => f.read().checkpoint(f.drawing(20)));
    await act(async () => f.pending[0]());
    expect(f.read().status).toBe('saving');
    expect(f.commit).not.toHaveBeenCalled();
    await act(async () => f.pending[1]());
    expect(f.read().status).toBe('saved');
    expect(f.document().pages[0].layers[0]).toMatchObject({
      payload: { strokes: [{ points: [{ x: 20 / 360, y: 10 / 450 }] }] },
    });
    act(() => f.view.unmount());
  });

  it('blocks duplicate completion and closes only after persistence confirms it', async () => {
    const f = harness();
    await act(async () => {
      f.read().finish(f.drawing(20));
      f.read().finish(f.drawing(20));
    });
    expect(f.pending).toHaveLength(1);
    expect(f.read().busy).toBe(true);
    expect(f.onClose).not.toHaveBeenCalled();
    await act(async () => f.pending[0]());
    expect(f.commit).toHaveBeenCalledTimes(1);
    expect(f.onClose).toHaveBeenCalledTimes(1);
    act(() => f.view.unmount());
  });

  it('does not close a later screen when an unmounted editor finishes saving', async () => {
    const f = harness();
    await act(async () => f.read().finish(f.drawing(20)));
    act(() => f.view.unmount());
    await act(async () => f.pending[0]());
    expect(f.onClose).not.toHaveBeenCalled();
  });

  it('contains synchronous validation failure without losing the close/discard path', async () => {
    const f = harness();
    await act(async () => f.read().finish({ ...f.drawing(20), width: 0 }));
    expect(f.read().status).toBe('failed');
    expect(f.read().busy).toBe(false);
    expect(f.document().pages[0].layers).toEqual([]);
    expect(f.commit).not.toHaveBeenCalled();
    await act(async () => f.read().discard());
    expect(f.onClose).toHaveBeenCalledTimes(1);
    act(() => f.view.unmount());
  });
});
