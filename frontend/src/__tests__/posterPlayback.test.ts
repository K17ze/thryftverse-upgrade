/**
 * Poster playback contract — the pure decision functions behind the story
 * player. These pin the Snapchat story-player rules so a refactor can't
 * silently regress progression behaviour:
 *
 *   - video frames advance on playback END, never on a wall-clock timer;
 *   - pause, media errors, and buffering veto auto-advance;
 *   - a story is "live" only while active AND unexpired;
 *   - completion rate uses the story's real frame count and hides (null)
 *     rather than fabricating a denominator.
 */
import { describe, expect, it } from 'vitest';
import {
  VIDEO_END_EPSILON_MS,
  videoFrameProgress,
  didVideoReachEnd,
  isAutoAdvanceBlocked,
  isStoryLive,
  computeCompletionRate,
} from '../creator/core/playback/posterPlayback';

describe('videoFrameProgress', () => {
  it('returns the playback fraction for a video frame', () => {
    expect(videoFrameProgress(2500, 5000)).toBeCloseTo(0.5);
  });

  it('returns 0 while the player has not reported a duration', () => {
    // Metadata gap: position ticks can arrive before duration is known —
    // the segment must stay empty rather than show a fabricated fill.
    expect(videoFrameProgress(3000, 0)).toBe(0);
    expect(videoFrameProgress(3000, Number.NaN)).toBe(0);
    expect(videoFrameProgress(3000, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('clamps to [0, 1]', () => {
    expect(videoFrameProgress(-100, 5000)).toBe(0);
    expect(videoFrameProgress(6000, 5000)).toBe(1);
  });

  it('returns 0 for a non-finite position', () => {
    expect(videoFrameProgress(Number.NaN, 5000)).toBe(0);
  });
});

describe('didVideoReachEnd', () => {
  it('fires when playback reaches the true end', () => {
    expect(didVideoReachEnd(5000, 5000)).toBe(true);
    expect(didVideoReachEnd(6000, 5000)).toBe(true);
  });

  it('tolerates the last status tick landing just before the end', () => {
    // timeUpdate ticks ~200ms: the last reported position can land a tick
    // early. Epsilon covers that; one full tick earlier does not fire.
    expect(didVideoReachEnd(5000 - VIDEO_END_EPSILON_MS, 5000)).toBe(true);
    expect(didVideoReachEnd(5000 - VIDEO_END_EPSILON_MS - 1, 5000)).toBe(false);
  });

  it('never fires without a positive known duration', () => {
    // A zero-duration metadata gap must not advance the story.
    expect(didVideoReachEnd(1000, 0)).toBe(false);
    expect(didVideoReachEnd(1000, Number.NaN)).toBe(false);
    expect(didVideoReachEnd(0, 0)).toBe(false);
  });
});

describe('isAutoAdvanceBlocked', () => {
  it('allows advance when nothing vetoes', () => {
    expect(isAutoAdvanceBlocked({ paused: false, mediaError: false, buffering: false })).toBe(false);
  });

  it.each([
    [{ paused: true, mediaError: false, buffering: false }, 'pause'],
    [{ paused: false, mediaError: true, buffering: false }, 'media error'],
    [{ paused: false, mediaError: false, buffering: true }, 'buffering'],
  ])('vetoes auto-advance on %s', (veto) => {
    expect(isAutoAdvanceBlocked(veto)).toBe(true);
  });
});

describe('isStoryLive', () => {
  const future = new Date(Date.now() + 3_600_000).toISOString();
  const past = new Date(Date.now() - 3_600_000).toISOString();

  it('is live only while active AND unexpired', () => {
    const now = Date.now();
    expect(isStoryLive({ status: 'active', expiresAt: future }, now)).toBe(true);
    expect(isStoryLive({ status: 'active', expiresAt: past }, now)).toBe(false);
    expect(isStoryLive({ status: 'archived', expiresAt: future }, now)).toBe(false);
  });

  it('an active story past expiry is not live (archive pill must not read "0h left")', () => {
    // The archive endpoint returns expired stories under the archived bucket
    // while their status column stays 'active'.
    const now = Date.now();
    expect(isStoryLive({ status: 'active', expiresAt: past }, now)).toBe(false);
  });
});

describe('computeCompletionRate', () => {
  it('returns the share of viewers who saw every frame', () => {
    const viewers = [
      { viewedFrameCount: 3 },
      { viewedFrameCount: 3 },
      { viewedFrameCount: 1 },
      { viewedFrameCount: 2 },
    ];
    expect(computeCompletionRate(viewers, 3)).toBe(50);
  });

  it('returns 0 when the story has viewers but nobody finished', () => {
    expect(computeCompletionRate([{ viewedFrameCount: 1 }], 3)).toBe(0);
  });

  it('returns null when the story frame count is unknown', () => {
    // The metric must hide rather than fabricate a denominator — the old
    // implementation inferred it from max viewedFrameCount and reported
    // 100% whenever nobody finished.
    expect(computeCompletionRate([{ viewedFrameCount: 1 }], null)).toBeNull();
    expect(computeCompletionRate([{ viewedFrameCount: 1 }], undefined)).toBeNull();
    expect(computeCompletionRate([{ viewedFrameCount: 1 }], 0)).toBeNull();
  });

  it('a viewer finishing the whole story never shows 100% when the story is longer', () => {
    // Regression for the inferred-denominator bug: max viewed=1 on a
    // 3-frame story used to report 100% completion.
    expect(computeCompletionRate([{ viewedFrameCount: 1 }], 3)).toBe(0);
  });
});
