import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, createMediaLayer } from '../../core/projectStore/composition';
import { usePosterLayerSelectionIntegrity } from './usePosterLayerSelectionIntegrity';

function mount(page: ReturnType<typeof createEmptyDocument>['pages'][number], initialSelection: string[]) {
  let selected: string[] = initialSelection;
  let setPage!: (next: typeof page) => void;
  let renderer!: TestRenderer.ReactTestRenderer;
  const selectLayers = vi.fn((ids: string[] | null) => { selected = ids ?? []; });
  function Probe() {
    const [currentPage, updatePage] = React.useState(page);
    setPage = updatePage;
    usePosterLayerSelectionIntegrity(currentPage, selected, selectLayers);
    return null;
  }
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    getSelected: () => selected,
    selectLayers,
    updatePage: (next: typeof page) => act(() => setPage(next)),
    unmount: () => act(() => renderer.unmount()),
  };
}

describe('usePosterLayerSelectionIntegrity', () => {
  it('drops deleted layer ids while preserving surviving selection order', () => {
    const doc = createEmptyDocument('poster');
    const first = createMediaLayer({ uri: 'file:///first.jpg', kind: 'image' }, { id: 'first' });
    const second = createMediaLayer({ uri: 'file:///second.jpg', kind: 'image' }, { id: 'second' });
    const page = { ...doc.pages[0], layers: [first, second] };
    const harness = mount(page, ['first', 'second']);

    harness.updatePage({ ...page, layers: [second] });

    expect(harness.selectLayers).toHaveBeenCalledWith(['second']);
    expect(harness.getSelected()).toEqual(['second']);
    harness.unmount();
  });

  it('clears selection when the selected layer is removed', () => {
    const doc = createEmptyDocument('poster');
    const layer = createMediaLayer({ uri: 'file:///only.jpg', kind: 'image' }, { id: 'only' });
    const page = { ...doc.pages[0], layers: [layer] };
    const harness = mount(page, ['only']);

    harness.updatePage({ ...page, layers: [] });

    expect(harness.selectLayers).toHaveBeenCalledWith(null);
    expect(harness.getSelected()).toEqual([]);
    harness.unmount();
  });
});
