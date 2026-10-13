import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useDrawingStrokes } from './useDrawingStrokes';

const gestures = vi.hoisted(() => ({ begin: (_event: { x: number; y: number }) => {}, end: () => {} }));
vi.mock('react-native-gesture-handler', () => ({ Gesture: { Pan: () => {
  const pan = { activateAfterLongPress: () => pan, onBegin: (fn: typeof gestures.begin) => { gestures.begin = fn; return pan; },
    onChange: () => pan, onEnd: (fn: typeof gestures.end) => { gestures.end = fn; return pan; }, onFinalize: () => pan };
  return pan;
} } }));
vi.mock('react-native-reanimated', async () => {
  const react = await import('react');
  return { useSharedValue: (value: unknown) => react.useRef({ value }).current,
    useDerivedValue: (fn: () => unknown) => ({ value: fn() }), useAnimatedReaction: () => {}, runOnJS: (fn: unknown) => fn };
});
vi.mock('@shopify/react-native-skia', () => ({ Skia: { Path: { Make: () => ({}) } } }));
vi.mock('./drawingSkia', () => ({ skiaAvailable: true, smoothPathToSkia: () => ({}) }));

describe('drawing history preserves authored content', () => {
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
