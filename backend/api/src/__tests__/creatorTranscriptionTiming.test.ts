import { describe, expect, it } from 'vitest';

import {
  buildClipSegments,
  clipOutputDurationMs,
  findTranscribableClips,
  mapSourceIntervalToClipOutput,
  parseVideoClipSpec,
  transcriptionPageTimelineStarts,
  type CreatorTranscriptionClipSpec,
} from '../lib/media/creatorTranscriptionTiming.js';

// ── Spec builders ──────────────────────────────────────────────────────

function spec(overrides: Partial<CreatorTranscriptionClipSpec> = {}): CreatorTranscriptionClipSpec {
  return {
    windowMs: 10_000,
    trimStartMs: 0,
    trimEndMs: 10_000,
    speed: 1,
    speedCurve: null,
    reversed: false,
    freezeFrameMs: NaN,
    freezeDurationMs: 0,
    ...overrides,
  };
}

function videoLayer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'layer-video',
    type: 'media',
    payload: {
      mediaType: 'video',
      mediaUri: 'https://cdn.example/clip.mp4',
      videoDurationMs: 60_000,
      trimStartMs: 5_000,
      trimEndMs: 15_000,
      ...overrides,
    },
  };
}

function doc(pages: unknown[]) {
  return { type: 'poster', pages };
}

// ── parseVideoClipSpec ─────────────────────────────────────────────────

describe('parseVideoClipSpec', () => {
  it('parses a plain video payload into a window-relative spec', () => {
    const s = parseVideoClipSpec(videoLayer().payload as Record<string, unknown>);
    expect(s).toMatchObject({
      windowMs: 10_000,
      trimStartMs: 5_000,
      trimEndMs: 15_000,
      speed: 1,
      reversed: false,
    });
    expect(s!.speedCurve).toBeNull();
    expect(Number.isNaN(s!.freezeFrameMs)).toBe(true);
  });

  it('rejects non-video and muted clips', () => {
    expect(parseVideoClipSpec({ mediaType: 'image' })).toBeNull();
    expect(parseVideoClipSpec({ mediaType: 'video', volume: 0 })).toBeNull();
  });

  it('falls back to source duration when trimEnd <= trimStart', () => {
    const s = parseVideoClipSpec({
      mediaType: 'video',
      videoDurationMs: 20_000,
      trimStartMs: 5_000,
      trimEndMs: 5_000,
    });
    expect(s).toMatchObject({ trimStartMs: 5_000, trimEndMs: 20_000, windowMs: 15_000 });
  });

  it('clamps speed into [0.25, 4] and rejects empty windows', () => {
    const fast = parseVideoClipSpec({ mediaType: 'video', videoDurationMs: 10_000, speed: 99 });
    expect(fast!.speed).toBe(4);
    const empty = parseVideoClipSpec({ mediaType: 'video', videoDurationMs: 0, trimStartMs: 0, trimEndMs: 0 });
    expect(empty).toBeNull();
  });
});

// ── findTranscribableClips ─────────────────────────────────────────────

describe('findTranscribableClips', () => {
  it('finds the first visible video media layer per page', () => {
    const document = doc([
      { id: 'p1', durationMs: 5000, layers: [videoLayer()] },
      { id: 'p2', durationMs: 5000, layers: [{ id: 'img', type: 'media', payload: { mediaType: 'image' } }] },
    ]);
    const clips = findTranscribableClips(document);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ pageId: 'p1', pageIndex: 0, layerId: 'layer-video' });
  });

  it('skips hidden, zero-opacity and source-less layers', () => {
    const document = doc([
      { id: 'p1', durationMs: 5000, layers: [
        { ...videoLayer(), hidden: true },
        { ...videoLayer(), id: 'l2', opacity: 0 },
        { id: 'l3', type: 'media', payload: { mediaType: 'video', videoDurationMs: 5000 } },
      ] },
    ]);
    expect(findTranscribableClips(document)).toHaveLength(0);
  });

  it('honours pageId scoping', () => {
    const document = doc([
      { id: 'p1', durationMs: 5000, layers: [videoLayer()] },
      { id: 'p2', durationMs: 5000, layers: [{ ...videoLayer(), id: 'l2' }] },
    ]);
    const clips = findTranscribableClips(document, 'p2');
    expect(clips).toHaveLength(1);
    expect(clips[0]!.pageId).toBe('p2');
    expect(findTranscribableClips(document, 'nope')).toHaveLength(0);
  });
});

// ── mapSourceIntervalToClipOutput: constant speed ─────────────────────

