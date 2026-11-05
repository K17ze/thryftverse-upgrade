import { describe, expect, it } from 'vitest';
import {
  compositionPageTimelineStarts,
  localizePageTimelineRanges,
} from './compositionVideoSequence.js';

describe('composition video sequence timeline coordinates', () => {
  it('places later pages using the stitched transition overlap', () => {
    const pages = [
      { id: 'page-1', durationMs: 5000, transitionId: 'fade', transitionDurationMs: 500, layers: [] },
      { id: 'page-2', durationMs: 5000, layers: [] },
    ];

    expect(compositionPageTimelineStarts(pages)).toEqual([0, 4500]);
  });

  it('converts a later-page absolute overlay range into render-local time without mutating the saved document', () => {
    const document = {
      pages: [
        { id: 'page-1', durationMs: 5000, layers: [] },
        { id: 'page-2', durationMs: 5000, layers: [{ id: 'text-2', type: 'text', timeRange: { startMs: 6500, endMs: 8500 } }] },
      ],
    };

    const rendered = localizePageTimelineRanges(document, 1, 5000) as typeof document;

    expect(rendered.pages[1]?.layers[0]?.timeRange).toEqual({ startMs: 1500, endMs: 3500 });
    expect(document.pages[1]?.layers[0]?.timeRange).toEqual({ startMs: 6500, endMs: 8500 });
  });

  it('derives a trimmed video page span from source bounds and playback speed', () => {
    const pages = [
      {
        id: 'page-1',
        durationMs: 5000,
        layers: [{ type: 'media', payload: { mediaType: 'video', videoDurationMs: 10_000, trimStartMs: 1000, trimEndMs: 9000, speed: 2 } }],
      },
      { id: 'page-2', durationMs: 5000, layers: [] },
    ];

    expect(compositionPageTimelineStarts(pages)).toEqual([0, 4000]);
  });
});
