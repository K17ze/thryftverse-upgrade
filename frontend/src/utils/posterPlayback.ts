// Playback-state helpers shared by the poster story viewer and the
// highlight viewer. Pure functions so the progression contract
// (segmented progress, auto-advance, veto rules) can be unit-tested
// without a device.
//
// Contract (Snapchat story-player managed layer):
//   - image/text frames advance on their authored durationMs;
//   - video frames advance when playback reaches the end — wall-clock
//     durationMs never cuts a video short;
//   - any managed layer above the media (sticker panel, share sheet,
//     options menu, confirm dialog, reply composer), a hold-pause, a
//     media error, or buffering vetoes auto-advance;
//   - progress for video frames tracks real playback position, not a
//     decorative timer.

/** End-of-video tolerance: timeUpdate ticks every ~200ms, so the last
 *  reported position can land a tick before the true duration. */
export const VIDEO_END_EPSILON_MS = 250;

/** Progress fraction for a video frame, clamped to 0..1.
 *  Returns 0 until the player reports a positive duration so the
 *  segment stays empty while metadata loads. */
export function videoFrameProgress(positionMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const p = positionMs / durationMs;
  if (!Number.isFinite(p)) return 0;
  return Math.min(1, Math.max(0, p));
}

/** True when playback has reached the end of a video frame. Requires a
 *  positive known duration so a zero-duration metadata gap never fires
 *  a spurious advance. */
export function didVideoReachEnd(positionMs: number, durationMs: number): boolean {
  return Number.isFinite(durationMs) && durationMs > 0 && positionMs >= durationMs - VIDEO_END_EPSILON_MS;
}

export interface AutoAdvanceVeto {
  /** Hold-to-pause (long-press) or any modal layer open above the media. */
  paused: boolean;
  /** Media failed to load — retry overlay is showing. */
  mediaError: boolean;
  /** Video is buffering — progression must not outrun playback. */
  buffering: boolean;
}

/** Whether the auto-advance timer is vetoed for the current frame. */
export function isAutoAdvanceBlocked(veto: AutoAdvanceVeto): boolean {
  return veto.paused || veto.mediaError || veto.buffering;
}

/** A story is live (shows "Nh left") only while it is active AND not yet
 *  expired. The archive endpoint returns expired stories under the
 *  archived bucket even though their status column stays 'active', so a
 *  status check alone would render a dishonest "0h left" pill. */
export function isStoryLive(story: { status: string; expiresAt: string }, nowMs: number): boolean {
  return story.status === 'active' && new Date(story.expiresAt).getTime() > nowMs;
}

/**
 * Honest completion rate: percentage of viewers who saw every frame.
 * Returns null when the story's true frame count is unknown — callers
 * must hide the metric rather than fabricate a denominator (the previous
 * implementation used the max frames any viewer reached, which reported
 * 100% completion whenever nobody finished the story).
 */
export function computeCompletionRate(
  viewers: ReadonlyArray<{ viewedFrameCount: number }>,
  totalFrameCount: number | null | undefined,
): number | null {
  if (!totalFrameCount || totalFrameCount <= 0) return null;
  if (viewers.length === 0) return 0;
  const completed = viewers.filter((v) => v.viewedFrameCount >= totalFrameCount).length;
  return Math.round((completed / viewers.length) * 100);
}
