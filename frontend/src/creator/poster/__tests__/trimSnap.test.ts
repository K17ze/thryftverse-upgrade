import { describe, it, expect } from 'vitest';
import {
  computeTrimSnapTargetsPx,
  mapMusicBeatsToTimelineMs,
  nearestBeatSourceMs,
  nearestTimelineBeatMs,
  nearestTrimSnapIndex,
  TRIM_SNAP_PX,
  type TrimSnapClip,
} from '../timeline/trimSnap';

function makeClip(overrides: Partial<TrimSnapClip> = {}): TrimSnapClip {
  return {
    sourceUri: 'file:///video.mp4',
    timelineStartMs: 0,
    durationMs: 2000,
    trimStartMs: 1000,
    trimEndMs: 3000,
    sourceDurationMs: 10000,
    speed: 1,
    ...overrides,
  };
}

describe('computeTrimSnapTargetsPx', () => {
  it('returns empty targets when pxPerMs is not measurable', () => {
    const clip = makeClip();
    expect(computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0)).toEqual({ start: [], end: [] });
    expect(computeTrimSnapTargetsPx(clip, [clip], 0, 0, -1)).toEqual({ start: [], end: [] });
    expect(computeTrimSnapTargetsPx(clip, [clip], 0, 0, Number.NaN)).toEqual({ start: [], end: [] });
  });

  it('maps the playhead onto both edges in px space', () => {
    // pxPerMs = 0.5 → 1 timeline ms = 0.5 px.
    const clip = makeClip({ timelineStartMs: 1000, durationMs: 2000 });
    const { start, end } = computeTrimSnapTargetsPx(clip, [clip], 0, 1500, 0.5);
    // Start edge sits at 1000ms; playhead 1500 → +500ms → +250px.
    expect(start).toContain(250);
    // End edge sits at 3000ms; playhead 1500 → -1500ms → -750px.
    expect(end).toContain(-750);
  });

  it('scales source-space neighbour snaps by 1/speed', () => {
    const clip = makeClip({ trimStartMs: 1000, trimEndMs: 3000, speed: 2 });
    const clips: TrimSnapClip[] = [
      makeClip({ sourceUri: 'file:///other.mp4', trimEndMs: 5000 }),
      clip,
      makeClip({ sourceUri: clip.sourceUri, trimStartMs: 3200, trimEndMs: 6000 }),
    ];
    const { start, end } = computeTrimSnapTargetsPx(clip, clips, 1, 0, 1);
    // Start edge: the previous clip is a DIFFERENT source → no neighbour
    // snap (trim values are source-time; a foreign asset's boundary is
    // meaningless). Only playhead + source-edge targets remain.
    expect(start).not.toContain(200);
    // End edge: next clip shares the source; target sourceDelta =
    // 3200 - 3000 = +200 source ms → px = 200 * 1 / 2 = 100.
    expect(end).toContain(100);
  });

  it('adds the same-source previous-clip boundary on the start edge', () => {
    const clip = makeClip({ trimStartMs: 1000, trimEndMs: 3000, speed: 1 });
    const clips: TrimSnapClip[] = [
      makeClip({ sourceUri: clip.sourceUri, trimStartMs: 0, trimEndMs: 1400 }),
      clip,
    ];
    const { start } = computeTrimSnapTargetsPx(clip, clips, 1, 0, 1);
    // sourceDelta = 1400 - 1000 = +400 source ms → +400px at speed 1.
    expect(start).toContain(400);
  });

  it('snaps to source edges: trimStart→0 and trimEnd→sourceDuration', () => {
    const clip = makeClip({ trimStartMs: 1000, trimEndMs: 3000, sourceDurationMs: 10000, speed: 1 });
    const { start, end } = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 1);
    // trimStart→0: sourceDelta = -1000 → -1000px.
    expect(start).toContain(-1000);
    // trimEnd→10000: sourceDelta = +7000 → +7000px.
    expect(end).toContain(7000);
  });

  it('omits the end source-edge target when source duration is unknown', () => {
    const clip = makeClip({ sourceDurationMs: undefined });
    const { end } = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 1);
    // Only the playhead target remains: end edge at 2000ms, playhead 0
    // → -2000ms → -2000px.
    expect(end).toEqual([-2000]);
  });

  it('dedupes coincident targets', () => {
    // Playhead parked exactly on the end edge AND trimEnd already at the
    // source end → both compute 0px; the list carries it once.
    const clip = makeClip({
      timelineStartMs: 500,
      durationMs: 2000,
      trimStartMs: 0,
      trimEndMs: 2000,
      sourceDurationMs: 2000,
    });
    const { end } = computeTrimSnapTargetsPx(clip, [clip], 0, 2500, 1);
    // playhead end target = (2500 - 2500) * 1 = 0; source-end target =
    // (2000 - 2000) = 0 → deduped to a single 0.
    expect(end.filter((t) => t === 0)).toHaveLength(1);
  });

  // ── Beat markers (GAP-EDT-07) ──────────────────────────────────────
  // Callers pass markers ONLY when they belong to the clip's own source
  // (the binding lives in TimelineTrack/useClipOps); this module treats
  // them as ordinary source-time targets the moment they arrive.

  it('adds source-space beat targets to both edges', () => {
    const clip = makeClip({ trimStartMs: 950, trimEndMs: 2000, sourceDurationMs: 10000, speed: 1 });
    const { start, end } = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0.1, [1000, 3000]);
    // Start edge at 950 source ms: a marker at 1000 → +50 source ms →
    // +5px at pxPerMs 0.1 (speed 1).
    expect(start).toContain(5);
    // End edge at 2000: a marker at 3000 → +1000 source ms → +100px.
    expect(end).toContain(100);
  });

  it('scales beat targets by 1/speed like every other source-space target', () => {
    const clip = makeClip({ trimStartMs: 950, trimEndMs: 2000, speed: 2 });
    const { start } = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0.1, [1000]);
    // +50 source ms → px = 50 * 0.1 / 2 = 2.5.
    expect(start).toContain(2.5);
  });

  it('drops non-finite markers through the existing dedupe', () => {
    const clip = makeClip({ trimStartMs: 1000 });
    const { start, end } = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 1, [Number.NaN, 999999999]);
    expect(start.every((t) => Number.isFinite(t))).toBe(true);
    expect(end.every((t) => Number.isFinite(t))).toBe(true);
  });

  it('without markers the target set is exactly the pre-beat family', () => {
    // Explicit undefined/empty arguments must not change a single target —
    // the beat feature is strictly additive.
    const clip = makeClip();
    const before = computeTrimSnapTargetsPx(clip, [clip], 0, 500, 1);
    const withEmpty = computeTrimSnapTargetsPx(clip, [clip], 0, 500, 1, []);
    const withUndefined = computeTrimSnapTargetsPx(clip, [clip], 0, 500, 1, undefined);
    expect(withEmpty).toEqual(before);
    expect(withUndefined).toEqual(before);
  });
});

