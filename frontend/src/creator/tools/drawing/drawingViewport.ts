import type { CreatorLayer } from '../../core/projectStore/composition';
export { fitCanvasViewport as fitDrawingViewport } from '../../engine/canvasGeometry';

export const DRAWING_REFERENCE_WIDTH = 360;
export type DrawLayer = Extract<CreatorLayer, { type: 'draw' }>;
export interface DrawingInputTransform {
  centerX: number;
  centerY: number;
  radians: number;
  scale: number;
  viewportScale: number;
  width: number;
  height: number;
}

/** Stable authoring units keep history intact when tools, safe areas or
 * orientation resize the viewport. Only presentation/gesture mapping changes. */
export function drawingAuthoringSize(layer: DrawLayer, aspectRatio: number) {
  const width = DRAWING_REFERENCE_WIDTH * layer.width;
  const height = (DRAWING_REFERENCE_WIDTH / aspectRatio) * layer.height;
  if (
    ![width, height, layer.scale, layer.rotation, layer.x, layer.y].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    layer.scale <= 0
  )
    throw new Error('Drawing geometry is unavailable');
  return { width, height };
}

export function drawingInputTransform(
  layer: DrawLayer,
  aspectRatio: number,
  viewportWidth: number,
): DrawingInputTransform {
  const size = drawingAuthoringSize(layer, aspectRatio);
  return {
    ...size,
    centerX: layer.x * viewportWidth,
    centerY: (layer.y * viewportWidth) / aspectRatio,
    radians: (layer.rotation * Math.PI) / 180,
    scale: layer.scale,
    viewportScale: viewportWidth / DRAWING_REFERENCE_WIDTH,
  };
}

/** The gesture surface itself stays untransformed. Invert the target layer's
 * center-origin rotation and scale into persisted layer-local authoring units. */
export function drawingPointFromViewport(x: number, y: number, transform: DrawingInputTransform) {
  'worklet';
  const dx = x - transform.centerX;
  const dy = y - transform.centerY;
  const divisor = transform.scale * transform.viewportScale;
  const cosine = Math.cos(transform.radians);
  const sine = Math.sin(transform.radians);
  return {
    x: (dx * cosine + dy * sine) / divisor + transform.width / 2,
    y: (-dx * sine + dy * cosine) / divisor + transform.height / 2,
  };
}

export function drawingPointIsInside(
  point: { x: number; y: number },
  transform: DrawingInputTransform,
) {
  'worklet';
  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    point.x >= -0.000001 &&
    point.y >= -0.000001 &&
    point.x <= transform.width + 0.000001 &&
    point.y <= transform.height + 0.000001
  );
}
