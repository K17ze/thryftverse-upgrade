import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDrawingStrokes } from './useDrawingStrokes';
import { drawingInputTransform } from './drawingViewport';
import type { DrawLayer } from './drawingViewport';
import { compositionDrawingStrokes } from './drawingDocumentAdapter';

const gestures = vi.hoisted(() => ({ begin: (_event: { x: number; y: number }) => {},
  change: (_event: { x: number; y: number }) => {}, end: (_success = true) => {}, finalize: (_success = true) => {} }));
const bridge = vi.hoisted(() => ({ paused: false, blocked: false, queue: [] as Array<() => void> }));
afterEach(() => { bridge.paused = false; bridge.blocked = false; bridge.queue = []; vi.useRealTimers(); });
vi.mock('react-native-worklets', () => ({ runOnUIAsync: async (fn: () => unknown) => {
  if (bridge.blocked) return new Promise(() => {});
  return fn();
} }));
vi.mock('react-native-gesture-handler', () => ({ Gesture: { Pan: () => {
  const pan = { enabled: () => pan, maxPointers: () => pan, activateAfterLongPress: () => pan,
    onBegin: (fn: typeof gestures.begin) => { gestures.begin = fn; return pan; },
    onChange: (fn: typeof gestures.change) => { gestures.change = fn; return pan; },
    onEnd: (fn: (event: { x: number; y: number }, success: boolean) => void) => {
      gestures.end = (success = true) => fn({ x: 0, y: 0 }, success); return pan;
    },
    onFinalize: (fn: (event: { x: number; y: number }, success: boolean) => void) => {
      gestures.finalize = (success = true) => fn({ x: 0, y: 0 }, success); return pan;
    } };
  return pan;
} } }));
vi.mock('react-native-reanimated', async () => {
  const react = await import('react');
  return { useSharedValue: (value: unknown) => react.useRef({ value }).current,
    useDerivedValue: (fn: () => unknown) => ({ value: fn() }), useAnimatedReaction: () => {},
    runOnJS: <Args extends unknown[]>(fn: (...args: Args) => unknown) => (...args: Args) => {
      if (bridge.paused) bridge.queue.push(() => fn(...args)); else fn(...args);
    } };
});
vi.mock('@shopify/react-native-skia', () => ({ Skia: { Path: { Make: () => ({}) } } }));
vi.mock('../../core/drawing/drawingSkia', () => ({ skiaAvailable: true, smoothPathToSkia: () => ({}) }));

