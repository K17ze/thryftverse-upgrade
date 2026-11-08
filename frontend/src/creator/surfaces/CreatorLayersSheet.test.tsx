import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { GestureDetector } from 'react-native-gesture-handler';
import type { useCreator } from '../studio/CreatorContext';
import { createEmptyDocument, getVisibleLayersSorted, validateDocument, type CreatorLayer } from '../core/projectStore/composition';
import { baseLayer } from '../core/projectStore/composition/baseLayer';
import { useHistoryStack } from '../core/projectStore/useHistoryStack';
import { useLayerOps } from '../studio/context/useLayerOps';
import { CreatorLayersSheet } from './CreatorLayersSheet';
import { LayerRow } from './layersSheet/LayerRow';
import { SwipeableRow } from '../../components/SwipeableRow';
import { StyleSheet } from 'react-native';
import { LayerFloatingMenu } from './LayerFloatingMenu';

const context = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof useCreator> }));
const frames = vi.hoisted(() => ({ callbacks: new Set<(frame: { timeSincePreviousFrame: number }) => void>(), scroll: vi.fn() }));
vi.mock('../studio/CreatorContext', () => ({ useCreator: () => context.current }));
vi.mock('../../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../hooks/useHaptic', () => {
  const haptic = { selection: vi.fn(), light: vi.fn(), medium: vi.fn(), warning: vi.fn() };
  return { useHaptic: () => haptic };
});
vi.mock('../shared/creatorAnalytics', () => ({ CreatorAnalytics: {
  layerAdd: vi.fn(), layerTransform: vi.fn(), layerRemove: vi.fn(), layerDuplicate: vi.fn(), layerReorder: vi.fn(),
} }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView', ScrollView: 'AnimatedScrollView' },
  useAnimatedRef: () => React.useRef(null),
  useAnimatedScrollHandler: (fn: unknown) => fn,
  scrollTo: frames.scroll,
  useFrameCallback: (fn: (frame: { timeSincePreviousFrame: number }) => void) => {
    const latest = React.useRef(fn);
    const state = React.useRef({ active: false, setActive: (active: boolean) => { state.current.active = active; } });
    latest.current = fn;
    React.useEffect(() => {
      const callback = (frame: { timeSincePreviousFrame: number }) => { if (state.current.active) latest.current(frame); };
      frames.callbacks.add(callback);
      return () => { frames.callbacks.delete(callback); };
    }, []);
    return state.current;
  },
  useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (value: unknown) => value, withSpring: (value: unknown) => value,
  runOnJS: (fn: unknown) => fn,
  Easing: { ease: (v: number) => v, cubic: (v: number) => v, quad: (v: number) => v,
    in: (fn: unknown) => fn, out: (fn: unknown) => fn, inOut: (fn: unknown) => fn, bezier: () => (v: number) => v },
}));
vi.mock('../shared/CreatorAnimations', async () => {
  const actual = await vi.importActual<typeof import('../shared/CreatorAnimations')>('../shared/CreatorAnimations');
  return { ...actual, SheetContainer: ({ children }: { children: React.ReactNode }) => children };
});

function mount() {
  const initial = createEmptyDocument('look');
  initial.pages[0].layers = ['a', 'b', 'c'].map((id, index): CreatorLayer => ({
    ...baseLayer(id, index), type: 'text',
    payload: { text: id, textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 },
  }));
  initial.pages.push({ ...initial.pages[0], id: 'other-page', layers: [] });
  let current!: { document: typeof initial; layers: ReturnType<typeof useLayerOps>; history: ReturnType<typeof useHistoryStack>;
    undo: () => void; redo: () => void; setPage: (index: number) => void; setVisible: (visible: boolean) => void };
  function Editor() {
    const [document, setDocumentState] = React.useState(initial);
    const [activePageIndex, setPage] = React.useState(0);
    const [selectedLayerId, setSelectedLayerId] = React.useState<string | null>(null);
    const [visible, setVisible] = React.useState(true);
    const [, setIsDirty] = React.useState(false);
    const history = useHistoryStack(initial);
    const layers = useLayerOps({ document, activePageIndex, setDocumentState, setSelectedLayerId,
      setIsDirty, pushHistory: history.push, notePreview: history.notePreview });
    context.current = { document, activePageIndex, selectedLayerId, selectLayer: setSelectedLayerId,
      ...layers } as ReturnType<typeof useCreator>;
    current = { document, layers, history, setPage, setVisible,
      undo: () => { const restored = history.undo(); if (restored) setDocumentState(restored.document); },
      redo: () => { const restored = history.redo(); if (restored) setDocumentState(restored.document); } };
    return <CreatorLayersSheet visible={visible} onClose={() => setVisible(false)} />;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Editor />); });
  const row = (id: string) => tree.root.findAllByType(LayerRow).find(item => item.props.layer.id === id)!;
  const layout = () => act(() => {
    // Deliberately unequal heights: large text must not be reduced to a fixed row stride.
    let y = 0;
    tree.root.findAllByType(LayerRow).forEach((item, index) => {
      const height = [76, 108, 84][index];
      item.findAll(node => typeof node.type === 'string' && typeof node.props.onLayout === 'function')[0]
        .props.onLayout({ nativeEvent: { layout: { y, height } } });
      y += height;
    });
  });
  const gesture = (id: string) => row(id).findByType(GestureDetector).props.gesture.handler() as {
    enabled: boolean; onStart: () => void; onUpdate: (event: { translationY: number }) => void;
    onEnd: (event: object, success: boolean) => void; onFinalize: () => void;
  };
  const order = () => getVisibleLayersSorted(current.document.pages[0]).map(layer => layer.id);
  return { read: () => current, tree, row, layout, gesture, order, unmount: () => act(() => tree.unmount()) };
}