describe('nearestBeatSourceMs', () => {
  const markers = [1000, 1500];

  it('snaps to the marker inside the radius', () => {
    expect(nearestBeatSourceMs(markers, 1120, 150)).toBe(1000);
    expect(nearestBeatSourceMs(markers, 1380, 150)).toBe(1500);
  });

  it('returns null when no marker is within the radius', () => {
    expect(nearestBeatSourceMs(markers, 800, 150)).toBeNull();
    expect(nearestBeatSourceMs(markers, 1250, 100)).toBeNull();
  });

  it('ties keep the earlier marker — the scan is deterministic', () => {
    // Equidistant from both at 1250; the strict-`<` scan from an
    // ascending list lands on the first.
    expect(nearestBeatSourceMs(markers, 1250, 300)).toBe(1000);
  });

  it('handles empty and non-finite input', () => {
    expect(nearestBeatSourceMs([], 0, 150)).toBeNull();
    expect(nearestBeatSourceMs([Number.NaN], 0, 150)).toBeNull();
  });
});

describe('nearestTrimSnapIndex', () => {
  const targets = [100, 200, 300];

  it('returns the nearest target inside the radius', () => {
    expect(nearestTrimSnapIndex(targets, 205, TRIM_SNAP_PX, -1000, 1000)).toBe(1);
  });

  it('returns -1 outside the radius', () => {
    expect(nearestTrimSnapIndex(targets, 250, 10, -1000, 1000)).toBe(-1);
    expect(nearestTrimSnapIndex(targets, 50, 10, -1000, 1000)).toBe(-1);
  });

  it('ignores targets outside the drag bounds', () => {
    // 300 is beyond maxPx=250 → only 100/200 eligible; 210 is within
    // radius of 200 only.
    expect(nearestTrimSnapIndex(targets, 210, 15, -1000, 250)).toBe(1);
    // 295 would snap to 300 but 300 > maxPx → -1.
    expect(nearestTrimSnapIndex(targets, 295, 10, -1000, 250)).toBe(-1);
  });

  it('handles empty and non-finite input', () => {
    expect(nearestTrimSnapIndex([], 0, 10, -1, 1)).toBe(-1);
    expect(nearestTrimSnapIndex([Number.NaN, 50], 52, 10, -1, 100)).toBe(1);
  });
});

