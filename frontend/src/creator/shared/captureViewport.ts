// ── CaptureViewport — shared capture-viewport geometry vocabulary ──
//
// Pure types shared by the capture feature (camera preview measurement) and
// the editor entry transitions in look/poster/studio, which position their
// crossfade frames against the same measured viewport contract. No React, no
// measurement — the measuring hook stays in creator/capture/CaptureViewport.

/** A screen-space rectangle measured from the live view. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The measured capture viewport.
 *
 * `viewRect` is the on-screen rectangle of the guide area (after safe-area
 * and chrome subtraction). `authoredAspectRatio` is the target aspect ratio
 * for the current capture mode (e.g. 9:16 for poster, 4:5 for look) — when
 * set, the guide frame is inset within `viewRect` to match that ratio so
 * the brackets describe the actual capture crop, not the available space.
 */
export interface CaptureViewport {
  /** Measured on-screen rect of the guide area (screen coordinates). */
  viewRect: Rect;
  /** Target aspect ratio (width / height) for the capture mode, if any. */
  authoredAspectRatio?: number;
}
