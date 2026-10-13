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
