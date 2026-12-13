import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedValue } from 'react-native-reanimated';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import { useLayerGestures, type LayerGestureParams } from './useLayerGestures';
import type { LayerTransformValues } from './layerManipulation';
import type { LayerTrashTarget } from './layerGeometry';
import { SelectionHandles } from './SelectionHandles';

type Event = { translationX: number; translationY: number; scale: number; rotation: number; numberOfPointers?: number };
type Callbacks = { start?: () => void; update?: (event: Event) => void; finish?: (event: object, success: boolean) => void; end?: (event: object, success: boolean) => void };
const mock = vi.hoisted(() => ({ handlers: new Map<string, Callbacks>(), pans: 0, deferred: false, queue: [] as Array<() => void> }));

vi.mock('react-native', () => ({ View: 'View', StyleSheet: { absoluteFill: {} },
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default },
  I18nManager: { isRTL: false, forceRTL: () => {} } }));
// Importing i18n runs its module-level initI18n(), so t() resolves real English.
import '../../../i18n/i18n';
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ selection: () => {} }) }));
vi.mock('../../../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ duration: { touch: 0, pressRelease: 0 } }) }));

vi.mock('react-native-gesture-handler', () => {
  const make = (name: string) => {
    const callbacks: Callbacks = {};
    mock.handlers.set(name, callbacks);
    if (name === 'Pan') mock.handlers.set(`Pan${mock.pans++}`, callbacks);
    const chain = {
      enabled: () => chain, minDistance: () => chain, minDuration: () => chain, maxDelay: () => chain,
      blocksExternalGesture: () => chain, requireExternalGestureToFail: () => chain,
      simultaneousWithExternalGesture: () => chain,
      numberOfTaps: () => { mock.handlers.set('DoubleTap', callbacks); return chain; },
      onStart: (fn: Callbacks['start']) => { callbacks.start = fn; return chain; },
      onUpdate: (fn: Callbacks['update']) => { callbacks.update = fn; return chain; },
      onFinalize: (fn: Callbacks['finish']) => { callbacks.finish = fn; return chain; },
      onEnd: (fn: Callbacks['end']) => { callbacks.end = fn; return chain; },
    };
    return chain;
  };
  return { GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    Gesture: { Pan: () => make('Pan'), Pinch: () => make('Pinch'), Rotation: () => make('Rotation'),
    Tap: () => make('Tap'), LongPress: () => make('LongPress'), Race: (...gestures: unknown[]) => gestures,
    Simultaneous: (...gestures: unknown[]) => gestures, Exclusive: (...gestures: unknown[]) => gestures } };
});
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView' },
  useAnimatedStyle: (fn: () => unknown) => fn(),
  Easing: { ease: (value: number) => value, cubic: (value: number) => value, quad: (value: number) => value,
    in: (fn: unknown) => fn, out: (fn: unknown) => fn, inOut: (fn: unknown) => fn },
  useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
  withSpring: (value: number) => value,
  withTiming: (value: number) => value,
  runOnUI: (fn: (...args: unknown[]) => unknown) => fn,
  runOnJS: (fn: (...args: unknown[]) => unknown) => (...args: unknown[]) => {
    if (mock.deferred) mock.queue.push(() => fn(...args)); else fn(...args);
  },
}));

const shared = <T,>(value: T) => ({ value }) as SharedValue<T>;
/**
 * Overrides are the fields every layer variant shares. A partial of the union
 * would spread into a union of layer objects — `type: 'text' | 'media'` on each
 * member — which no single variant of `CreatorLayer` accepts.
 */
type LayerOverrides = Partial<Omit<LayerGestureParams['layer'], 'type' | 'payload'>>;

