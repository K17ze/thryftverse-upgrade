import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { useTrackOps, type UseTrackOpsResult } from '../useTrackOps';
import { projectTimeline } from '../../core/playback';
import type { PlaybackClock } from '../../core/playback';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';

/**
 * Regression coverage for handleReorder's playhead coherence seek.
 *
 * The previous implementation summed clip `durationMs` values to guess
 * the moved clip's new start — which ignores transition windows (the
 * boundary fold pulls each incoming start back by the consumed overlap)
 * and media-less page spans. The seek now projects the reordered page
 * order through the canonical TimelineProjector, so the playhead lands
 * on the moved clip's folded `timelineStartMs`.
 */

function makeMediaLayer(id: string): CreatorLayer {
  return {
    id,
    type: 'media',
    x: 0, y: 0, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 1,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: `file:///media/${id}.mp4`,
      mediaType: 'video',
      videoDurationMs: 10000,
      trimStartMs: 0,
      trimEndMs: 10000,
      speed: 1,
      volume: 1,
    },
  } as CreatorLayer;
}

function makePage(id: string, layerId: string, extra: Partial<CreatorPage> = {}): CreatorPage {
  return { id, layers: [makeMediaLayer(layerId)], durationMs: 10000, ...extra };
}

function makeDoc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'doc-1',
    type: 'poster',
    canvas: { width: 1080, height: 1920, fps: 30 },
    pages,
    metadata: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CreatorDocument;
}

function renderTrackOps(input: Parameters<typeof useTrackOps>[0]) {
  const api = { current: null as unknown as UseTrackOpsResult };
  function Probe() {
    api.current = useTrackOps(input);
    return null;
  }
  let renderer: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  return {
    api,
    unmount: () => act(() => renderer!.unmount()),
  };
}

describe('useTrackOps.handleReorder', () => {
  it('seeks to the moved clip\'s folded start, not the raw duration sum', () => {
    // p1→p2 boundary carries a 500ms fade — every downstream start is
    // pulled back by the consumed window, so a duration-sum guess lands
    // the playhead 500ms late.
    const document = makeDoc([
      makePage('p1', 'm1', { transitionId: 'fade', transitionDurationMs: 500 }),
      makePage('p2', 'm2'),
      makePage('p3', 'm3'),
      makePage('p4', 'm4'),
    ]);
    const clipPageIndices = [0, 1, 2, 3];
    const reorderPages = vi.fn();
    const seek = vi.fn();
    const playbackClock = { seek } as unknown as PlaybackClock;

    const { api, unmount } = renderTrackOps({
      document,
      clipPageIndices,
      playbackClock,
      commitDocument: vi.fn(),
      reorderPages,
      haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
      activePageIndex: 0,
      selectLayer: vi.fn(),
      setActivePageIndex: vi.fn(),
      openSheet: vi.fn(),
    });

    // Move clip 3 (page p4) to clip position 1 — page order becomes
    // [p1, p4, p2, p3]. p4's folded start sits 500ms before p1's end.
    act(() => {
      api.current.handleReorder({ type: 'reorder', fromIndex: 3, toIndex: 1 });
    });
    unmount();

    expect(reorderPages).toHaveBeenCalledWith(3, 1);
    expect(seek).toHaveBeenCalledTimes(1);

    // Canonical expectation: project the page order the hook simulated.
    const nextPages = [...document.pages];
    const [moved] = nextPages.splice(3, 1);
    nextPages.splice(1, 0, moved);
    const expected = projectTimeline({ ...document, pages: nextPages }).clips
      .find((c) => c.pageId === 'p4')!.timelineStartMs;

    expect(seek).toHaveBeenCalledWith(expected);
    // The naive duration sum would have produced 10000 — the fold pulls
    // the start back by the 500ms transition window to 9500.
    expect(expected).toBeLessThan(10000);
    expect(seek.mock.calls[0][0]).toBe(expected);
  });

  it('no-ops on same-index and unmapped clip positions', () => {
    const document = makeDoc([
      makePage('p1', 'm1'),
      makePage('p2', 'm2'),
    ]);
    const reorderPages = vi.fn();
    const seek = vi.fn();
    const playbackClock = { seek } as unknown as PlaybackClock;

    const { api, unmount } = renderTrackOps({
      document,
      clipPageIndices: [0, 1],
      playbackClock,
      commitDocument: vi.fn(),
      reorderPages,
      haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
      activePageIndex: 0,
      selectLayer: vi.fn(),
      setActivePageIndex: vi.fn(),
      openSheet: vi.fn(),
    });

    act(() => {
      api.current.handleReorder({ type: 'reorder', fromIndex: 1, toIndex: 1 });
      api.current.handleReorder({ type: 'reorder', fromIndex: 5, toIndex: 0 });
    });
    unmount();

    expect(reorderPages).not.toHaveBeenCalled();
    expect(seek).not.toHaveBeenCalled();
  });

  it('keeps the active page and transition sheet unchanged during inline text editing', () => {
    const document = makeDoc([makePage('p1', 'm1'), makePage('p2', 'm2')]);
    const setActivePageIndex = vi.fn();
    const selectLayer = vi.fn();
    const openSheet = vi.fn();
    const reorderPages = vi.fn();
    const { api, unmount } = renderTrackOps({
      document,
      clipPageIndices: [0, 1],
      playbackClock: { seek: vi.fn() } as unknown as PlaybackClock,
      commitDocument: vi.fn(),
      reorderPages,
      haptic: { light: vi.fn(), medium: vi.fn(), error: vi.fn() } as never,
      activePageIndex: 0,
      selectLayer,
      setActivePageIndex,
      openSheet,
      editingTextLayerId: 'text-1',
    });

    act(() => {
      api.current.handleTimelineTransitionTap(1);
      api.current.handleReorder({ type: 'reorder', fromIndex: 0, toIndex: 1 });
    });
    unmount();
    expect(selectLayer).not.toHaveBeenCalled();
    expect(setActivePageIndex).not.toHaveBeenCalled();
    expect(openSheet).not.toHaveBeenCalled();
    expect(reorderPages).not.toHaveBeenCalled();
  });
});
