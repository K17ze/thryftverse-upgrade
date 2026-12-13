/**
 * clipGestureValue — the live trim/slip readout's math.
 *
 * These functions run inside Reanimated worklets on device; here they are
 * plain calls. The contract under test is fidelity to the commit path:
 * handleTrim converts px→wall-ms then ×speed into source ms and adds it to
 * the dragged boundary; handleSlip converts px→source ms and adds it to
 * trimStartMs. If this math drifts from useClipOps, the badge lies about
 * what the release will write.
 */
import { describe, expect, it } from 'vitest';
import {
  CLIP_EDIT_IDLE,
  CLIP_EDIT_SLIP,
  CLIP_EDIT_TRIM_END,
  CLIP_EDIT_TRIM_START,
  clipGesturePxToWallMs,
  clipLiveBoundaryMs,
  clipTrimPreviewBounds,
  clipSlipSourceMsPerPx,
  formatClipLiveTimecode,
  type ClipLiveEditSample,
} from '../timeline/clipGestureValue';

describe('clip trim preview geometry', () => {
  it('moves the leading edge in the same direction as the committed trim', () => {
    expect(clipTrimPreviewBounds(200, CLIP_EDIT_TRIM_START, 30)).toEqual({ width: 170, offset: 30 });
    expect(clipTrimPreviewBounds(200, CLIP_EDIT_TRIM_START, -30)).toEqual({ width: 230, offset: -30 });
  });

  it('holds the leading edge in place when trimming the far edge', () => {
    expect(clipTrimPreviewBounds(200, CLIP_EDIT_TRIM_END, 30)).toEqual({ width: 230, offset: 0 });
    expect(clipTrimPreviewBounds(200, CLIP_EDIT_TRIM_END, -30)).toEqual({ width: 170, offset: 0 });
  });
});

function sample(overrides: Partial<ClipLiveEditSample> = {}): ClipLiveEditSample {
  return {
    kind: CLIP_EDIT_IDLE,
    trimDeltaPx: 0,
    slipDeltaPx: 0,
    trimStartMs: 1000,
    trimEndMs: 5000,
    durationMs: 2000,   // wall-clock clip duration
    widthPx: 200,       // drawn width → 10 wall-ms per px fallback
    pxPerMs: undefined,
    speed: 1,
    sourceWindowMs: 4000,
    sourceDurationMs: 10000,
    ...overrides,
  };
}

describe('clipGesturePxToWallMs', () => {
  it('prefers the track pxPerMs scale when measurable', () => {
    // 0.5 px per wall-ms → 10px = 20 wall-ms.
    expect(clipGesturePxToWallMs(10, 999, 999, 0.5)).toBe(20);
  });

  it('falls back to the clip width/duration ratio', () => {
    // 200px represents 2000 wall-ms → 10px = 100 wall-ms.
    expect(clipGesturePxToWallMs(10, 200, 2000, undefined)).toBe(100);
  });

  it('returns 0 for unmeasurable scales instead of NaN', () => {
    expect(clipGesturePxToWallMs(10, 200, 2000, 0)).toBe(0);
    expect(clipGesturePxToWallMs(10, 0, 2000, undefined)).toBe(0);
    expect(clipGesturePxToWallMs(10, 200, 0, undefined)).toBe(0);
  });
});

describe('clipSlipSourceMsPerPx', () => {
  it('calibrates source window over wall duration under pxPerMs', () => {
    // sourceWindow 4000ms over 2000 wall-ms at 0.5px/wall-ms:
    // 4000 / 2000 / 0.5 = 4 source-ms per px.
    expect(clipSlipSourceMsPerPx(200, 2000, 0.5, 4000)).toBe(4);
  });

  it('falls back to source window over drawn width', () => {
    // 4000 source-ms across 200px → 20 source-ms per px.
    expect(clipSlipSourceMsPerPx(200, 2000, undefined, 4000)).toBe(20);
  });

  it('returns 0 when the window or scale is unmeasurable', () => {
    expect(clipSlipSourceMsPerPx(200, 2000, undefined, 0)).toBe(0);
    expect(clipSlipSourceMsPerPx(0, 2000, undefined, 4000)).toBe(0);
    expect(clipSlipSourceMsPerPx(200, 0, undefined, 4000)).toBe(0);
  });
});

describe('clipLiveBoundaryMs', () => {
  it('returns null while no edit gesture is live', () => {
    expect(clipLiveBoundaryMs(sample())).toBeNull();
    expect(clipLiveBoundaryMs(sample({ kind: 99 }))).toBeNull();
  });

  it('trim start: boundary = trimStart + wallDelta × speed (commit math)', () => {
    // 10px → 100 wall-ms; speed 2 → 200 source-ms added to the in-point.
    const ms = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_TRIM_START,
      trimDeltaPx: 10,
      speed: 2,
    }));
    expect(ms).toBe(1200);
  });

  it('trim end: same delta drives trimEnd, not trimStart', () => {
    const ms = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_TRIM_END,
      trimDeltaPx: -10,
      speed: 1,
    }));
    // -10px → -100 wall-ms → trimEnd 5000 - 100 = 4900.
    expect(ms).toBe(4900);
  });

  it('slip: in-point shifts by source-ms-per-px, duration untouched', () => {
    // fallback msPerPx = 4000/200 = 20 source-ms/px; +5px → +100 source-ms.
    const ms = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_SLIP,
      slipDeltaPx: 5,
    }));
    expect(ms).toBe(1100);
  });

  it('clamps the readout to the source asset bounds', () => {
    const over = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_TRIM_END,
      trimDeltaPx: 100000,
      speed: 1,
    }));
    expect(over).toBe(10000);
    const under = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_TRIM_START,
      trimDeltaPx: -100000,
      speed: 1,
    }));
    expect(under).toBe(0);
  });

  it('returns null on non-finite math rather than rendering NaN', () => {
    const ms = clipLiveBoundaryMs(sample({
      kind: CLIP_EDIT_SLIP,
      slipDeltaPx: Number.NaN,
    }));
    expect(ms).toBeNull();
  });
});

describe('formatClipLiveTimecode', () => {
  it('formats m:ss.t identical to the core timecode', () => {
    expect(formatClipLiveTimecode(0)).toBe('0:00.0');
    expect(formatClipLiveTimecode(4230)).toBe('0:04.2');
    expect(formatClipLiveTimecode(65400)).toBe('1:05.4');
    expect(formatClipLiveTimecode(59999)).toBe('0:59.9');
    expect(formatClipLiveTimecode(60000)).toBe('1:00.0');
  });

  it('clamps invalid input to zero', () => {
    expect(formatClipLiveTimecode(-500)).toBe('0:00.0');
    expect(formatClipLiveTimecode(Number.NaN)).toBe('0:00.0');
  });
});
