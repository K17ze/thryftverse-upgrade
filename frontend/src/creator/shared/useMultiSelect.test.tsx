import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, type CreatorLayer, type CreatorPage } from '../core/projectStore/composition';
import { baseLayer } from '../core/projectStore/composition/baseLayer';
import { computeDistribution, useMultiSelect } from './useMultiSelect';

function fixture() {
  const page = createEmptyDocument('look').pages[0];
  page.layers = ['a', 'b'].map((id, index): CreatorLayer => ({ ...baseLayer(id, index), type: 'text',
    x: index === 0 ? 0.8 : 0.3, y: index === 0 ? 0.5 : 0.3, width: 0.2, height: 0.2,
    payload: { text: id, textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 } }));
  return page;
}

describe('group manipulation document handoff', () => {
  it('accepts exact UI-thread completions without a JS snapshot and keeps rapid drags separate', () => {
    const page = fixture(); const commit = vi.fn();
    let current!: ReturnType<typeof useMultiSelect>;
    function Harness() {
      current = useMultiSelect(page, ['a', 'b'], true, { commitMultiLayerTransform: commit,
        bringSelectedToFront: vi.fn(), sendSelectedToBack: vi.fn(), toggleLayerInSelection: vi.fn(), selectLayer: vi.fn() },
      { light: vi.fn(), selection: vi.fn() });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness />); });
    const first = [{ id: 'a', x: 0.7, y: 0.5 }, { id: 'b', x: 0.5, y: 0.3 }];
    const second = [{ id: 'a', x: 0.8, y: 0.5 }, { id: 'b', x: 0.6, y: 0.3 }];
    act(() => {
      current.handleMultiDragCommit(0.2, 0, { id: 'a', scale: 1.5, rotation: 15 }, first);
      current.handleMultiDragCommit(0.1, 0, undefined, second);
    });
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit.mock.calls[0][0][0]).toEqual({ id: 'a', updates: {
      x: 0.7, y: 0.5, scale: 1.5, rotation: 15, manuallyPositioned: true } });
    expect(commit.mock.calls[1][0]).toEqual(second.map(({ id, x, y }) => ({ id, updates: { x, y, manuallyPositioned: true } })));
    act(() => { current.handleMultiDragCommit(0, 0, undefined, [{ id: 'a', x: Number.NaN, y: 0.5 }]); });
    expect(commit).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
  });

  it('commits movement and owner scale/rotation once and returns the same clamped positions to the canvas', () => {
    const page = fixture(); const commit = vi.fn();
    let current!: ReturnType<typeof useMultiSelect>;
    const mutations = { commitMultiLayerTransform: commit, bringSelectedToFront: vi.fn(), sendSelectedToBack: vi.fn(),
      toggleLayerInSelection: vi.fn(), selectLayer: vi.fn() };
    function Harness({ activePage }: { activePage: CreatorPage }) {
      current = useMultiSelect(activePage, ['a', 'b'], true, mutations, { light: vi.fn(), selection: vi.fn() });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness activePage={page} />); });
    act(() => current.handleMultiDragStart());
    let positions: ReturnType<typeof current.handleMultiDragCommit>;
    act(() => { positions = current.handleMultiDragCommit(0.2, 0.15, { id: 'a', scale: 2, rotation: 15 }); });
    expect(commit).toHaveBeenCalledOnce();
    const updates = commit.mock.calls[0][0] as Array<{ id: string; updates: Partial<CreatorLayer> }>;
    expect(updates[0]).toEqual({ id: 'a', updates: { x: 0.8, y: 0.65, scale: 2, rotation: 15, manuallyPositioned: true } });
    expect(updates[1]).toMatchObject({ id: 'b', updates: { x: 0.5, manuallyPositioned: true } });
    expect(positions!).toEqual(updates.map(({ id, updates: values }) => ({ id, x: values.x, y: values.y })));
    act(() => { current.handleMultiDragCommit(0.2, 0.15); });
    expect(commit).toHaveBeenCalledOnce();
    act(() => { current.handleMultiDragStart(); tree.update(<Harness activePage={{ ...page, id: 'another-page' }} />); });
    act(() => { current.handleMultiDragCommit(0.3, 0.3); });
    expect(commit).toHaveBeenCalledOnce();
    act(() => tree.unmount());
  });
});

describe('multi-select alignment', () => {
  it('marks aligned media as manually positioned so auto-layout does not silently replace the edit', () => {
    const page = createEmptyDocument('look').pages[0];
    page.layers = ['a', 'b'].map((id, index): CreatorLayer => ({
      ...baseLayer(id, index),
      type: 'media',
      x: index === 0 ? 0.25 : 0.75,
      y: 0.5,
      width: 0.2,
      height: 0.2,
      payload: { mediaUri: `file://${id}.jpg`, mediaType: 'image', contentFit: 'cover', opacity: 1 },
    }));
    const commit = vi.fn();
    const mutations = {
      commitMultiLayerTransform: commit,
      bringSelectedToFront: vi.fn(),
      sendSelectedToBack: vi.fn(),
      toggleLayerInSelection: vi.fn(),
      selectLayer: vi.fn(),
    };
    let current!: ReturnType<typeof useMultiSelect>;
    function Harness() {
      current = useMultiSelect(page, ['a', 'b'], true, mutations, { light: vi.fn(), selection: vi.fn() });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness />); });
    act(() => { current.handleMultiAlign('center'); });

    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][0]).toEqual([
      { id: 'a', updates: { x: 0.5, y: 0.5, manuallyPositioned: true } },
      { id: 'b', updates: { x: 0.5, y: 0.5, manuallyPositioned: true } },
    ]);
    act(() => tree.unmount());
  });
});

describe('computeDistribution', () => {
  const box = (id: string, x: number, width: number): CreatorLayer => ({ ...baseLayer(id, 0), type: 'text',
    x, y: 0.5, width, height: 0.1,
    payload: { text: id, textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1 } });

  it('equalises edge gaps between mixed-width layers and pins the outer two', () => {
    // a: 0.0-0.2, c: 0.25-0.35 (crowded left), b: 0.8-1.0
    const moved = computeDistribution([box('a', 0.1, 0.2), box('b', 0.9, 0.2), box('c', 0.3, 0.1)], 'horizontal');
    expect(moved.map((m) => m.id)).toEqual(['c']);
    // span 1.0, occupied 0.5 -> gap 0.25; c sits 0.45-0.55
    expect(moved[0].x).toBeCloseTo(0.5);
    expect(moved[0].y).toBe(0.5);
  });

  it('does nothing for fewer than three layers or already-even spacing', () => {
    expect(computeDistribution([box('a', 0.1, 0.2), box('b', 0.9, 0.2)], 'horizontal')).toEqual([]);
    expect(computeDistribution([box('a', 0.1, 0.2), box('b', 0.5, 0.2), box('c', 0.9, 0.2)], 'horizontal')).toEqual([]);
  });
});