describe('layer panel editing transactions', () => {
  it('scrolls upward from an existing offset and stops immediately when the sheet closes', () => {
    const editor = mount();
    editor.layout();
    const scroll = editor.tree.root.find(node => String(node.type) === 'AnimatedScrollView');
    act(() => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 120 } } });
      scroll.props.onContentSizeChange(320, 268);
      scroll.props.onScroll({ contentOffset: { y: 148 } });
    });
    const drag = editor.gesture('a');
    act(() => { drag.onStart(); drag.onUpdate({ translationY: -90 }); });
    frames.scroll.mockClear();
    act(() => {
      for (let frame = 0; frame < 100; frame += 1) frames.callbacks.forEach(fn => fn({ timeSincePreviousFrame: 16 }));
    });
    expect(frames.scroll).toHaveBeenLastCalledWith(expect.anything(), 0, 0, false);
    expect(editor.row('a').props.stackDrag.value.toIndex).toBe(0);
    act(() => editor.read().setVisible(false));
    frames.scroll.mockClear();
    act(() => {
      frames.callbacks.forEach(fn => fn({ timeSincePreviousFrame: 16 }));
      drag.onEnd({}, true);
      drag.onFinalize();
    });
    expect(frames.scroll).not.toHaveBeenCalled();
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    expect(editor.read().history.canUndo).toBe(false);
    editor.unmount();
  });
  it('scrolls a held drag to off-screen rows, bounds the scroll, and commits one undo step', () => {
    const editor = mount();
    editor.layout();
    const scroll = editor.tree.root.find(node => String(node.type) === 'AnimatedScrollView');
    act(() => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 120 } } });
      scroll.props.onContentSizeChange(320, 268);
    });
    frames.scroll.mockClear();
    const drag = editor.gesture('c');
    act(() => { drag.onStart(); drag.onUpdate({ translationY: 90 }); });
    act(() => {
      for (let frame = 0; frame < 100; frame += 1) frames.callbacks.forEach(fn => fn({ timeSincePreviousFrame: 16 }));
    });
    expect(frames.scroll).toHaveBeenLastCalledWith(expect.anything(), 0, 148, false);
    expect(editor.row('c').props.stackDrag.value.toIndex).toBe(2);
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    act(() => { drag.onEnd({}, true); drag.onFinalize(); });
    expect(editor.order()).toEqual(['c', 'a', 'b']);
    frames.scroll.mockClear();
    act(() => frames.callbacks.forEach(fn => fn({ timeSincePreviousFrame: 16 })));
    expect(frames.scroll).not.toHaveBeenCalled();
    act(() => editor.read().undo());
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    expect(editor.read().history.canUndo).toBe(false);
    editor.unmount();
  });
  it('drags front to back using measured geometry, then undoes and redoes the entire move', () => {
    const editor = mount();
    editor.layout();
    const drag = editor.gesture('c');
    act(() => drag.onStart());
    act(() => drag.onUpdate({ translationY: 188 }));
    expect(editor.order()).toEqual(['a', 'b', 'c']); // Preview does not mutate the draft.
    expect(editor.row('b').props.stackDrag.value.toIndex).toBe(2);
    act(() => { drag.onEnd({}, true); drag.onFinalize(); });
    expect(editor.order()).toEqual(['c', 'a', 'b']);
    expect(validateDocument(JSON.parse(JSON.stringify(editor.read().document))).pages[0].layers.map(layer => [layer.id, layer.zIndex]))
      .toEqual([['c', 0], ['a', 1], ['b', 2]]);
    act(() => editor.read().undo());
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    expect(editor.read().history.canUndo).toBe(false);
    act(() => editor.read().redo());
    expect(editor.order()).toEqual(['c', 'a', 'b']);
    // A second gesture resolves the latest order, not first-render closures.
    editor.layout();
    const up = editor.gesture('c');
    act(() => up.onStart());
    act(() => up.onUpdate({ translationY: -188 }));
    act(() => { up.onEnd({}, true); up.onFinalize(); });
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    editor.unmount();
  });

  it.each(['cancel', 'close', 'page'] as const)('discards a drag after %s without creating history', change => {
    const editor = mount();
    editor.layout();
    const drag = editor.gesture('c');
    act(() => drag.onStart());
    act(() => drag.onUpdate({ translationY: 188 }));
    if (change === 'close') act(() => editor.read().setVisible(false));
    if (change === 'page') act(() => editor.read().setPage(1));
    act(() => { drag.onEnd({}, change !== 'cancel'); drag.onFinalize(); });
    expect(editor.order()).toEqual(['a', 'b', 'c']);
    expect(editor.read().history.canUndo).toBe(false);
    editor.unmount();
  });

  it('makes move actions reachable through the enclosing accessible row and respects locks and boundaries', () => {
    const editor = mount();
    const swipe = editor.row('c').findByType(SwipeableRow);
    const accessible = swipe.findAll(node => typeof node.type === 'string' && !!node.props.onAccessibilityAction)[0];
    expect(accessible.props.accessibilityActions.map((action: { name: string }) => action.name)).not.toContain('moveUp');
    act(() => accessible.props.onAccessibilityAction({ nativeEvent: { actionName: 'moveDown' } }));
    expect(editor.order()).toEqual(['a', 'c', 'b']);
    act(() => editor.read().layers.toggleLayerLock('c'));
    expect(editor.gesture('c').enabled).toBe(false);
    const before = editor.read().document;
    act(() => editor.read().layers.moveLayerInStack(before.pages[0].id, 'c', 0));
    act(() => editor.read().layers.reorderLayer('b', 'front'));
    expect(editor.read().document).toBe(before);
    expect(editor.row('c').findByType(SwipeableRow).props.extraAccessibilityActions.map((action: { name: string }) => action.name))
      .not.toEqual(expect.arrayContaining(['moveUp', 'moveDown']));
    editor.unmount();
  });

  it('does not expose selection activation while reordering layers', () => {
    const editor = mount();
    const firstRow = editor.row('c').findByType(SwipeableRow);
    act(() => firstRow.props.onLongPress());
    expect(context.current.selectedLayerId).toBe('c');
    const otherRow = editor.row('a').findByType(SwipeableRow);
    expect(otherRow.props.onPress).toBeUndefined();
    expect(otherRow.props.accessibilityHint).toBe('Use actions to move this layer.');
    const accessible = otherRow.findAll(node => typeof node.type === 'string' && !!node.props.onAccessibilityAction)[0];
    expect(accessible.props.accessibilityActions.map((action: { name: string }) => action.name)).not.toContain('activate');
    act(() => accessible.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
    expect(context.current.selectedLayerId).toBe('c');
    editor.unmount();
  });
});