// ── Music-driven beat snap (GAP-EDT-07 timeline half) ────────────────

describe('mapMusicBeatsToTimelineMs', () => {
  it('offsets source-time beats through the placement', () => {
    // Music starts at timeline 4000ms and plays from source 2000ms: a
    // beat at source 2500 lands at timeline 4500.
    const mapped = mapMusicBeatsToTimelineMs([2500, 3000, 3500], {
      startTimelineMs: 4000,
      endTimelineMs: null,
      sourceStartMs: 2000,
    });
    expect(mapped).toEqual([4500, 5000, 5500]);
  });

  it('drops beats outside the audible window and non-finite input', () => {
    // Window [4000, 6000]: source 2500→4500 stays; source 1500→3500 is
    // before the track starts; source 4500→7500 is past the end.
    const mapped = mapMusicBeatsToTimelineMs(
      [1500, 2500, 4500, Number.NaN],
      { startTimelineMs: 4000, endTimelineMs: 6000, sourceStartMs: 2000 },
    );
    expect(mapped).toEqual([4500]);
  });

  it('keeps ascending order and handles an empty grid', () => {
    const mapped = mapMusicBeatsToTimelineMs([100, 200], {
      startTimelineMs: 0, endTimelineMs: null, sourceStartMs: 0,
    });
    expect(mapped).toEqual([100, 200]);
    expect(mapMusicBeatsToTimelineMs([], {
      startTimelineMs: 0, endTimelineMs: null, sourceStartMs: 0,
    })).toEqual([]);
  });
});

describe('computeTrimSnapTargetsPx — music beats', () => {
  it('adds timeline-space beat targets to both edges of any clip', () => {
    // Clip at timeline [1000, 3000], pxPerMs 0.5. Beats at timeline
    // 2000 and 2600: start edge target = (2000-1000)*0.5 = 500;
    // end edge target = (2000-3000)*0.5 = -500; second beat: 800 / -200.
    const clip = makeClip({ timelineStartMs: 1000, durationMs: 2000 });
    const { start, end } = computeTrimSnapTargetsPx(
      clip, [clip], 0, 0, 0.5, undefined, [2000, 2600],
    );
    expect(start).toContain(500);
    expect(start).toContain(800);
    expect(end).toContain(-500);
    expect(end).toContain(-200);
  });

  it('binds clips of a different source — the instants are timeline-space', () => {
    const foreign = makeClip({ sourceUri: 'file:///foreign.mp4', timelineStartMs: 0, durationMs: 5000 });
    const { start } = computeTrimSnapTargetsPx(foreign, [foreign], 0, 0, 1, undefined, [1200]);
    // Start edge at timeline 0; beat at 1200 → +1200px.
    expect(start).toContain(1200);
  });

  it('is a no-op when the grid is absent or empty', () => {
    const clip = makeClip();
    const baseline = computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0.5);
    expect(computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0.5, undefined, undefined)).toEqual(baseline);
    expect(computeTrimSnapTargetsPx(clip, [clip], 0, 0, 0.5, undefined, [])).toEqual(baseline);
  });
});

describe('nearestTimelineBeatMs', () => {
  it('returns the nearest marker within the radius', () => {
    expect(nearestTimelineBeatMs([1000, 1500, 2000], 1520, 150)).toBe(1500);
    expect(nearestTimelineBeatMs([1000, 1500, 2000], 1990, 150)).toBe(2000);
  });

  it('is null outside the radius and on empty input', () => {
    expect(nearestTimelineBeatMs([1000, 1500], 1300, 150)).toBeNull();
    expect(nearestTimelineBeatMs([], 0, 150)).toBeNull();
    expect(nearestTimelineBeatMs([Number.NaN], 0, 150)).toBeNull();
  });

  it('keeps the earlier marker on an exact tie', () => {
    expect(nearestTimelineBeatMs([1000, 2000], 1500, 501)).toBe(1000);
  });
});
