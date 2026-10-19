// ───────────────────────────────────────────────────────────────────────────
// TimelineGestureRegistry — the timeline's mid-gesture flag.
//
// snap_editor_timeline maintains an `isDragging` flag for the duration of
// every timeline gesture so conflicting controls can veto themselves —
// evidenced as `[TimelineHeader] onTapPlayButton no-op due to mid-dragging`
// (121-editor-and-media-upload-evidence §A.3). Play, undo, and sheet
// navigation must not fire while a trim, slip, reorder, scrub, or overlay
// drag is mid-flight: the gesture's commit lands on a stale document and
// the user's drag is silently hijacked.
//
// Timeline gestures run on the UI thread; they signal edges via `runOnJS`,
// so the flag lives on the JS thread as a plain module-level registry —
// exactly where the JS-side press handlers that must veto can read it.
// A set of gesture ids (not a boolean) keeps simultaneous touches honest:
// the flag clears only when every registered gesture has finalized.
//
// `onStart`/`onFinalize` pairing is the contract: mark on activation,
// clear on finalize (fires after success, fail, or cancel — RNGH always
// calls it). An `end` for an id that never began is a no-op.
// ───────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from 'react';

type GestureListener = (active: boolean) => void;

const activeGestureIds = new Set<string>();
const listeners = new Set<GestureListener>();

function notify(active: boolean) {
  for (const listener of listeners) listener(active);
}

/**
 * Mark a timeline gesture as in-flight. `id` must be stable for the life
 * of one gesture activation (e.g. `trim-start:${clip.id}`) and unique
 * enough that two simultaneous touches don't collide.
 */
export function beginTimelineGesture(id: string): void {
  const wasActive = activeGestureIds.size > 0;
  activeGestureIds.add(id);
  // Notify only on the idle→active transition — a second simultaneous
  // gesture doesn't change the flag's value.
  if (!wasActive) notify(true);
}

/**
 * Clear a timeline gesture. Called from `onFinalize` — success, fail, and
 * cancel all route here, so a cancelled drag can never wedge the flag.
 */
export function endTimelineGesture(id: string): void {
  if (!activeGestureIds.delete(id)) return;
  if (activeGestureIds.size === 0) notify(false);
}

/**
 * True while any timeline gesture is mid-flight. Controls that would
 * conflict with an in-flight gesture (play/pause, undo, sheet opens) read
 * this synchronously inside their press handlers — Snap's
 * "onTapPlayButton no-op due to mid-dragging" semantics.
 */
export function isTimelineGestureActive(): boolean {
  return activeGestureIds.size > 0;
}

/** Subscribe to mid-gesture transitions. Returns an unsubscribe fn. */
export function subscribeTimelineGestures(listener: GestureListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React subscription for controls that want a disabled affordance while a
 * gesture is mid-flight. Read `isTimelineGestureActive()` inside press
 * handlers for the veto itself — the hook is for paint only.
 */
export function useTimelineGestureActive(): boolean {
  const [active, setActive] = useState(isTimelineGestureActive());
  useEffect(() => subscribeTimelineGestures(setActive), []);
  return active;
}