function mount(group = false, uiRegistry = false, handles = false, layerOverrides: LayerOverrides = {}) {
  let handlesVisible = handles;
  const change = vi.fn(); const remove = vi.fn(); const manipulation = vi.fn(); const groupCommit = vi.fn();
  // `baseLayer` returns the fields every variant shares, so the assembled layer
  // is named as the variant this suite exercises instead of being inferred.
  const layer: Extract<LayerGestureParams['layer'], { type: 'text' }> = { ...baseLayer('layer', 0), type: 'text' as const, width: 0.2, height: 0.2,
    payload: { text: 'Edit', textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 },
    ...layerOverrides };
  const params: LayerGestureParams = {
    layer,
    siblingLayers: [], mode: 'edit', canvasWidth: 100, canvasHeight: 100,
    translateX: shared(layer.x * 100), translateY: shared(layer.y * 100), scaleSV: shared(layer.scale), rotationSV: shared(layer.rotation),
    startX: shared(0), startY: shared(0), startScale: shared(layer.scale), startRotation: shared(layer.rotation),
    liftSV: shared(0), didSnap: shared(0), lastBadgeSV: shared(-1),
    manipulationActiveSV: shared(0), trashTargetSV: shared<LayerTrashTarget | null>(null), setShowGuides: vi.fn(), onGuidesChange: vi.fn(),
    onTransformChange: change, onDelete: remove, onManipulationChange: manipulation,
    onPress: vi.fn(), onDoubleTap: vi.fn(), onLongPress: vi.fn(),
    haptic: { light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() } as unknown as LayerGestureParams['haptic'],
    isMultiSelectActive: group,
  };
  if (group) {
    params.multiDrag = { dx: shared(0), dy: shared(0), active: shared(0), owner: shared(''), epoch: shared(0) };
    params.layerPosSVs = { current: { layer: { x: params.translateX, y: params.translateY },
      peer: { x: shared(30), y: shared(30), scale: 1, rotation: 0, pending: shared<LayerTransformValues | null>(null) } } };
    params.onMultiDragStart = vi.fn(); params.onMultiDragCommit = groupCommit;
  }
  const handleScale = shared(1);
  function Harness() {
    const controller = useLayerGestures(params);
    return handlesVisible ? <SelectionHandles handleScaleSV={handleScale} colors={{ brand: '#ffffff', warningText: '#ff0000', scrimTextPrimary: '#ffffff' }}
      layerLocked={false} scaleSV={params.scaleSV} rotationSV={params.rotationSV} layerWidth={20} layerHeight={20}
      session={controller.session} beginManipulation={controller.beginManipulation} finishManipulation={controller.finishManipulation} /> : null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Harness />); });
  if (uiRegistry && params.multiDrag && params.layerPosSVs) {
    for (const entry of Object.values(params.layerPosSVs.current)) {
      entry.width = 0.2; entry.height = 0.2;
    }
    params.multiDrag.registry = shared(params.layerPosSVs.current);
    act(() => tree.update(<Harness />));
  }
  const events = new Map<string, Event>();
  const start = (name: string) => act(() => mock.handlers.get(name)!.start!());
  const update = (name: string, values: Partial<Event>) => act(() => {
    const event = { translationX: 0, translationY: 0, scale: 1, rotation: 0, ...values };
    events.set(name, event); mock.handlers.get(name)!.update!(event);
  });
  const finish = (name: string, success = true, release: Partial<Event> = {}) => act(() => {
    const callbacks = mock.handlers.get(name)!;
    const event = { translationX: 0, translationY: 0, scale: 1, rotation: 0, ...events.get(name), ...release };
    callbacks.end?.(event, success); callbacks.finish!(event, success);
  });
  const adjust = (label: string, action: string) => act(() => {
    tree.root.findByProps({ accessibilityLabel: label }).props.onAccessibilityAction({ nativeEvent: { actionName: action } });
  });
  const hideHandles = () => act(() => { handlesVisible = false; tree.update(<Harness />); });
  return { params, change, remove, manipulation, groupCommit, start, update, finish, adjust, hideHandles, unmount: () => act(() => tree.unmount()) };
}

beforeEach(() => { mock.handlers.clear(); mock.pans = 0; mock.deferred = false; mock.queue.length = 0; });