describe('mapSourceIntervalToClipOutput — constant speed', () => {
  it('identity-maps at speed 1', () => {
    const s = spec();
    expect(mapSourceIntervalToClipOutput(s, 1000, 3000)).toEqual([{ startMs: 1000, endMs: 3000 }]);
  });

  it('scales by speed (2x → half output duration)', () => {
    const s = spec({ speed: 2 });
    // source 2000–6000ms at 2x → output 1000–3000ms
    expect(mapSourceIntervalToClipOutput(s, 2000, 6000)).toEqual([{ startMs: 1000, endMs: 3000 }]);
  });

  it('slows down at 0.5x', () => {
    const s = spec({ speed: 0.5 });
    expect(mapSourceIntervalToClipOutput(s, 1000, 3000)).toEqual([{ startMs: 2000, endMs: 6000 }]);
  });

  it('clips intervals to the window', () => {
    const s = spec({ windowMs: 10_000 });
    expect(mapSourceIntervalToClipOutput(s, -500, 20_000)).toEqual([{ startMs: 0, endMs: 10_000 }]);
  });

  it('returns [] for empty/invalid intervals', () => {
    const s = spec();
    expect(mapSourceIntervalToClipOutput(s, 3000, 1000)).toEqual([]);
    expect(mapSourceIntervalToClipOutput(s, NaN, 1000)).toEqual([]);
    expect(mapSourceIntervalToClipOutput(s, 1000, Infinity)).toEqual([]);
  });

  it('clip output duration honours speed', () => {
    expect(clipOutputDurationMs(spec())).toBe(10_000);
    expect(clipOutputDurationMs(spec({ speed: 2 }))).toBeCloseTo(5_000);
    expect(clipOutputDurationMs(spec({ speed: 0.5 }))).toBeCloseTo(20_000);
  });
});

// ── Speed curve ────────────────────────────────────────────────────────

describe('mapSourceIntervalToClipOutput — speed curve', () => {
  // Two-point linear curve: 1x for first half, 2x for second half.
  const curveSpec = spec({
    windowMs: 10_000,
    speedCurve: {
      points: [
        { position: 0, speed: 1 },
        { position: 0.5, speed: 1 },
        { position: 0.5, speed: 2 },
        { position: 1, speed: 2 },
      ],
      easing: 'linear',
    },
  });

  it('splits a cross-boundary interval at the curve join', () => {
    // source 4000–7000ms crosses the 5000ms boundary: first half at 1x,
    // second half at 2x. The 24-piece subdivision places the boundary
    // piecewise; assert the union covers the right total output span.
    const intervals = mapSourceIntervalToClipOutput(curveSpec, 4000, 7000);
    expect(intervals.length).toBeGreaterThanOrEqual(1);
    const totalOut = intervals.reduce((t, i) => t + (i.endMs - i.startMs), 0);
    // 1000ms @1x + 2000ms @2x = 1000 + 1000 = 2000ms output
    expect(totalOut).toBeCloseTo(2000, 0);
    // intervals are ordered and non-overlapping
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]!.startMs).toBeGreaterThanOrEqual(intervals[i - 1]!.endMs - 1);
    }
  });

  it('produces 24 play segments for a curve spec', () => {
    const segs = buildClipSegments(curveSpec).filter((s) => s.kind === 'play');
    expect(segs).toHaveLength(24);
  });

  it('rejects malformed curves at parse time so scalar speed applies', () => {
    // <2 points → parseSpeedCurve returns null → the export's scalar path.
    const s = parseVideoClipSpec({
      mediaType: 'video',
      videoDurationMs: 10_000,
      speedCurve: { points: [{ position: 0, speed: 2 }], easing: 'linear' },
    });
    expect(s!.speedCurve).toBeNull();
    expect(buildClipSegments(s!)).toHaveLength(1);
    expect(mapSourceIntervalToClipOutput(s!, 1000, 2000)).toEqual([{ startMs: 1000, endMs: 2000 }]);
  });
});

// ── Freeze frames ──────────────────────────────────────────────────────

