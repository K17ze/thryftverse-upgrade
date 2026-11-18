import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { SharedValue } from 'react-native-reanimated';
import { useLayerTransformSync } from './useLayerTransformSync';
import type { LayerManipulation, LayerTransformValues } from './layerManipulation';

const reaction = vi.hoisted(() => ({ run: null as (() => void) | null }));
vi.mock('react-native-reanimated', () => ({ withSpring: (value: number) => value, withTiming: (value: number) => value,
  Easing: {
    ease: () => 0, linear: () => 0, quad: () => 0, cubic: () => 0, poly: () => 0, bounce: () => 0,
    in: (e: unknown) => e, out: (e: unknown) => e, inOut: (e: unknown) => e, bezier: () => (t: number) => t,
    sin: () => 0, circle: () => 0, exp: () => 0, elastic: () => 0, back: () => 0,
  },
  useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
  useAnimatedReaction: (prepare: () => unknown, react: (value: unknown, previous: null) => void) => {
    React.useEffect(() => { reaction.run = () => react(prepare(), null); reaction.run(); return () => { reaction.run = null; }; });
  },
}));
const shared = <T,>(value: T) => ({ value }) as SharedValue<T>;

describe('document acknowledgement and canvas synchronization', () => {
  it('does not rewind newer UI work and resumes canonical undo synchronization after acknowledgement', () => {
    const initial = { x: 50, y: 50, scale: 1, rotation: 0 };
    const values = { x: shared(50), y: shared(50), scale: shared(1), rotation: shared(0) };
    const pending = shared<LayerTransformValues | null>(null);
    const session = shared<LayerManipulation>({ revision: 1, active: 0, participants: 0, cancelled: false, origin: initial });
    function Harness({ canonical }: { canonical: LayerTransformValues }) {
      useLayerTransformSync({ canonical, values, session, pending, reducedMotion: true, spring: undefined });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness canonical={initial} />); });
    pending.value = { ...initial, x: 70 };
    values.x.value = 80;
    session.value = { ...session.value, active: 1, revision: 2 };
    act(() => tree.update(<Harness canonical={{ ...initial, x: 70 }} />));
    expect(pending.value).toBeNull(); expect(values.x.value).toBe(80);
    pending.value = { ...initial, x: 90 };
    values.x.value = 90;
    session.value = { ...session.value, active: 0 };
    act(() => tree.update(<Harness canonical={{ ...initial, x: 80 }} />));
    expect(values.x.value).toBe(90); expect(pending.value?.x).toBe(90);
    act(() => tree.update(<Harness canonical={{ ...initial, x: 90.00000001 }} />));
    expect(pending.value).toBeNull(); expect(values.x.value).toBe(90);
    act(() => tree.update(<Harness canonical={initial} />));
    expect(values.x.value).toBe(50);
    act(() => tree.unmount());
  });

  it('does not double-apply a document group move while peers still follow the UI drag channel', () => {
    const initial = { x: 30, y: 30, scale: 1, rotation: 0 };
    const values = { x: shared(30), y: shared(30), scale: shared(1), rotation: shared(0) };
    const pending = shared<LayerTransformValues | null>(null);
    const session = shared<LayerManipulation>({ revision: 0, active: 0, participants: 0, cancelled: false, origin: initial });
    const groupActive = shared(1);
    function Harness({ canonical }: { canonical: LayerTransformValues }) {
      useLayerTransformSync({ canonical, values, session, pending, groupActive, isGroupMember: true, reducedMotion: false, spring: undefined });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness canonical={{ ...initial, x: 50 }} />); });
    expect(values.x.value).toBe(30);
    // The UI-thread group completion applies committed positions and releases the channel together.
    values.x.value = 50; groupActive.value = 0;
    act(() => tree.update(<Harness canonical={{ ...initial, x: 60 }} />));
    expect(values.x.value).toBe(60);
    act(() => tree.unmount());
  });

  it('acknowledges a group clamp delivered after the document props without requiring another React render', () => {
    const initial = { x: 30, y: 30, scale: 1, rotation: 0 };
    const values = { x: shared(70), y: shared(30), scale: shared(1), rotation: shared(0) };
    const pending = shared<LayerTransformValues | null>({ ...initial, x: 70 });
    const session = shared<LayerManipulation>({ revision: 1, active: 0, participants: 1, cancelled: false, origin: initial });
    function Harness({ canonical }: { canonical: LayerTransformValues }) {
      useLayerTransformSync({ canonical, values, session, pending, reducedMotion: true, spring: undefined });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness canonical={{ ...initial, x: 50 }} />); });
    expect(pending.value?.x).toBe(70);
    // UI-thread peer reconciliation receives the owner's canonical clamp later.
    pending.value = { ...initial, x: 50 }; values.x.value = 50;
    act(() => reaction.run!());
    expect(pending.value).toBeNull();
    act(() => tree.update(<Harness canonical={initial} />));
    expect(values.x.value).toBe(30);
    act(() => tree.unmount());
  });
});
