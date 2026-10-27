import { normaliseDegrees, ROTATION_SNAP_DEG, SAFE_MARGIN, SNAP_THRESHOLD } from './layerGeometry';
import { clampScale, ROTATION_COMMIT_SNAP_DEG, snapScaleToTargets } from './layerTransformSnap';

export const PAN_PART = 1;
export const PINCH_PART = 2;
export const ROTATION_PART = 4;
export const HANDLE_RESIZE_PARTS = [8, 16, 32, 64] as const;
export const HANDLE_ROTATION_PART = 128;
export const HANDLE_PARTS = 8 | 16 | 32 | 64 | HANDLE_ROTATION_PART;
export const TRANSFORM_PARTS = PINCH_PART | ROTATION_PART | HANDLE_PARTS;
export const SCALE_PARTS = PINCH_PART | (HANDLE_PARTS & ~HANDLE_ROTATION_PART);

export interface LayerTransformValues { x: number; y: number; scale: number; rotation: number }
interface GroupPositionSource { x: { value: number }; y: { value: number }; width?: number; height?: number; scale?: number;
  pending?: { value: LayerTransformValues | null } }

/** Freeze the displayed group before another gesture can claim its drag channel. */
export function settleGroupPositions(registry: Record<string, GroupPositionSource>, owner: string,
  dx: number, dy: number, canvasWidth: number, canvasHeight: number, ownerScale: number) {
  'worklet';
  if (!registry[owner] || canvasWidth <= 0 || canvasHeight <= 0) return null;
  const positions: Array<{ id: string; x: number; y: number }> = [];
  for (const id of Object.keys(registry)) {
    const item = registry[id];
    let x = (item.x.value + (id === owner ? 0 : dx)) / canvasWidth;
    let y = (item.y.value + (id === owner ? 0 : dy)) / canvasHeight;
    if (!Number.isFinite(x) || !Number.isFinite(y) || item.width == null || item.height == null) return null;
    const scale = id === owner ? ownerScale : item.pending?.value?.scale ?? item.scale ?? 1;
    const halfW = item.width * scale / 2, halfH = item.height * scale / 2;
    if (Math.abs(x - 0.5) < SNAP_THRESHOLD) x = 0.5;
    if (Math.abs(y - 0.5) < SNAP_THRESHOLD) y = 0.5;
    const minX = Math.max(SAFE_MARGIN, halfW), maxX = Math.min(1 - SAFE_MARGIN, 1 - halfW);
    const minY = Math.max(SAFE_MARGIN, halfH), maxY = Math.min(1 - SAFE_MARGIN, 1 - halfH);
    positions.push({ id, x: minX > maxX ? 0.5 : Math.max(minX, Math.min(maxX, x)),
      y: minY > maxY ? 0.5 : Math.max(minY, Math.min(maxY, y)) });
  }
  return positions;
}
export interface LayerManipulation {
  revision: number;
  active: number;
  participants: number;
  cancelled: boolean;
  origin: LayerTransformValues;
}

export function beginLayerManipulation(current: LayerManipulation, part: number, values: LayerTransformValues): LayerManipulation {
  'worklet';
  if (current.active === 0) return { revision: current.revision + 1, active: part, participants: part, cancelled: false, origin: values };
  // A handle edits a single transform with one pointer. It cannot safely
  // share ownership with another handle or a body pan/pinch/rotation.
  if (current.cancelled || (current.active & part) !== 0 || (part & HANDLE_PARTS) !== 0
    || (current.participants & HANDLE_PARTS) !== 0) return current;
  return { ...current, active: current.active | part, participants: current.participants | part };
}

export function finishLayerManipulation(current: LayerManipulation, part: number, success: boolean): LayerManipulation {
  'worklet';
  if ((current.active & part) === 0) return current;
  return { ...current, active: current.active & ~part, cancelled: current.cancelled || !success };
}

/** Settle the complete manipulation on the UI thread before dispatching its document write. */
export function settleLayerManipulation(
  values: LayerTransformValues,
  participants: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
  originScale: number = values.scale,
  allowScaleSnap = true,
) {
  'worklet';
  const next = { ...values };
  let snapped = false;
  let scaleSnapped = false;
  if ((participants & TRANSFORM_PARTS) !== 0) {
    next.scale = clampScale(values.scale);
    if ((participants & SCALE_PARTS) !== 0) {
      const scaleSnap = snapScaleToTargets(next.scale, {
        width, height, canvasWidth, canvasHeight,
        centerX: values.x, centerY: values.y,
      }, originScale, allowScaleSnap);
      if (scaleSnap.target && scaleSnap.scale !== next.scale) {
        next.scale = scaleSnap.scale;
        snapped = true;
        scaleSnapped = true;
      }
    }
    next.rotation = normaliseDegrees(values.rotation);
    const nearest = Math.round(next.rotation / ROTATION_SNAP_DEG) * ROTATION_SNAP_DEG;
    if (Math.abs(next.rotation - nearest) < ROTATION_COMMIT_SNAP_DEG) {
      const rotation = nearest % 360;
      snapped = rotation !== next.rotation;
      next.rotation = rotation;
    }
  }
  if ((participants & PAN_PART) !== 0 && canvasWidth > 0 && canvasHeight > 0) {
    let x = values.x / canvasWidth;
    let y = values.y / canvasHeight;
    const halfW = width * next.scale / 2;
    const halfH = height * next.scale / 2;
    if (Math.abs(x - 0.5) < SNAP_THRESHOLD) { x = 0.5; snapped = true; }
    else if (Math.abs(x - halfW) < SNAP_THRESHOLD) { x = halfW; snapped = true; }
    else if (Math.abs(x - (1 - halfW)) < SNAP_THRESHOLD) { x = 1 - halfW; snapped = true; }
    if (Math.abs(y - 0.5) < SNAP_THRESHOLD) { y = 0.5; snapped = true; }
    else if (Math.abs(y - halfH) < SNAP_THRESHOLD) { y = halfH; snapped = true; }
    else if (Math.abs(y - (1 - halfH)) < SNAP_THRESHOLD) { y = 1 - halfH; snapped = true; }
    // Oversized objects stay centered instead of being forced beyond one edge.
    const minX = Math.max(SAFE_MARGIN, halfW), maxX = Math.min(1 - SAFE_MARGIN, 1 - halfW);
    const minY = Math.max(SAFE_MARGIN, halfH), maxY = Math.min(1 - SAFE_MARGIN, 1 - halfH);
    next.x = (minX > maxX ? 0.5 : Math.max(minX, Math.min(maxX, x))) * canvasWidth;
    next.y = (minY > maxY ? 0.5 : Math.max(minY, Math.min(maxY, y))) * canvasHeight;
  }
  return { values: next, snapped, scaleSnapped };
}
