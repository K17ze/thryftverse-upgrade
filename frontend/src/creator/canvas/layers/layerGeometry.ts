// ── Shared layer-geometry constants + worklet math ────────────────
// Single source of truth for the numeric contracts shared by the layer
// renderer, the selection handles, and the alignment-guide overlay.
// Extracted from CreatorCanvas.tsx — values are unchanged.

import { IconHitTarget } from '../../../theme/iconTokens';
import { Space } from '../../../theme/designTokens';

export const RAD_TO_DEG = 180 / Math.PI;
export const KEYFRAME_SEEK_JUMP_MS = 120;

export const SNAP_THRESHOLD = 0.02;
export const SAFE_MARGIN = 0.05;
export const ROTATION_SNAP_DEG = 15;
export const SMART_GUIDE_THRESHOLD_PX = 4;
export type LayerTrashTarget = { layerId: string; armed: boolean };

export function getLayerTrashBounds(canvasWidth: number, canvasHeight: number) {
  'worklet';
  const height = Math.min(IconHitTarget.preferred, canvasWidth, canvasHeight * 0.32);
  const width = Math.min(height + 2 * Space.md, canvasWidth);
  const bottom = Math.min(Space.lg, canvasHeight * 0.12);
  return { left: (canvasWidth - width) / 2, top: canvasHeight - height - bottom, width, height };
}

export function isOverLayerTrash(x: number, y: number, bounds: ReturnType<typeof getLayerTrashBounds>) {
  'worklet';
  const { left, top, width, height } = bounds;
  if (height <= 0) return false;
  const radius = height / 2;
  const dx = x - Math.max(left + radius, Math.min(x, left + width - radius));
  const dy = y - (top + radius);
  return dx * dx + dy * dy <= radius * radius;
}

export function normaliseDegrees(deg: number): number {
  'worklet';
  let result = deg % 360;
  if (result < 0) result += 360;
  return result;
}