describe('Floating layer actions', () => {
  it.each([0, 140, 280])('keeps every action inside a narrow workspace at anchor %s', (x) => {
    const press = vi.fn();
    const actions = Array.from({ length: 6 }, (_, i) => ({ id: String(i), icon: 'copy-outline' as const,
      label: `Action ${i}`, onPress: () => press(i), disabled: i === 5 }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<LayerFloatingMenu visible actions={actions}
      x={x} y={600} bounds={{ width: 280, height: 400 }} />); });
    const bar = tree.root.find(node => String(node.type) === 'AnimatedView');
    const layout = StyleSheet.flatten(bar.props.style);
    expect(layout.left).toBeGreaterThanOrEqual(0);
    expect(layout.left + layout.width).toBeLessThanOrEqual(280);
    expect(layout.top).toBeLessThan(400 - 88);
    const buttons = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    expect(buttons).toHaveLength(6);
    expect(buttons.every(button => button.props.hitSlop === undefined)).toBe(true);
    expect(buttons[5].props.accessibilityState.disabled).toBe(true);
    act(() => buttons[1].props.onPress());
    expect(press).toHaveBeenCalledWith(1);
    act(() => { tree.update(<LayerFloatingMenu visible={false} actions={actions}
      x={x} y={600} bounds={{ width: 280, height: 400 }} />); });
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });
});
