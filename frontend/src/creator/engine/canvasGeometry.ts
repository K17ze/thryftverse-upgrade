/** Fit an authored canvas without changing its aspect ratio. The returned
 * origin belongs to the containing viewport, not the normalized document. */
export function fitCanvasViewport(width: number, height: number, aspectRatio: number) {
  if (
    ![width, height, aspectRatio].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    aspectRatio <= 0
  )
    return null;
  const fittedWidth = Math.min(width, height * aspectRatio);
  const fittedHeight = fittedWidth / aspectRatio;
  return {
    width: fittedWidth,
    height: fittedHeight,
    left: (width - fittedWidth) / 2,
    top: (height - fittedHeight) / 2,
  };
}

/** Fit inside the workspace rails while keeping the document coordinate space fixed. */
export function fitEditorCanvasViewport(
  width: number, height: number, aspectRatio: number,
  top: number, bottom: number, side: number,
) {
  if (![top, bottom, side].every(value => Number.isFinite(value) && value >= 0)) return null;
  const fit = fitCanvasViewport(width - side * 2, height - top - bottom, aspectRatio);
  return fit ? { ...fit, left: fit.left + side, top: fit.top + top } : null;
}

export function normalizedPointInsideCanvas(
  point: { x: number; y: number },
  frame: { x: number; y: number; width: number; height: number },
) {
  const { x, y, width, height } = frame;
  if (![point.x, point.y, x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null;
  }
  const dx = point.x - x;
  const dy = point.y - y;
  return dx < 0 || dy < 0 || dx > width || dy > height ? null : { x: dx / width, y: dy / height };
}
