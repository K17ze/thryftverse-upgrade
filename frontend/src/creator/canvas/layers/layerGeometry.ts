// ── Shared layer-geometry constants + worklet math ────────────────
// Single source of truth for the numeric contracts shared by the layer
// renderer, the selection handles, and the alignment-guide overlay.
// Extracted from CreatorCanvas.tsx — values are unchanged.

export const RAD_TO_DEG = 180 / Math.PI;
export const KEYFRAME_SEEK_JUMP_MS = 120;

export const SNAP_THRESHOLD = 0.02;
export const SAFE_MARGIN = 0.05;
export const ROTATION_SNAP_DEG = 15;
export const SMART_GUIDE_THRESHOLD_PX = 4;
// Drag-to-trash: the hot-zone is a small bottom-centre pill, NOT a
// full-width strip. The previous 0.85 threshold armed delete across the
// whole bottom 15% of the canvas — exactly where normal caption/tag
// placement lives. The zone now mirrors the rendered pill affordance:
// the bottom ~10% band, restricted to the centre 40% of the width.
export const TRASH_ZONE_X_RADIUS = 0.2;
export const TRASH_ZONE_Y_MIN = 0.9;

export function normaliseDegrees(deg: number): number {
  'worklet';
  let result = deg % 360;
  if (result < 0) result += 360;
  return result;
}
