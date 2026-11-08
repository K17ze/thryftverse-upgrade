import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCropGestures } from './useCropGestures';

type GestureCallbacks = {
  start?: () => void;
  update?: (event: { translationX: number; translationY: number; scale: number }) => void;
  finalize?: () => void;
};
const gestures = vi.hoisted(() => new Map<string, GestureCallbacks>());

vi.mock('react-native-reanimated', () => ({
  useSharedValue: (value: number) => React.useRef({ value }).current,
  withSpring: (value: number) => value,
  runOnJS: (fn: (...args: never[]) => unknown) => fn,
}));

vi.mock('react-native-gesture-handler', () => {
  const make = (name: string) => {
    const callbacks: GestureCallbacks = {};
    gestures.set(name, callbacks);
    const chain = {
      enabled: () => chain,
      onStart: (fn: GestureCallbacks['start']) => { callbacks.start = fn; return chain; },
      onUpdate: (fn: GestureCallbacks['update']) => { callbacks.update = fn; return chain; },
      onFinalize: (fn: GestureCallbacks['finalize']) => { callbacks.finalize = fn; return chain; },
    };
    return chain;
  };
  return { Gesture: { Pan: () => make('Pan'), Pinch: () => make('Pinch'), Simultaneous: (...items: unknown[]) => items } };
});

function mount() {
  const cropX = { current: { value: 10 } };
  const cropY = { current: { value: 20 } };
  const cropW = { current: { value: 80 } };
  const cropH = { current: { value: 60 } };
  const zoom = { current: { value: 1 } };
  const panX = { current: { value: 0 } };
  const panY = { current: { value: 0 } };
  const beginUndo = vi.fn();
  const commitUndo = vi.fn();
  const setCropRect = vi.fn();
  let active!: { value: number };
  function Harness() {
    const result = useCropGestures({
      cropXSV: cropX.current as never,
      cropYSV: cropY.current as never,
      cropWSV: cropW.current as never,
      cropHSV: cropH.current as never,
      imageZoomSV: zoom.current as never,
      imagePanXSV: panX.current as never,
      imagePanYSV: panY.current as never,
      imageSize: { width: 100, height: 80 },
      displayW: 100,
      displayH: 80,
      straighten: 0,
      spring: { tap: {} } as never,
      setCropRect,
      beginUndoTransaction: beginUndo,
      commitUndoTransaction: commitUndo,
    });
    active = result.isGestureActive as never;
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return { beginUndo, commitUndo, setCropRect, active, unmount: () => act(() => renderer.unmount()) };
}

describe('useCropGestures undo transactions', () => {
  beforeEach(() => gestures.clear());

  it('keeps simultaneous pan and pinch in one undo transaction', () => {
    const editor = mount();
    act(() => {
      gestures.get('Pan')!.start!();
      gestures.get('Pinch')!.start!();
    });
    expect(editor.beginUndo).toHaveBeenCalledTimes(1);

    act(() => {
      gestures.get('Pan')!.update!({ translationX: 10, translationY: 5, scale: 1 });
      gestures.get('Pinch')!.update!({ translationX: 0, translationY: 0, scale: 2 });
      gestures.get('Pan')!.finalize!();
    });
    expect(editor.commitUndo).not.toHaveBeenCalled();
    expect(editor.active.value).toBe(1);
    act(() => gestures.get('Pinch')!.finalize!());
    expect(editor.commitUndo).toHaveBeenCalledTimes(1);
    expect(editor.active.value).toBe(0);
    editor.unmount();
  });

  it('closes the undo transaction and clears active state when pan is cancelled', () => {
    const editor = mount();
    act(() => gestures.get('Pan')!.start!());
    expect(editor.active.value).toBe(1);
    act(() => gestures.get('Pan')!.finalize!());
    expect(editor.active.value).toBe(0);
    expect(editor.commitUndo).toHaveBeenCalledTimes(1);
    editor.unmount();
  });

  it('does not close an active pinch when pan fails before starting', () => {
    const editor = mount();
    act(() => gestures.get('Pinch')!.start!());
    act(() => gestures.get('Pan')!.finalize!());
    expect(editor.commitUndo).not.toHaveBeenCalled();
    expect(editor.active.value).toBe(1);
    act(() => gestures.get('Pinch')!.finalize!());
    expect(editor.commitUndo).toHaveBeenCalledTimes(1);
    editor.unmount();
  });
});
