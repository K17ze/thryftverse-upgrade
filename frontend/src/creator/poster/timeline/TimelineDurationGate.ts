// ───────────────────────────────────────────────────────────────────────────
// TimelineDurationGate — the send-validity duration check.
//
// snap_editor_timeline gates sending on `isDurationValidForSend` and
// surfaces `showInvalidDurationAlertIfNeeded` when the timeline is outside
// the session's duration window (121-editor-and-media-upload-evidence §A.3).
// Without the gate, a user can trim a clip below the persisted contract's
// floor and only learn about it when the document sync is rejected.
//
// The bounds are NOT invented: the backend CreatorPageSchema enforces
// `durationMs: z.number().int().min(500).max(60_000)` per page — and a
// clip's wall-clock durationMs IS its page's durationMs (the projector and
// splitPageClip both write it that way). A clip outside [500ms, 60s]
// produces a page the API refuses to persist, so the send path must veto
// it here, client-side, with a human-readable reason.
//
// There is no total-timeline cap in the contract — the composition caps
// page count (10) and each page individually. Don't invent one.
//
// This module is pure and platform-free: it returns the verdict and the
// message; the caller decides how to surface it (toast, alert, disabled
// send button) — matching how the composer already routes user-visible
// notices through `show(...)`.
// ───────────────────────────────────────────────────────────────────────────

import type { PosterClip } from './TimelineTypes';
import { formatTimecode } from '../../core/playback/timecode';
import { namespaceT } from '../../../i18n/i18n';

/**
 * Minimum clip (page) duration for a sendable poster — the backend
 * CreatorPageSchema `durationMs.min(500)` floor.
 */
export const TIMELINE_CLIP_MIN_DURATION_MS = 500;
/**
 * Maximum clip (page) duration for a sendable poster — the backend
 * CreatorPageSchema `durationMs.max(60_000)` ceiling.
 */
export const TIMELINE_CLIP_MAX_DURATION_MS = 60_000;

export type DurationInvalidReason = 'empty' | 'clipTooShort' | 'clipTooLong';

export interface DurationValidity {
  /** True when the timeline can be sent/exported. */
  valid: boolean;
  /** Why the timeline is invalid — 'empty' | 'clipTooShort' | 'clipTooLong'. */
  reason: DurationInvalidReason | null;
  /** The offending clip's id (null for 'empty'). */
  clipId: string | null;
  /** The offending clip's wall-clock duration in ms (0 for 'empty'). */
  clipDurationMs: number;
}

const VALID: DurationValidity = {
  valid: true,
  reason: null,
  clipId: null,
  clipDurationMs: 0,
};

/**
 * Evaluate whether the timeline's clip durations fall inside the persisted
 * contract window. Mirrors Snap's `isDurationValidForSend` — returns a
 * structured verdict rather than a bare boolean so callers can present the
 * offending clip and the concrete bound that was crossed.
 *
 * Clips are evaluated in timeline order; the first violation wins (the
 * user fixes one thing at a time).
 */
export function evaluateDurationForSend(clips: PosterClip[]): DurationValidity {
  if (clips.length === 0) {
    return { valid: false, reason: 'empty', clipId: null, clipDurationMs: 0 };
  }
  for (const clip of clips) {
    const d = clip.durationMs;
    if (!Number.isFinite(d) || d < TIMELINE_CLIP_MIN_DURATION_MS) {
      return { valid: false, reason: 'clipTooShort', clipId: clip.id, clipDurationMs: d };
    }
    if (d > TIMELINE_CLIP_MAX_DURATION_MS) {
      return { valid: false, reason: 'clipTooLong', clipId: clip.id, clipDurationMs: d };
    }
  }
  return VALID;
}

/**
 * Snap's `isDurationValidForSend` — the boolean gate. Returns true when the
 * timeline may proceed through the send/export path.
 */
export function isDurationValidForSend(clips: PosterClip[]): boolean {
  return evaluateDurationForSend(clips).valid;
}

/**
 * Snap's `showInvalidDurationAlertIfNeeded` — returns the user-facing
 * alert message when the timeline is invalid, or null when it may send.
 * The caller surfaces the message through its own channel (the composer's
 * `show` toast); nothing here renders.
 */
export function invalidDurationAlertIfNeeded(clips: PosterClip[]): string | null {
  const verdict = evaluateDurationForSend(clips);
  if (verdict.valid) return null;
  switch (verdict.reason) {
    case 'empty':
      return namespaceT('creator')('poster.timelineGate.empty');
    case 'clipTooShort':
      return namespaceT('creator')('poster.timelineGate.clipTooShort', { min: formatTimecode(TIMELINE_CLIP_MIN_DURATION_MS) });
    case 'clipTooLong':
      return namespaceT('creator')('poster.timelineGate.clipTooLong', { max: formatTimecode(TIMELINE_CLIP_MAX_DURATION_MS) });
    default:
      return null;
  }
}
