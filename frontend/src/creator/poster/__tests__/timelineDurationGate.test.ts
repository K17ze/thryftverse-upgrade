import { describe, it, expect } from 'vitest';
import {
  TIMELINE_CLIP_MIN_DURATION_MS,
  TIMELINE_CLIP_MAX_DURATION_MS,
  evaluateDurationForSend,
  isDurationValidForSend,
  invalidDurationAlertIfNeeded,
} from '../timeline/TimelineDurationGate';
import type { PosterClip } from '../timeline/TimelineTypes';

// The bounds mirror the backend CreatorPageSchema contract:
// durationMs: z.number().int().min(500).max(60_000) — a clip outside the
// window produces a page the API refuses to persist.
describe('send-validity duration gate', () => {
  it('matches the backend page contract bounds', () => {
    expect(TIMELINE_CLIP_MIN_DURATION_MS).toBe(500);
    expect(TIMELINE_CLIP_MAX_DURATION_MS).toBe(60_000);
  });
});

function makeClip(overrides: Partial<PosterClip> = {}): PosterClip {
  return {
    id: 'clip-1',
    assetId: 'asset-1',
    sourceUri: 'file:///video.mp4',
    mediaType: 'video',
    trimStartMs: 0,
    trimEndMs: 2000,
    speed: 1,
    volume: 1,
    durationMs: 2000,
    ...overrides,
  };
}

describe('evaluateDurationForSend', () => {
  it('accepts a timeline of in-range clips', () => {
    const clips = [
      makeClip({ id: 'a', durationMs: 500 }),
      makeClip({ id: 'b', durationMs: 2000 }),
      makeClip({ id: 'c', durationMs: 60_000 }),
    ];
    const verdict = evaluateDurationForSend(clips);
    expect(verdict.valid).toBe(true);
    expect(verdict.reason).toBeNull();
    expect(isDurationValidForSend(clips)).toBe(true);
    expect(invalidDurationAlertIfNeeded(clips)).toBeNull();
  });

  it('rejects an empty timeline', () => {
    const verdict = evaluateDurationForSend([]);
    expect(verdict).toEqual({
      valid: false,
      reason: 'empty',
      clipId: null,
      clipDurationMs: 0,
    });
    expect(invalidDurationAlertIfNeeded([])).toBe('Add a clip before sending');
  });

  it('rejects a clip trimmed below the 500ms contract floor', () => {
    // Trim's MIN_TRIM_MS floor (1ms) intentionally allows a sub-500ms
    // edit — Snap's model gates at send, not during the gesture.
    const clips = [
      makeClip({ id: 'a', durationMs: 4000 }),
      makeClip({ id: 'b', durationMs: 499 }),
    ];
    const verdict = evaluateDurationForSend(clips);
    expect(verdict.valid).toBe(false);
    expect(verdict.reason).toBe('clipTooShort');
    expect(verdict.clipId).toBe('b');
    expect(verdict.clipDurationMs).toBe(499);
    expect(isDurationValidForSend(clips)).toBe(false);
    expect(invalidDurationAlertIfNeeded(clips)).toContain('too short');
  });

  it('rejects a clip above the 60s contract ceiling', () => {
    const clips = [makeClip({ id: 'a', durationMs: 60_001 })];
    const verdict = evaluateDurationForSend(clips);
    expect(verdict.reason).toBe('clipTooLong');
    expect(verdict.clipId).toBe('a');
    expect(invalidDurationAlertIfNeeded(clips)).toContain('too long');
  });

  it('rejects non-finite clip durations', () => {
    const clips = [makeClip({ durationMs: Number.NaN })];
    const verdict = evaluateDurationForSend(clips);
    expect(verdict.valid).toBe(false);
    expect(verdict.reason).toBe('clipTooShort');
  });

  it('reports the first violating clip in timeline order', () => {
    const clips = [
      makeClip({ id: 'bad-1', durationMs: 100 }),
      makeClip({ id: 'bad-2', durationMs: 999_999 }),
    ];
    expect(evaluateDurationForSend(clips).clipId).toBe('bad-1');
  });
});
