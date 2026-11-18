import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { usePosterFrameNavigation } from '../usePosterFrameNavigation';

describe('usePosterFrameNavigation inline text guard', () => {
  it('preserves the active edit during a blocked switch and resumes after Done or cancel', () => {
    const document = createEmptyDocument('poster');
    document.pages.push({ ...document.pages[0], id: 'page-2', layers: [] });
    const selectLayer = vi.fn();
    const setSelectedClipId = vi.fn();
    const setSelectedOverlayId = vi.fn();
    const setActivePageIndex = vi.fn();
    const onNavigate = vi.fn();
    const haptic = { light: vi.fn() } as never;
    let current!: ReturnType<typeof usePosterFrameNavigation>;
    let setEditing!: React.Dispatch<React.SetStateAction<string | null>>;

    function Harness() {
      const [editingTextLayerId, updateEditing] = React.useState<string | null>('text-1');
      setEditing = updateEditing;
      current = usePosterFrameNavigation({
        document,
        activePageIndex: 0,
        setActivePageIndex,
        selectLayer,
        setSelectedClipId,
        setSelectedOverlayId,
        haptic,
        onNavigate,
        editingTextLayerId,
      });
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Harness />); });
    act(() => current.goToPage(1));
    expect(setActivePageIndex).not.toHaveBeenCalled();
    expect(selectLayer).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();

    // Inline editor Done/cancel clears its target; the normal path resumes.
    act(() => setEditing(null));
    act(() => current.goToPage(1));
    expect(setActivePageIndex).toHaveBeenCalledWith(1);
    expect(onNavigate).toHaveBeenCalledWith(1);
    act(() => renderer.unmount());
  });
});
