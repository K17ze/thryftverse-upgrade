/**
 * timecode — millisecond offset → `m:ss.t` display string.
 *
 * A timecode is how the editor *shows* a time, and the same string is needed by two different
 * layers: the Poster timeline UI (toolbar readout, ruler ticks, clip thumbnails, duration-gate
 * messages, keyframe scrub label) and `creator/core/a11y/CanvasAccessibilityLabels.ts`, which
 * speaks the same time to a screen reader. It used to be declared in
 * `creator/poster/timeline/TimelineTypes.ts`, which forced a capability file to import a feature
 * to describe a duration — the direction Design.md forbids ("anything two features need goes
 * below both of them"). The formatter now sits in the playback capability layer, beside the code
 * that turns timeline positions into media time (`TimelineProjector.ts`, `PlaybackClock.ts`).
 *
 * Two things this file deliberately does *not* own:
 * - the clip records and the timeline total stay with the timeline feature that computes them
 *   (`TimelineProjector`); this module formats a number it is given.
 * - the UI-thread copy of the format inside `creator/poster/timeline/Playhead.tsx`. That one is
 *   a Reanimated **worklet**: worklets run on the UI thread and cannot import a plain function,
 *   so it must stay a local implementation. It is written to produce the same string for every
 *   non-negative input; if this formatter's output changes, that worklet has to change with it.
 *
 * Negative input is clamped to zero. A negative offset is not a valid timecode, and the previous
 * version rendered one as a negative minutes field in a screen-reader label.
 */

/** Formats a millisecond offset as `m:ss.t` (tenths of a second). */
export function formatTimecode(ms: number): string {
  const clamped = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = clamped / 1000;
  const seconds = Math.floor(totalSeconds);
  const tenths = Math.floor((totalSeconds - seconds) * 10);
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenths}`;
}
