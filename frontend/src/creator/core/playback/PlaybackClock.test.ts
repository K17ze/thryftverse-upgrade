import { describe, expect, it, vi, afterEach } from 'vitest';
import { PlaybackClock } from './PlaybackClock';
import { SPEED_MAX, SPEED_MIN } from '../../../../modules/thryft-media-export/src/speedCurve';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeClock(totalDurationMs = 60_000) {
  const clock = new PlaybackClock(totalDurationMs);
  const seeks: number[] = [];
  const plays: number[] = [];
  const pauses: number[] = [];
  clock.registerVideoAdapter({
    onSeek: (t) => seeks.push(t),
    onPlay: () => plays.push(1),
    onPause: () => pauses.push(1),
  });
  return { clock, seeks, plays, pauses };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PlaybackClock seek coalescing', () => {
  it('delivers the trailing coalesced seek while paused', async () => {
    const { clock, seeks } = makeClock();
    try {
      // Rapid scrub while paused: the first seek may dispatch immediately
      // (depending on process uptime vs the 100ms window), the rest
      // coalesce. Before the fix the final target sat in _pendingSeekMs
      // forever — tick() never runs while paused — leaving the native
      // frame on a stale position.
      clock.seek(1000);
      clock.seek(2000);
      clock.seek(3000);

      // Let the armed trailing flush fire (≤ SEEK_COALESCE_MS = 100ms).
      await sleep(250);

      expect(seeks[seeks.length - 1]).toBe(3000);
      // The intermediate coalesced target must never reach the adapter.
      expect(seeks).not.toContain(2000);
      // At most two native calls total: an immediate dispatch plus the
      // single trailing flush — paused scrubs stay coalesced.
      expect(seeks.length).toBeLessThanOrEqual(2);
    } finally {
      clock.dispose();
    }
  });

  it('still coalesces seeks dispatched while playing', async () => {
    const { clock, seeks } = makeClock();
    try {
      clock.play();
      clock.seek(5000);
      clock.seek(6000);
      clock.seek(7000);
      // The RAF/interval loop flushes the pending seek once the window
      // elapses (~16ms tick cadence, 100ms coalesce window).
      await sleep(300);
      expect(seeks[seeks.length - 1]).toBe(7000);
      expect(seeks).not.toContain(6000);
    } finally {
      clock.dispose();
    }
  });
});

describe('PlaybackClock state guards', () => {
  it('ignores non-finite seek targets', () => {
    const { clock } = makeClock();
    try {
      clock.seek(2000);
      clock.seek(Number.NaN);
      clock.seek(Infinity);
      expect(clock.currentTimeMs).toBe(2000);
    } finally {
      clock.dispose();
    }
  });

  it('clamps negative and non-finite durations to zero', () => {
    const { clock } = makeClock(5000);
    try {
      clock.seek(3000);
      clock.setTotalDurationMs(-100);
      expect(clock.totalDurationMs).toBe(0);
      expect(clock.currentTimeMs).toBe(0);

      clock.setTotalDurationMs(Number.NaN);
      expect(clock.totalDurationMs).toBe(0);
      expect(clock.currentTimeMs).toBe(0);
    } finally {
      clock.dispose();
    }
  });

  it('shrinks currentTime when a positive duration shrinks below the playhead', () => {
    const { clock } = makeClock(10_000);
    try {
      clock.seek(8000);
      clock.setTotalDurationMs(4000);
      expect(clock.totalDurationMs).toBe(4000);
      expect(clock.currentTimeMs).toBe(4000);
    } finally {
      clock.dispose();
    }
  });

  it('ignores non-finite rates and clamps to the shared speed band', () => {
    const { clock } = makeClock();
    try {
      clock.setRate(1);
      clock.setRate(Number.NaN);
      expect(clock.playbackRate).toBe(1);

      clock.setRate(99);
      expect(clock.playbackRate).toBe(SPEED_MAX);
      clock.setRate(0.001);
      expect(clock.playbackRate).toBe(SPEED_MIN);
    } finally {
      clock.dispose();
    }
  });
});
