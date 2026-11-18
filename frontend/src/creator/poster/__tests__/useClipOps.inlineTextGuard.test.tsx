import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { baseLayer, createEmptyDocument } from '../../core/projectStore/composition';
import { useClipOps } from '../useClipOps';
import type { PlaybackState } from '../../core/playback';
import type { UseClipOpsResult } from '../useClipOps';

describe('useClipOps inline text guard', () => {
  it('does not duplicate a page or move clip selection during an inline text edit', () => {
    const document = createEmptyDocument('poster');
    document.pages[0] = {
      ...document.pages[0],
      durationMs: 10000,
      layers: [{
        ...baseLayer('clip-1', 0),
        type: 'media',
        payload: {
          mediaUri: 'file:///clip.mp4',
          mediaType: 'video',
          videoDurationMs: 10000,
          trimStartMs: 0,
          trimEndMs: 10000,
          speed: 1,
        },
      } as never],
    };
    const commitDocument = vi.fn();
    const setSelectedClipId = vi.fn();
    const show = vi.fn();
    let ops!: UseClipOpsResult;
    let setEditing!: React.Dispatch<React.SetStateAction<string | null>>;
    function Harness() {
      const [editingTextLayerId, updateEditing] = React.useState<string | null>('text-1');
      setEditing = updateEditing;
      ops = useClipOps({
        document,
        timelineClips: [{
          id: 'clip-1', mediaType: 'video', timelineStartMs: 0, durationMs: 10000,
          trimStartMs: 0, trimEndMs: 10000, speed: 1,
        }] as never,
        clipPageIndices: [0],
        playbackState: { currentTimeMs: 0 } as PlaybackState,
        commitDocument,
        removeLayer: vi.fn(),
        haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
        show,
        activePageIndex: 0,
        setActivePageIndex: vi.fn(),
        setSelectedClipId,
        setEditingLayer: vi.fn(),
        setPickerMode: vi.fn(),
        selectedLayer: null,
        editingTextLayerId,
      });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Harness />); });
    act(() => ops.handleDuplicate({ type: 'duplicate', clipId: 'clip-1' }));
    expect(commitDocument).not.toHaveBeenCalled();
    expect(setSelectedClipId).not.toHaveBeenCalled();

    act(() => setEditing(null));
    act(() => ops.handleDuplicate({ type: 'duplicate', clipId: 'clip-1' }));
    act(() => renderer.unmount());

    expect(commitDocument).toHaveBeenCalledOnce();
    expect(setSelectedClipId).toHaveBeenCalledOnce();
    expect(setSelectedClipId).toHaveBeenCalledWith(expect.any(String));
    expect(show).toHaveBeenCalledWith('Finish editing text before duplicating a clip.', 'info');
  });

  it('does not delete a clip or change the active page during an inline text edit', () => {
    const commitDocument = vi.fn();
    const removeLayer = vi.fn();
    const setActivePageIndex = vi.fn();
    const setSelectedClipId = vi.fn();
    const show = vi.fn();
    let ops!: UseClipOpsResult;
    function Harness() {
      ops = useClipOps({
        document: createEmptyDocument('poster'),
        timelineClips: [{ id: 'clip-1' }] as never,
        clipPageIndices: [0],
        playbackState: { currentTimeMs: 0 } as PlaybackState,
        commitDocument,
        removeLayer,
        haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
        show,
        activePageIndex: 0,
        setActivePageIndex,
        setSelectedClipId,
        setEditingLayer: vi.fn(),
        setPickerMode: vi.fn(),
        selectedLayer: null,
        editingTextLayerId: 'text-1',
      });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Harness />); });
    act(() => ops.handleDelete({ type: 'delete', clipId: 'clip-1' }));
    act(() => renderer.unmount());

    expect(commitDocument).not.toHaveBeenCalled();
    expect(removeLayer).not.toHaveBeenCalled();
    expect(setActivePageIndex).not.toHaveBeenCalled();
    expect(setSelectedClipId).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledOnce();
  });

  it('blocks split without losing text edit, then allows the same split after Done', () => {
    const document = createEmptyDocument('poster');
    const mediaLayer = {
      ...baseLayer('clip-1', 0),
      type: 'media',
      payload: {
        mediaUri: 'file:///clip.mp4',
        mediaType: 'video',
        videoDurationMs: 10000,
        trimStartMs: 0,
        trimEndMs: 10000,
        speed: 1,
      },
    } as never;
    document.pages[0] = { ...document.pages[0], durationMs: 10000, layers: [mediaLayer] };
    const clip = {
      id: 'clip-1', mediaType: 'video', timelineStartMs: 0, durationMs: 10000,
      trimStartMs: 0, trimEndMs: 10000, speed: 1,
    };
    const commitDocument = vi.fn();
    const setSelectedClipId = vi.fn();
    const show = vi.fn();
    let ops!: UseClipOpsResult;
    let setEditing!: React.Dispatch<React.SetStateAction<string | null>>;
    function Harness() {
      const [editingTextLayerId, updateEditing] = React.useState<string | null>('text-1');
      setEditing = updateEditing;
      ops = useClipOps({
        document,
        timelineClips: [clip] as never,
        clipPageIndices: [0],
        playbackState: { currentTimeMs: 5000 } as PlaybackState,
        commitDocument,
        removeLayer: vi.fn(),
        haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
        show,
        activePageIndex: 0,
        setActivePageIndex: vi.fn(),
        setSelectedClipId,
        setEditingLayer: vi.fn(),
        setPickerMode: vi.fn(),
        selectedLayer: null,
        editingTextLayerId,
      });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Harness />); });
    act(() => ops.handleSplit({ type: 'split', clipId: 'clip-1', atMs: 5000 }));
    expect(commitDocument).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Finish editing text before splitting a clip.', 'info');

    act(() => setEditing(null));
    act(() => ops.handleSplit({ type: 'split', clipId: 'clip-1', atMs: 5000 }));
    act(() => renderer.unmount());
    expect(commitDocument).toHaveBeenCalledOnce();
    expect(setSelectedClipId).toHaveBeenCalledOnce();
  });
});
