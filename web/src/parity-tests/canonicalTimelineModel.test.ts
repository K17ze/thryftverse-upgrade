import { describe, expect, it } from "vitest";
import {
  MAX_FRAME_DURATION_MS,
  MIN_FRAME_DURATION_MS,
  computeTimelinePageStarts,
  normalizeFrameDuration,
  resolveAudioPreviewVolume,
  resolveAudioSourceTimeMs,
  resolveVideoTimelineDuration,
  resolveAbsoluteTimelineRange,
} from "../lib/creator/canonicalTimelineModel";

describe("canonical timeline model", () => {
  it("normalizes invalid and out-of-contract frame durations", () => {
    expect(normalizeFrameDuration(Number.NaN)).toBe(5000);
    expect(normalizeFrameDuration(-1)).toBe(MIN_FRAME_DURATION_MS);
    expect(normalizeFrameDuration(90_000)).toBe(MAX_FRAME_DURATION_MS);
  });

  it("uses video trim and constant speed as the frame span", () => {
    expect(resolveVideoTimelineDuration({ pageDurationMs: 5000, videoDurationMs: 10_000, trimStartMs: 1000, trimEndMs: 9000, speed: 2 })).toBe(4000);
  });

  it("keeps saved overlay ranges in absolute sequence coordinates on later pages", () => {
    expect(resolveAbsoluteTimelineRange({ startMs: 7000, endMs: 9000 }, 5000, 5000, 10_000)).toEqual({ startMs: 7000, endMs: 9000 });
    expect(resolveAbsoluteTimelineRange(null, 5000, 5000, 10_000)).toEqual({ startMs: 5000, endMs: 10_000 });
    expect(resolveAbsoluteTimelineRange({ startMs: 70_000, endMs: 85_000 }, 60_000, 60_000, 120_000)).toEqual({ startMs: 70_000, endMs: 85_000 });
  });

  it("matches native page starts when a supported transition overlaps two frames", () => {
    const pages = [
      { durationMs: 5000, transitionId: "fade", transitionDurationMs: 500 },
      { durationMs: 5000 },
    ];
    const starts = computeTimelinePageStarts(pages);
    expect(starts).toEqual([0, 4500]);
    expect(resolveAbsoluteTimelineRange(null, starts[1]!, 5000, 9500)).toEqual({ startMs: 4500, endMs: 9500 });
  });

  it("normalizes malformed absolute layer ranges against the sequence bounds", () => {
    expect(resolveAbsoluteTimelineRange({ startMs: 9000, endMs: 100 }, 5000, 5000, 10_000)).toEqual({ startMs: 9000, endMs: 9200 });
  });

  it("maps local timeline time to the trimmed audio source", () => {
    const range = { startMs: 1000, endMs: 4000 };
    expect(resolveAudioSourceTimeMs({ localTimeMs: 2500, range, trimStartMs: 500 })).toBe(2000);
    expect(resolveAudioSourceTimeMs({ localTimeMs: 500, range, startOffsetMs: 100 })).toBe(100);
    expect(resolveAudioSourceTimeMs({ localTimeMs: 9000, range, trimStartMs: 500 })).toBe(3500);
  });

  it("applies track, master, and fade levels at the current timeline position", () => {
    const range = { startMs: 0, endMs: 4000 };
    expect(resolveAudioPreviewVolume({ localTimeMs: 1000, range, trackVolume: 0.8, masterVolume: 0.5, fadeInMs: 2000 })).toBeCloseTo(0.2);
    expect(resolveAudioPreviewVolume({ localTimeMs: 3500, range, trackVolume: 1, masterVolume: 1, fadeOutMs: 2000 })).toBeCloseTo(0.25);
    expect(resolveAudioPreviewVolume({ localTimeMs: 2000, range, trackVolume: 5, masterVolume: 1 })).toBe(1);
  });
});