describe('mapSourceIntervalToClipOutput — freeze frames', () => {
  // Freeze at source 5000ms for 2000ms output; segment speed 1 → the
  // skipped source span is 2000ms (5000–7000), hold occupies 2000ms output.
  const freezeSpec = spec({
    windowMs: 10_000,
    freezeFrameMs: 5_000,
    freezeDurationMs: 2_000,
  });

  it('drops an interval fully inside the skipped source span', () => {
    // 5200–6800 is entirely inside the skipped 5000–7000 span → silence.
    expect(mapSourceIntervalToClipOutput(freezeSpec, 5_200, 6_800)).toEqual([]);
  });

  it('maps pre-freeze source normally', () => {
    expect(mapSourceIntervalToClipOutput(freezeSpec, 1_000, 3_000)).toEqual([{ startMs: 1_000, endMs: 3_000 }]);
  });

  it('splits an interval spanning the freeze into audible pieces', () => {
    // 4000–8000 crosses the skip: audible 4000–5000 → out 4000–5000;
    // skipped 5000–7000 → nothing; audible 7000–8000 resumes at out 7000
    // (5000 out + 2000 freeze hold) → out 7000–8000.
    const intervals = mapSourceIntervalToClipOutput(freezeSpec, 4_000, 8_000);
    expect(intervals).toEqual([
      { startMs: 4_000, endMs: 5_000 },
      { startMs: 7_000, endMs: 8_000 },
    ]);
  });

  it('post-freeze source resumes after the hold in output space', () => {
    // Post segment covers source 7000–10000 at output offset 7000 (the
    // 2000ms hold sits between output 5000–7000). Source 8000–9000 →
    // output 8000–9000.
    expect(mapSourceIntervalToClipOutput(freezeSpec, 8_000, 9_000)).toEqual([{ startMs: 8_000, endMs: 9_000 }]);
  });

  it('clip output duration includes the freeze hold', () => {
    // 10000 window − 2000 skipped + 2000 hold = 10000
    expect(clipOutputDurationMs(freezeSpec)).toBeCloseTo(10_000);
  });
});

// ── Reverse playback ───────────────────────────────────────────────────

describe('mapSourceIntervalToClipOutput — reversed', () => {
  it('mirrors source→output within the single segment', () => {
    const s = spec({ reversed: true, windowMs: 10_000 });
    // reversed 10s clip: output 0 shows source 10000, output 10000 shows 0.
    // source interval 2000–4000 → output (10000−4000)=6000 to (10000−2000)=8000.
    expect(mapSourceIntervalToClipOutput(s, 2_000, 4_000)).toEqual([{ startMs: 6_000, endMs: 8_000 }]);
  });

  it('reverses segment order for multi-segment (freeze) clips', () => {
    const s = spec({ reversed: true, freezeFrameMs: 5_000, freezeDurationMs: 2_000 });
    const intervals = mapSourceIntervalToClipOutput(s, 1_000, 9_000);
    expect(intervals.length).toBeGreaterThanOrEqual(2);
    // output must still be ordered and within clip duration
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]!.startMs).toBeGreaterThanOrEqual(intervals[i - 1]!.endMs - 1);
    }
  });
});

// ── Page timeline starts ───────────────────────────────────────────────

describe('transcriptionPageTimelineStarts', () => {
  it('returns 0 for a single page', () => {
    const pages = [{ id: 'p1', durationMs: 5000, layers: [] }];
    expect(transcriptionPageTimelineStarts(pages)).toEqual([0]);
  });

  it('stacks pages by declared span', () => {
    const pages = [
      { id: 'p1', durationMs: 5000, layers: [] },
      { id: 'p2', durationMs: 3000, layers: [] },
      { id: 'p3', durationMs: 2000, layers: [] },
    ];
    expect(transcriptionPageTimelineStarts(pages)).toEqual([0, 5000, 8000]);
  });

  it('uses the video trim/speed span for video pages', () => {
    const pages = [
      { id: 'p1', durationMs: 5000, layers: [videoLayer({ videoDurationMs: 20_000, trimStartMs: 0, trimEndMs: 10_000, speed: 2 })] },
      { id: 'p2', durationMs: 3000, layers: [] },
    ];
    // page1 span = 10000/2 = 5000 → page2 starts at 5000
    expect(transcriptionPageTimelineStarts(pages)).toEqual([0, 5000]);
  });

  it('applies transition overlap between pages', () => {
    const pages = [
      { id: 'p1', durationMs: 5000, layers: [], transitionId: 'fade', transitionDurationMs: 1000 },
      { id: 'p2', durationMs: 5000, layers: [] },
    ];
    const starts = transcriptionPageTimelineStarts(pages);
    // overlap → page2 starts 1000ms before accumulated end
    expect(starts[1]).toBe(4000);
  });

  it('throws on invalid duration values like the export', () => {
    expect(() => transcriptionPageTimelineStarts([{ id: 'p', durationMs: -5, layers: [] }])).toThrow();
    expect(() => transcriptionPageTimelineStarts([{ id: 'p', durationMs: 'abc', layers: [] }])).toThrow();
  });
});