describe('layer manipulation transactions', () => {
  it('rolls an active handle back when deselection removes its controls without unmounting the layer', () => {
    const editor = mount(false, false, true);
    editor.start('Pan4'); editor.update('Pan4', { translationX: 10, translationY: 10 });
    editor.hideHandles();
    expect(editor.params.scaleSV.value).toBe(1); expect(editor.change).not.toHaveBeenCalled();
    expect(editor.params.manipulationActiveSV!.value).toBe(0);
    expect(editor.manipulation).toHaveBeenLastCalledWith(false);
    editor.start('Pan0'); editor.update('Pan0', { translationX: 10 }); editor.finish('Pan0');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.6, y: 0.5 });
    editor.unmount();
  });

  it('freezes each handle completion before a newer resize changes the shared values', () => {
    const editor = mount(false, false, true); mock.deferred = true;
    editor.start('Pan4'); editor.update('Pan4', { translationX: 10, translationY: 10 }); editor.finish('Pan4');
    editor.start('Pan4'); editor.update('Pan4', { translationX: 10, translationY: 10 }); editor.finish('Pan4');
    expect(editor.params.scaleSV.value).toBe(3); expect(editor.change).not.toHaveBeenCalled();
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.change.mock.calls.map(call => call[1])).toEqual([{ scale: 2, rotation: 0 }, { scale: 3, rotation: 0 }]);
    editor.unmount();
  });

  it('holds a live twist on the right angle it passes near, ticking once on entry', () => {
    const editor = mount();
    const rad = (deg: number) => deg * Math.PI / 180;
    editor.start('Rotation');
    editor.update('Rotation', { rotation: rad(88) });
    expect(editor.params.rotationSV.value).toBe(90);
    editor.update('Rotation', { rotation: rad(91) });
    expect(editor.params.rotationSV.value).toBe(90);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(1);
    editor.update('Rotation', { rotation: rad(100) });
    expect(editor.params.rotationSV.value).toBeCloseTo(100);
    editor.finish('Rotation');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 1, rotation: expect.closeTo(100, 5) });
    editor.unmount();
  });

  it('persists screen-reader resize and rotation actions and ignores them while a gesture owns the layer', () => {
    const editor = mount(false, false, true);
    editor.adjust('Resize handle, top left', 'increment');
    expect(editor.change).toHaveBeenLastCalledWith('layer', { scale: 1.1, rotation: 0 });
    editor.adjust('Rotation handle', 'decrement');
    expect(editor.change).toHaveBeenLastCalledWith('layer', { scale: 1.1, rotation: 345 });
    editor.start('Pan4');
    editor.adjust('Rotation handle', 'increment');
    editor.adjust('Resize handle, bottom right', 'increment');
    expect(editor.change).toHaveBeenCalledTimes(2); expect(editor.params.rotationSV.value).toBe(345);
    editor.finish('Pan4', false); editor.unmount();
  });

  it('commits a corner resize through the document transaction and rolls a canceled resize back', () => {
    const editor = mount(false, false, true);
    editor.start('Pan4'); editor.update('Pan4', { translationX: 10, translationY: 10 }); editor.finish('Pan4');
    expect(editor.params.scaleSV.value).toBe(2);
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 2, rotation: 0 });
    expect(editor.manipulation.mock.calls).toEqual([[true], [false]]);
    editor.start('Pan1'); editor.update('Pan1', { translationX: -10, translationY: -10 });
    expect(editor.params.scaleSV.value).toBe(3);
    editor.finish('Pan1', false);
    expect(editor.params.scaleSV.value).toBe(2); expect(editor.change).toHaveBeenCalledTimes(1);
    expect(editor.params.haptic.light).toHaveBeenCalledTimes(1);
    editor.unmount();
  });

  it('ignores failed-before-active handles and competing touches without ending the active resize', () => {
    const editor = mount(false, false, true);
    editor.finish('Pan1', false);
    expect(editor.change).not.toHaveBeenCalled(); expect(editor.manipulation).not.toHaveBeenCalled();
    editor.start('Pan4'); editor.update('Pan4', { translationX: 5, translationY: 5 });
    editor.start('Pan1'); editor.update('Pan1', { translationX: -60, translationY: -60 }); editor.finish('Pan1', false);
    editor.start('Pinch'); editor.update('Pinch', { scale: 4 }); editor.finish('Pinch', false);
    editor.start('Pan0'); editor.update('Pan0', { translationX: 60 }); editor.finish('Pan0', false);
    expect(editor.params.scaleSV.value).toBe(1.5); expect(editor.params.translateX.value).toBe(50);
    expect(editor.params.manipulationActiveSV!.value).toBe(1);
    editor.finish('Pan4');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 1.5, rotation: 0 });
    editor.unmount();
  });

  it('rejects a handle while a body gesture owns the layer', () => {
    const editor = mount(false, false, true);
    editor.start('Pan0'); editor.update('Pan0', { translationX: 10 });
    editor.start('Pan4'); editor.update('Pan4', { translationX: 100, translationY: 100 }); editor.finish('Pan4', false);
    expect(editor.params.scaleSV.value).toBe(1); expect(editor.params.manipulationActiveSV!.value).toBe(1);
    editor.finish('Pan0');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.6, y: 0.5 });
    editor.unmount();
  });

  it('snaps successful rotation handles and restores canceled rotations', () => {
    // Arc mapping: the handle sits 16px above a 20px-tall layer → radius
    // 26 to the centre, so 28px of travel sweeps atan2(28,26) ≈ 47°,
    // which snaps to 45° on commit (was 30° under the old 1°/px map).
    const editor = mount(false, false, true);
    editor.start('Pan5'); editor.update('Pan5', { translationX: 28 }); editor.finish('Pan5');
    expect(editor.params.rotationSV.value).toBe(45);
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 1, rotation: 45 });
    editor.start('Pan5'); editor.update('Pan5', { translationX: 60 }); editor.finish('Pan5', false);
    expect(editor.params.rotationSV.value).toBe(45); expect(editor.change).toHaveBeenCalledTimes(1);
    editor.unmount();
  });

  it('drops no-op and invalid handle edits and rolls active resize back on unmount', () => {
    const editor = mount(false, false, true);
    editor.start('Pan4'); editor.finish('Pan4');
    editor.start('Pan4'); editor.update('Pan4', { translationX: Number.NaN }); editor.finish('Pan4');
    expect(editor.params.scaleSV.value).toBe(1); expect(editor.change).not.toHaveBeenCalled();
    editor.start('Pan4'); editor.update('Pan4', { translationX: 10, translationY: 10 }); editor.unmount();
    expect(editor.params.scaleSV.value).toBe(1); expect(editor.params.manipulationActiveSV!.value).toBe(0);
    expect(editor.change).not.toHaveBeenCalled();
  });

  it('commits overlapping pan, pinch and rotation once, when the last recognizer finishes', () => {
    const editor = mount();
    editor.start('Pan'); editor.start('Pinch'); editor.start('Rotation');
    editor.update('Pan', { translationX: 20, translationY: 10 });
    editor.update('Pinch', { scale: 2 }); editor.update('Rotation', { rotation: Math.PI / 6 });
    editor.finish('Pan'); editor.finish('Pinch');
    expect(editor.change).not.toHaveBeenCalled();
    expect(editor.params.manipulationActiveSV!.value).toBe(1);
    editor.finish('Rotation');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.7, y: 0.6, scale: 2, rotation: 30 });
    expect(editor.params.manipulationActiveSV!.value).toBe(0);
    expect(editor.manipulation.mock.calls).toEqual([[true], [false]]);
    editor.unmount();
  });

  it('rolls the whole manipulation back when one participant is cancelled and never deletes over trash', () => {
    const editor = mount();
    editor.start('Pan'); editor.update('Pan', { translationY: 15 });
    expect(editor.params.trashTargetSV?.value).toEqual({ layerId: 'layer', armed: true });
    editor.start('Pinch'); editor.update('Pinch', { scale: 2 });
    expect(editor.params.trashTargetSV?.value).toBeNull();
    editor.finish('Pan', false);
    expect([editor.params.translateX.value, editor.params.translateY.value, editor.params.scaleSV.value]).toEqual([50, 50, 1]);
    editor.update('Pinch', { scale: 3 }); editor.finish('Pinch');
    expect(editor.params.scaleSV.value).toBe(1);
    expect(editor.remove).not.toHaveBeenCalled(); expect(editor.change).not.toHaveBeenCalled();
    expect(editor.params.trashTargetSV?.value).toBeNull();
    editor.unmount();
  });

  it('ignores a recognizer that fails before activation and deletes only a successful released drag', () => {
    const editor = mount();
    editor.start('Pan');
    expect(editor.params.trashTargetSV?.value).toEqual({ layerId: 'layer', armed: false });
    editor.update('Pan', { translationY: 15 });
    editor.update('Pan', { translationY: 16 });
    expect(editor.params.haptic.medium).toHaveBeenCalledTimes(1);
    editor.finish('Pinch', false);
    expect(editor.params.manipulationActiveSV!.value).toBe(1);
    editor.finish('Pan');
    expect(editor.remove).toHaveBeenCalledExactlyOnceWith('layer'); expect(editor.change).not.toHaveBeenCalled();
    expect(editor.params.trashTargetSV?.value).toBeNull();
    editor.unmount();
  });

  it('keeps the layer when the finger leaves trash on the release frame', () => {
    const editor = mount();
    editor.start('Pan'); editor.update('Pan', { translationY: 15 });
    expect(editor.params.trashTargetSV?.value?.armed).toBe(true);
    editor.finish('Pan', true, { translationX: 48 });
    expect(editor.remove).not.toHaveBeenCalled();
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.9, y: 0.65 });
    editor.unmount();
  });

  it.each([{ translationY: 44 }, { translationX: -27, translationY: 7 }])('keeps a layer dropped outside the visible pill at %o', (point) => {
    const editor = mount();
    editor.start('Pan'); editor.update('Pan', point);
    expect(editor.params.trashTargetSV?.value?.armed).toBe(false);
    editor.finish('Pan');
    expect(editor.remove).not.toHaveBeenCalled();
    expect(editor.change).toHaveBeenCalledTimes(1);
    editor.unmount();
  });

  it('withdraws the target for the rest of a drag when a second finger joins', () => {
    const editor = mount();
    editor.start('Pan'); editor.update('Pan', { translationY: 15, numberOfPointers: 1 });
    expect(editor.params.trashTargetSV?.value?.armed).toBe(true);
    editor.update('Pan', { translationY: 15, numberOfPointers: 2 });
    editor.update('Pan', { translationY: 15, numberOfPointers: 1 });
    expect(editor.params.trashTargetSV?.value).toBeNull();
    editor.finish('Pan');
    expect(editor.remove).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('resets cancelled rotation and prevents cancelled tap actions', () => {
    const editor = mount(); editor.start('Rotation'); editor.update('Rotation', { rotation: Math.PI / 2 });
    editor.finish('Rotation', false);
    expect(editor.params.rotationSV.value).toBe(0); expect(editor.change).not.toHaveBeenCalled();
    act(() => mock.handlers.get('DoubleTap')!.end!({}, false));
    act(() => mock.handlers.get('LongPress')!.end!({}, false));
    expect(editor.params.onDoubleTap).not.toHaveBeenCalled(); expect(editor.params.onLongPress).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('rejects invalid transform values and does not add a no-op history action', () => {
    const editor = mount(); editor.start('Pinch'); editor.finish('Pinch');
    expect(editor.change).not.toHaveBeenCalled();
    editor.start('Pinch'); editor.update('Pinch', { scale: Number.NaN }); editor.finish('Pinch');
    expect(editor.change).not.toHaveBeenCalled(); expect(editor.params.scaleSV.value).toBe(1);
    editor.unmount();
  });

  it('combines group movement and owner transforms in one batch and snaps UI peers to committed positions', () => {
    const editor = mount(true);
    editor.groupCommit.mockReturnValue([{ id: 'layer', x: 0.7, y: 0.6 }, { id: 'peer', x: 0.5, y: 0.4 }]);
    editor.start('Pan'); editor.start('Pinch');
    editor.update('Pan', { translationX: 20, translationY: 10 }); editor.update('Pinch', { scale: 1.5 });
    editor.finish('Pan'); expect(editor.groupCommit).not.toHaveBeenCalled(); editor.finish('Pinch');
    expect(editor.groupCommit).toHaveBeenCalledExactlyOnceWith(0.2, 0.1, { id: 'layer', scale: 1.5, rotation: 0 }, undefined);
    expect(editor.change).not.toHaveBeenCalled();
    expect(editor.params.layerPosSVs!.current.peer.x.value).toBe(50);
    expect(editor.params.layerPosSVs!.current.peer.pending!.value).toEqual({ x: 50, y: 40, scale: 1, rotation: 0 });
    expect(editor.params.multiDrag!.active.value).toBe(0);
    editor.unmount();
  });

  it('freezes successive group drags on the UI thread before JavaScript receives either completion', () => {
    const editor = mount(true, true); mock.deferred = true;
    editor.start('Pan'); editor.update('Pan', { translationX: 20 }); editor.finish('Pan');
    expect(editor.params.multiDrag!.active.value).toBe(0);
    expect(editor.params.layerPosSVs!.current.peer.x.value).toBe(50);
    expect(editor.groupCommit).not.toHaveBeenCalled();
    editor.start('Pan'); editor.update('Pan', { translationX: 10 }); editor.finish('Pan');
    expect(editor.params.translateX.value).toBe(80);
    expect(editor.params.layerPosSVs!.current.peer.x.value).toBe(60);
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.groupCommit.mock.calls.map(call => call[3])).toEqual([
      [{ id: 'layer', x: 0.7, y: 0.5 }, { id: 'peer', x: 0.5, y: 0.3 }],
      [{ id: 'layer', x: 0.8, y: 0.5 }, { id: 'peer', x: 0.6, y: 0.3 }],
    ]);
    expect(editor.params.translateX.value).toBe(80);
    editor.unmount();
  });

  it('releases a cancelled group preview without moving peers or clearing a newer owner', () => {
    const editor = mount(true); editor.start('Pan'); editor.update('Pan', { translationX: 20 });
    editor.finish('Pan', false);
    expect(editor.params.layerPosSVs!.current.peer.x.value).toBe(30);
    expect(editor.params.multiDrag!.active.value).toBe(0); expect(editor.groupCommit).not.toHaveBeenCalled();
    editor.start('Pan');
    editor.params.multiDrag!.epoch.value += 1; editor.params.multiDrag!.owner.value = 'new-owner';
    editor.finish('Pan', false);
    expect(editor.params.multiDrag!.owner.value).toBe('new-owner'); expect(editor.params.multiDrag!.active.value).toBe(1);
    editor.unmount();
  });

  it('rolls back active work on unmount and drops queued document/deletion writes', () => {
    const editor = mount(); mock.deferred = true;
    editor.start('Pan'); editor.update('Pan', { translationY: 44 }); editor.finish('Pan'); editor.unmount();
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.remove).not.toHaveBeenCalled(); expect(editor.change).not.toHaveBeenCalled();
    const active = mount(true); active.start('Pan'); active.update('Pan', { translationX: 20 }); active.unmount();
    expect(active.params.translateX.value).toBe(50); expect(active.params.multiDrag!.active.value).toBe(0);
    expect(active.params.manipulationActiveSV!.value).toBe(0);
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(active.manipulation).not.toHaveBeenCalledWith(true);
  });

  it('keeps edit controls busy until the document handoff and does not end a newer gesture from an old completion', () => {
    const editor = mount(); editor.start('Pan'); editor.update('Pan', { translationX: 10 });
    mock.deferred = true; editor.finish('Pan');
    expect(editor.change).not.toHaveBeenCalled(); expect(editor.manipulation).toHaveBeenLastCalledWith(true);
    editor.start('Pan'); editor.update('Pan', { translationX: 20 });
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.6, y: 0.5 });
    expect(editor.manipulation).toHaveBeenLastCalledWith(true);
    editor.finish('Pan');
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.change).toHaveBeenLastCalledWith('layer', { x: 0.8, y: 0.5 });
    expect(editor.manipulation).toHaveBeenLastCalledWith(false);
    expect(editor.change.mock.invocationCallOrder.at(-1)!).toBeLessThan(editor.manipulation.mock.invocationCallOrder.at(-1)!);
    editor.unmount();
  });

  it('holds a snapped drag on its guide until the finger clears the exit band, ticking once per capture', () => {
    const editor = mount();
    editor.start('Pan');
    editor.update('Pan', { translationX: 3, translationY: -40 });
    expect(editor.params.translateX.value).toBe(50);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(1);
    // Six pixels past the capture band is still inside the exit band:
    // the guide holds and the haptic cannot flicker.
    editor.update('Pan', { translationX: 6, translationY: -40 });
    expect(editor.params.translateX.value).toBe(50);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(1);
    editor.update('Pan', { translationX: 9, translationY: -40 });
    expect(editor.params.translateX.value).toBe(59);
    editor.update('Pan', { translationX: 2, translationY: -40 });
    expect(editor.params.translateX.value).toBe(50);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(2);
    editor.update('Pan', { translationX: 9, translationY: -40 });
    editor.finish('Pan');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { x: 0.59, y: 0.1 });
    editor.unmount();
  });

  it('ticks once per minor rotation detent and releases past the exit band', () => {
    const editor = mount();
    const rad = (deg: number) => deg * Math.PI / 180;
    editor.start('Rotation');
    editor.update('Rotation', { rotation: rad(46) });
    expect(editor.params.rotationSV.value).toBe(45);
    editor.update('Rotation', { rotation: rad(50) });
    expect(editor.params.rotationSV.value).toBe(45);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(1);
    editor.update('Rotation', { rotation: rad(52) });
    expect(editor.params.rotationSV.value).toBeCloseTo(52);
    editor.update('Rotation', { rotation: rad(58) });
    expect(editor.params.rotationSV.value).toBe(60);
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(2);
    editor.finish('Rotation');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 1, rotation: 60 });
    editor.unmount();
  });

  it('damps pinch overshoot past the scale bound and commits the clamped value', () => {
    const editor = mount();
    editor.start('Pinch');
    editor.update('Pinch', { scale: 8 });
    expect(editor.params.scaleSV.value).toBeCloseTo(5.75);
    editor.update('Pinch', { scale: 6 });
    expect(editor.params.scaleSV.value).toBeCloseTo(5.35);
    editor.finish('Pinch');
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 5, rotation: 0 });
    editor.unmount();
  });

  it('snaps a release near the original 100% target only at the end', () => {
    const editor = mount(false, false, false, { scale: 1.2 });
    editor.start('Pinch');
    editor.update('Pinch', { scale: 1.03 / 1.2 });
    expect(editor.params.scaleSV.value).toBeCloseTo(1.03);
    expect(editor.change).not.toHaveBeenCalled();
    editor.finish('Pinch');
    expect(editor.params.scaleSV.value).toBe(1);
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 1, rotation: 0 });
    editor.unmount();
  });

  it('snaps a release near fit-to-frame to the named fit target', () => {
    const editor = mount();
    editor.start('Pinch');
    editor.update('Pinch', { scale: 4.97 });
    expect(editor.params.scaleSV.value).toBe(4.97);
    expect(editor.change).not.toHaveBeenCalled();
    mock.deferred = true;
    editor.finish('Pinch');
    expect(editor.params.scaleSV.value).toBe(5);
    expect(editor.change).not.toHaveBeenCalled();
    act(() => { mock.queue.splice(0).forEach(task => task()); });
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 5, rotation: 0 });
    expect(editor.params.haptic.selection).toHaveBeenCalledTimes(1);
    editor.unmount();
  });

  it('leaves a release midway between scale targets at the released value', () => {
    const editor = mount();
    editor.start('Pinch'); editor.update('Pinch', { scale: 2.75 }); editor.finish('Pinch');
    expect(editor.params.scaleSV.value).toBe(2.75);
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 2.75, rotation: 0 });
    expect(editor.params.haptic.selection).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('does not snap while a second pointer is still down at pinch finalization', () => {
    const editor = mount();
    editor.start('Pinch'); editor.update('Pinch', { scale: 4.97, numberOfPointers: 2 }); editor.finish('Pinch');
    expect(editor.params.scaleSV.value).toBe(4.97);
    expect(editor.change).toHaveBeenCalledExactlyOnceWith('layer', { scale: 4.97, rotation: 0 });
    expect(editor.params.haptic.selection).not.toHaveBeenCalled();
    editor.unmount();
  });
});
