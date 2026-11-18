/** Half extents of a scaled, rotated media box's axis-aligned footprint. */
export function canvasItemHalfExtents(
  width: number,
  height: number,
  scale: number,
  rotationDegrees: number,
): { halfWidth: number; halfHeight: number } {
  'worklet';
  const radians = (rotationDegrees * Math.PI) / 180;
  const halfWidth = (width * scale) / 2;
  const halfHeight = (height * scale) / 2;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  return {
    halfWidth: cosine * halfWidth + sine * halfHeight,
    halfHeight: sine * halfWidth + cosine * halfHeight,
  };
}

/** Clamp the center while keeping oversized tiles centered on the board. */
export function clampCanvasItemCenter(position: number, canvasSize: number, halfExtent: number): number {
  'worklet';
  if (halfExtent * 2 >= canvasSize) return canvasSize / 2;
  return Math.max(halfExtent, Math.min(canvasSize - halfExtent, position));
}

export function clampCanvasItemPosition(
  x: number,
  y: number,
  canvasWidth: number,
  canvasHeight: number,
  width: number,
  height: number,
  scale: number,
  rotationDegrees: number,
): { x: number; y: number } {
  'worklet';
  const { halfWidth, halfHeight } = canvasItemHalfExtents(width, height, scale, rotationDegrees);
  return {
    x: clampCanvasItemCenter(x, canvasWidth, halfWidth),
    y: clampCanvasItemCenter(y, canvasHeight, halfHeight),
  };
}