describe('drawing history preserves authored content', () => {
  it('bounds an unavailable UI snapshot and releases the request timeout', async () => {
    vi.useFakeTimers(); bridge.blocked = true;
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() { state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 8,
      brushOpacity: 100, emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } }); return null; }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    const result = state!.getSnapshot().catch(error => error);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await result).message).toContain('timed out'); expect(vi.getTimerCount()).toBe(0);
    act(() => view!.unmount());
  });
  it.each(['pen', 'emoji'] as const)('waits for the queued %s commit and snapshots the owner before React rerenders', async brushType => {
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType, brushColor: '#ff0000', brushSize: 8, brushOpacity: 100,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } }); return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    bridge.paused = true;
    act(() => { gestures.begin({ x: 10, y: 20 }); gestures.change({ x: 30, y: 20 }); gestures.end(); });
    const snapshot = state!.getSnapshot();
    let ready = false; void snapshot.then(() => { ready = true; });
    await Promise.resolve(); await Promise.resolve(); expect(ready).toBe(false);
    await act(async () => { bridge.queue.splice(0).forEach(job => job()); await snapshot; });
    expect((await snapshot).strokes[0].points).toEqual([{ x: 10, y: 20 }, { x: 30, y: 20 }]);
    expect((await snapshot).active).toBe(false);
    act(() => view!.unmount());
  });

  it('refuses to treat an unfinished gesture as a completed drawing', async () => {
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() { state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 8,
      brushOpacity: 100, emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } }); return null; }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => gestures.begin({ x: 10, y: 20 }));
    expect((await state!.getSnapshot()).active).toBe(true);
    act(() => { gestures.end(false); gestures.finalize(false); });
    expect((await state!.getSnapshot()).strokes).toEqual([]);
    act(() => view!.unmount());
  });
  it('maps a rotated scaled layer gesture into its persisted local coordinates', () => {
    const frame: DrawLayer = { id: 'draw', type: 'draw', x: 0.3, y: 0.6, width: 0.4, height: 0.6,
      rotation: 90, scale: 1.5, opacity: 1, zIndex: 1, hidden: false, locked: false,
      payload: { strokes: [], opacity: 1 } };
    const inputTransform = drawingInputTransform(frame, 0.8, 360);
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 8 / 1.5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 }, inputTransform });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => { gestures.begin({ x: 108, y: 270 }); gestures.change({ x: 108, y: 378 }); gestures.end(); gestures.finalize(); });
    expect(state!.strokes).toHaveLength(1);
    const saved = compositionDrawingStrokes({ width: 144, height: 270, strokes: state!.strokes });
    expect(saved[0].points[0]).toEqual({ x: 0.5, y: 0.5 });
    expect(saved[0].points[1].x).toBeCloseTo(1);
    expect(saved[0].points[1].y).toBeCloseTo(0.5);
    expect(saved[0].sourceWidth).toBe(144); expect(saved[0].width).toBeCloseTo(8 / 1.5);
    act(() => view!.unmount());
  });

  it.each(['pen', 'emoji'] as const)('discards a canceled %s gesture and keeps later gestures usable', brushType => {
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType, brushColor: '#ff0000', brushSize: 8, brushOpacity: 100,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => { gestures.begin({ x: 20, y: 20 }); gestures.change({ x: 40, y: 20 }); gestures.end(false); gestures.finalize(false); });
    expect(state!.strokes).toEqual([]); expect(state!.canUndo).toBe(false);
    act(() => { gestures.begin({ x: 10, y: 10 }); gestures.end(); gestures.finalize(); });
    expect(state!.strokes).toHaveLength(1); expect(state!.strokes[0].points).toEqual([{ x: 10, y: 10 }]);
    act(() => view!.unmount());
  });
  it('rehydrates a saved drawing on opening and reopening without overwriting in-session strokes', () => {
    const initialStrokes = [{ id: 'saved', brushType: 'pen' as const, color: '#ffffff', size: 8, opacity: 0.5,
      points: [{ x: 10, y: 10 }] }];
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness({ visible }: { visible: boolean }) {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 }, initialStrokes, visible });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness, { visible: true })); });
    expect(state!.strokes).toEqual(initialStrokes);
    act(() => { gestures.begin({ x: 20, y: 20 }); gestures.end(); });
    act(() => view!.update(React.createElement(Harness, { visible: true })));
    expect(state!.strokes).toHaveLength(2);
    act(() => { view!.update(React.createElement(Harness, { visible: false })); state!.resetStrokes(); });
    act(() => view!.update(React.createElement(Harness, { visible: true })));
    expect(state!.strokes).toEqual(initialStrokes);
    act(() => view!.unmount());
  });
  it('keeps every stroke beyond the undo budget and supports bounded undo/redo', () => {
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    for (let i = 0; i < 60; i++) {
      act(() => { gestures.begin({ x: i, y: 10 }); gestures.end(); });
    }
    expect(state!.strokes).toHaveLength(60);
    expect(state!.strokes[0]).toMatchObject({ opacity: 0.25, points: [{ x: 0, y: 10 }] });
    for (let i = 0; i < 50; i++) act(() => state!.handleUndo());
    expect(state!.strokes).toHaveLength(10); expect(state!.canUndo).toBe(false);
    act(() => state!.handleUndo()); expect(state!.strokes).toHaveLength(10);
    for (let i = 0; i < 50; i++) act(() => state!.handleRedo());
    expect(state!.strokes).toHaveLength(60);
    expect(state!.strokes[59].points).toEqual([{ x: 59, y: 10 }]);
    act(() => state!.resetStrokes()); expect(state!.strokes).toHaveLength(0);
    act(() => { gestures.begin({ x: 1, y: 1 }); gestures.end(); });
    expect(state!.canUndo).toBe(true);
    act(() => view!.unmount());
  });

  it('undoes and redoes clearing a large drawing as one action without losing older strokes', () => {
    const initialStrokes = Array.from({ length: 75 }, (_, index) => ({ id: `saved_${index}`,
      brushType: 'pen' as const, color: '#ffffff', size: 8, points: [{ x: index, y: 10 }] }));
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 }, initialStrokes });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => state!.handleClear());
    expect(state!.strokes).toEqual([]); expect(state!.canUndo).toBe(true); expect(state!.canRedo).toBe(false);
    act(() => state!.handleUndo());
    expect(state!.strokes).toEqual(initialStrokes); expect(state!.canRedo).toBe(true);
    act(() => state!.handleRedo());
    expect(state!.strokes).toEqual([]); expect(state!.canUndo).toBe(true);
    act(() => state!.handleUndo());
    expect(state!.strokes).toEqual(initialStrokes);
    act(() => state!.handleUndo());
    expect(state!.strokes).toEqual(initialStrokes.slice(0, -1));
    act(() => state!.handleRedo());
    expect(state!.strokes).toEqual(initialStrokes);
    act(() => state!.handleRedo()); expect(state!.strokes).toEqual([]);
    act(() => view!.unmount());
  });

  it('drops an abandoned redo branch when drawing after undoing a clear', () => {
    const initialStrokes = [{ id: 'saved', brushType: 'pen' as const, color: '#ffffff', size: 8,
      points: [{ x: 10, y: 10 }] }];
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 }, initialStrokes });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => state!.handleClear()); act(() => state!.handleUndo());
    act(() => { gestures.begin({ x: 20, y: 20 }); gestures.end(); });
    expect(state!.strokes).toHaveLength(2); expect(state!.canRedo).toBe(false);
    act(() => state!.handleRedo()); expect(state!.strokes).toHaveLength(2);
    act(() => state!.handleUndo()); expect(state!.strokes).toEqual(initialStrokes);
    act(() => state!.handleUndo()); expect(state!.strokes).toEqual([]);
    act(() => view!.unmount());
  });

  it('clearing an already empty drawing preserves the redo operation', () => {
    let state: ReturnType<typeof useDrawingStrokes>;
    function Harness() {
      state = useDrawingStrokes({ brushType: 'pen', brushColor: '#ff0000', brushSize: 5, brushOpacity: 25,
        emojiBrush: { emoji: '🔥', size: 32, spacing: 24, jitter: 0, rotation: 0 } });
      return null;
    }
    let view: TestRenderer.ReactTestRenderer;
    act(() => { view = TestRenderer.create(React.createElement(Harness)); });
    act(() => { gestures.begin({ x: 20, y: 20 }); gestures.end(); });
    act(() => state!.handleUndo()); act(() => state!.handleClear());
    expect(state!.canRedo).toBe(true);
    act(() => state!.handleRedo()); expect(state!.strokes[0].points).toEqual([{ x: 20, y: 20 }]);
    act(() => view!.unmount());
  });
});
