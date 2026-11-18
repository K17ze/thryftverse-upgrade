import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useDrawingWorkspaceActions } from './useDrawingWorkspaceActions';
import type { Stroke } from '../../core/projectStore/composition/drawingTypes';

const back = vi.hoisted(() => ({ listener: null as (() => boolean) | null, remove: vi.fn() }));
vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      back.listener = listener;
      return { remove: back.remove };
    },
  },
}));

const stroke: Stroke = {
  id: 'ink',
  brushType: 'pen',
  color: '#ffffff',
  size: 8,
  points: [{ x: 20, y: 30 }],
};
function harness(getSnapshot: Parameters<typeof useDrawingWorkspaceActions>[0]['getSnapshot']) {
  const onClose = vi.fn();
  const onCommit = vi.fn();
  const confirmDiscard = vi.fn();
  let actions: ReturnType<typeof useDrawingWorkspaceActions>;
  function Harness() {
    actions = useDrawingWorkspaceActions({
      visible: true,
      ready: true,
      busy: false,
      width: 360,
      height: 450,
      getSnapshot,
      onClose,
      onCommit,
      confirmDiscard,
    });
    return null;
  }
  let view: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<Harness />);
  });
  return { read: () => actions!, view: view!, onClose, onCommit, confirmDiscard };
}

describe('drawing exits wait for the authoritative stroke snapshot', () => {
  it('routes hardware Back through the same settled Close decision and removes its listener', async () => {
    back.remove.mockClear();
    const f = harness(async () => ({ active: false, strokes: [stroke] }));
    await act(async () => {
      expect(back.listener!()).toBe(true);
    });
    expect(f.confirmDiscard).toHaveBeenCalledTimes(1);
    expect(f.onClose).not.toHaveBeenCalled();
    act(() => f.view.unmount());
    expect(back.remove).toHaveBeenCalledTimes(1);
  });
  it('commits the settled snapshot and deduplicates rapid Done taps', async () => {
    let resolve!: (value: { active: boolean; strokes: Stroke[] }) => void;
    const getSnapshot = vi.fn(
      () =>
        new Promise<{ active: boolean; strokes: Stroke[] }>((done) => {
          resolve = done;
        }),
    );
    const f = harness(getSnapshot);
    act(() => {
      f.read().handleDone();
      f.read().handleDone();
    });
    expect(getSnapshot).toHaveBeenCalledTimes(1);
    expect(f.read().snapshotPending).toBe(true);
    expect(f.onCommit).not.toHaveBeenCalled();
    await act(async () => resolve({ active: false, strokes: [stroke] }));
    expect(f.onCommit).toHaveBeenCalledWith({ width: 360, height: 450, strokes: [stroke] });
    act(() => f.view.unmount());
  });

  it('shows Discard for a newly settled stroke rather than closing from an older empty render', async () => {
    const f = harness(async () => ({ active: false, strokes: [stroke] }));
    await act(async () => f.read().requestClose());
    expect(f.confirmDiscard).toHaveBeenCalledTimes(1);
    expect(f.onClose).not.toHaveBeenCalled();
    act(() => f.view.unmount());
  });

  it('keeps an unfinished stroke open and retries the requested action after it ends', async () => {
    const getSnapshot = vi
      .fn()
      .mockResolvedValueOnce({ active: true, strokes: [] })
      .mockResolvedValueOnce({ active: false, strokes: [stroke] });
    const f = harness(getSnapshot);
    await act(async () => f.read().handleDone());
    expect(f.read().snapshotError).toBe('active');
    expect(f.onCommit).not.toHaveBeenCalled();
    await act(async () => f.read().retrySnapshot());
    expect(f.onCommit).toHaveBeenCalledTimes(1);
    act(() => f.view.unmount());
  });

  it('keeps snapshot failure open and retains Close as the retry intent', async () => {
    const getSnapshot = vi
      .fn()
      .mockRejectedValueOnce(new Error('UI runtime unavailable'))
      .mockResolvedValueOnce({ active: false, strokes: [] });
    const f = harness(getSnapshot);
    await act(async () => f.read().requestClose());
    expect(f.read().snapshotError).toBe('unavailable');
    expect(f.onClose).not.toHaveBeenCalled();
    await act(async () => f.read().retrySnapshot());
    expect(f.onClose).toHaveBeenCalledTimes(1);
    expect(f.onCommit).not.toHaveBeenCalled();
    act(() => f.view.unmount());
  });

  it('does not finish an editor that unmounted while the UI snapshot was pending', async () => {
    let resolve!: (value: { active: boolean; strokes: Stroke[] }) => void;
    const f = harness(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    act(() => f.read().handleDone());
    act(() => f.view.unmount());
    await act(async () => resolve({ active: false, strokes: [stroke] }));
    expect(f.onCommit).not.toHaveBeenCalled();
    expect(f.onClose).not.toHaveBeenCalled();
  });
});
