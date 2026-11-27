/**
 * Changing the canvas format is a composition operation, not a canvas field write.
 *
 * A layer box is normalized per axis: its rendered shape is
 * (width × canvasWidth) by (height × canvasHeight), and canvasWidth / canvasHeight IS the
 * document's aspect ratio. So writing a new `canvas.aspectRatio` on its own silently re-scales
 * one axis of every layer in the document. Concretely: a 4:5 photograph authored to fit a 9:16
 * frame carries width 1, height 0.7031; change the format to 1:1 and it renders at 1.42:1 —
 * a portrait photograph squashed into a landscape. Nothing warns the author and nothing undoes
 * it, because from the document's point of view only the canvas changed.
 *
 * This module is the only place that answers a format change. It re-authorises the geometry of
 * the whole document so each layer keeps the shape its author gave it, keeps its place relative
 * to the frame, and stays inside the frame when it was inside before.
 *
 * The aspect-preserving step falls out of the model rather than being chosen: to keep
 * (width·canvasWidth)/(height·canvasHeight) constant while canvasWidth/canvasHeight changes,
 * width must move by the inverse of that change and height must not move at all. Every other
 * quantity — text wrap width, keyframed scale tracks, object pins resolved from a target
 * layer's box — follows from those two numbers, so keyframes and pins are deliberately left
 * describing the same motion and the same anchor.
 *
 * Then the authored *intent* decides what happens to fit. Two intents already exist in the
 * media contract (`entryMedia.ts`: `fitNatural` fits an asset inside its allotted frame, a
 * camera capture carries authored full-bleed framing), so a resize must respect both:
 *
 * 1. A layer covering the frame keeps covering it — the box keeps its shape and grows enough to
 *    span the new frame, and the renderer re-crops inside it. This is what changing a crop means
 *    in every reference creation flow: the media stays put, the frame window moves.
 * 2. A layer an auto-layout placed inside the frame keeps its size and its relative place, is
 *    nudged the minimum distance needed to stay inside, and is shrunk — uniformly, so the shape
 *    survives — only when the box is larger than the new frame outright.
 * 3. A layer a person placed by hand, or a layer bleeding off an edge on purpose, is left exactly
 *    where it was authored. `manuallyPositioned` already means "auto-layout must not silently move
 *    this object", and a resize has no stronger claim to move it than an auto-layout does.
 *
 * A layer's own `scale` is never repurposed to carry a resize: it is a separately authored
 * property that the transform clamps and the gesture system writes, and mixing a frame resize
 * into it would make the author's scale no longer mean what the author set.
 *
 * Draw layers need no payload rewrite, and that is worth stating because their geometry looks
 * aspect-dependent at first glance. A stroke is persisted normalized 0–1 to its drawing canvas
 * (`drawingTypes.ts`, `drawingDocumentAdapter.compositionDrawingStrokes`), and its width is
 * restored proportionally to whatever canvas the workspace opens it at
 * (`drawingWidthScale(stroke.sourceWidth, …)`). That canvas is `drawingAuthoringSize` =
 * 360·layer.width by (360/aspectRatio)·layer.height — so an aspect-preserving resize scales it
 * by exactly one factor on both axes (the box contributes `a1/a2`, the aspect contributes
 * `a1/a2`), which is a uniform scale. A drawing therefore reproduces with the same proportions at
 * the same on-canvas size, stroke weights included, with nothing in its payload touched.
 */
import {
  CREATOR_CANVAS_ASPECT_LIMITS,
  CREATOR_LAYER_GEOMETRY_LIMITS,
} from '../../../../../../packages/domain/creatorCompositionVocabulary';
import type { CreatorDocument } from './document';
import type { CreatorLayer } from './layers';

/** Below this the two formats are the same frame, so a "resize" has nothing to re-authorise. */
const SAME_FORMAT_EPSILON = 1e-4;
/** Authored boxes sit exactly on the frame edge, so inside-tests need a hair of tolerance. */
const FRAME_EDGE_EPSILON = 1e-6;
/**
 * A format change and its undo must land back where the author started. Multiplying by a ratio
 * and then by its inverse is not exact in binary floating point, and a drifting 1e-13 is enough
 * to make an unchanged draft look dirty. Geometry is quantised to a precision no renderer can
 * see (1e-9 of a normalized canvas is far below a device pixel) so a round trip is clean.
 */
const GEOMETRY_PRECISION = 1e9;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function quantise(value: number): number {
  return Math.round(value * GEOMETRY_PRECISION) / GEOMETRY_PRECISION;
}

/** True when both values describe the same frame, or either is unusable. */
export function isSameCanvasFormat(current: number, next: number): boolean {
  if (!Number.isFinite(current) || !Number.isFinite(next) || next <= 0) return true;
  return Math.abs(current - next) < SAME_FORMAT_EPSILON;
}

/**
 * The frame a layer actually occupies in normalized canvas units — box size with the authored
 * scale folded in. The renderer, the selection handles, the smart guides and the trash zone all
 * measure this footprint; a resize has to measure the same one or it will move layers the author
 * can see are elsewhere.
 */
function authoredFootprint(layer: CreatorLayer) {
  const width = Math.abs(layer.width * layer.scale);
  const height = Math.abs(layer.height * layer.scale);
  return {
    width,
    height,
    left: layer.x - width / 2,
    right: layer.x + width / 2,
    top: layer.y - height / 2,
    bottom: layer.y + height / 2,
  };
}

type Footprint = ReturnType<typeof authoredFootprint>;

function coversFrame(footprint: Footprint): boolean {
  return (
    footprint.left <= FRAME_EDGE_EPSILON &&
    footprint.right >= 1 - FRAME_EDGE_EPSILON &&
    footprint.top <= FRAME_EDGE_EPSILON &&
    footprint.bottom >= 1 - FRAME_EDGE_EPSILON
  );
}

function sitsInsideFrame(footprint: Footprint): boolean {
  return (
    footprint.left >= -FRAME_EDGE_EPSILON &&
    footprint.right <= 1 + FRAME_EDGE_EPSILON &&
    footprint.top >= -FRAME_EDGE_EPSILON &&
    footprint.bottom <= 1 + FRAME_EDGE_EPSILON
  );
}

/**
 * Keep the result inside the document's own geometry bounds. The factor is applied to both axes
 * at once so the shape survives; if no single factor can satisfy both bounds (a shape whose
 * aspect is extreme against the frame it is being moved to), each axis is clamped on its own —
 * a small shape error beats a document the schema will reject on load.
 */
function withinGeometryBounds(width: number, height: number) {
  const lower = Math.max(
    CREATOR_LAYER_GEOMETRY_LIMITS.width.min / width,
    CREATOR_LAYER_GEOMETRY_LIMITS.height.min / height,
  );
  const upper = Math.min(
    CREATOR_LAYER_GEOMETRY_LIMITS.width.max / width,
    CREATOR_LAYER_GEOMETRY_LIMITS.height.max / height,
  );
  if (lower > upper) {
    return {
      width: clamp(width, CREATOR_LAYER_GEOMETRY_LIMITS.width.min, CREATOR_LAYER_GEOMETRY_LIMITS.width.max),
      height: clamp(height, CREATOR_LAYER_GEOMETRY_LIMITS.height.min, CREATOR_LAYER_GEOMETRY_LIMITS.height.max),
    };
  }
  const factor = clamp(1, lower, upper);
  return { width: width * factor, height: height * factor };
}

function resizeLayer(layer: CreatorLayer, widthFactor: number): CreatorLayer {
  const authored = authoredFootprint(layer);
  if (!Number.isFinite(authored.width) || !Number.isFinite(authored.height) || authored.width <= 0 || authored.height <= 0) {
    return layer;
  }
  const isCovering = coversFrame(authored);
  // A hand-placed object is treated like a bleed: the frame changes around it, it does not move.
  // `manuallyPositioned` is already the app's signal for "auto-layout must not silently move
  // this object" (set by every drag, multi-select and pin path); a resize has no stronger claim.
  const isAutoComposedInside = !isCovering && !layer.manuallyPositioned && sitsInsideFrame(authored);

  // A covering layer must still span the new frame; everything else is left at the size the
  // author gave it.
  const coverageFactor = isCovering
    ? Math.max(1 / (authored.width * widthFactor), 1 / authored.height)
    : 1;

  let width = authored.width * widthFactor * coverageFactor;
  let height = authored.height * coverageFactor;

  let x = layer.x;
  let y = layer.y;

  if (isAutoComposedInside) {
    // A box bigger than the new frame cannot be nudged into it. Shrink uniformly so the shape
    // survives, then bring it back inside.
    const fitFactor = Math.min(1, 1 / width, 1 / height);
    width *= fitFactor;
    height *= fitFactor;
    x = width <= 1 ? clamp(x, width / 2, 1 - width / 2) : 0.5;
    y = height <= 1 ? clamp(y, height / 2, 1 - height / 2) : 0.5;
  }

  const bounded = withinGeometryBounds(width, height);
  width = bounded.width;
  height = bounded.height;

  /**
   * A format change steep enough that a shape-preserving box cannot also span the new frame.
   * Preserving the shape would leave a full-bleed background with the canvas showing through
   * it, which is a worse promise than the one the author made. Coverage wins here, and the
   * media re-crops inside the frame — a frame-filling box is always inside the authoring bounds
   * for a layer that could cover in the first place, since covering requires width × scale ≥ 1.
   */
  if (isCovering && !coversFrame({ width, height, left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 })) {
    width = 1 / Math.abs(layer.scale);
    height = 1 / Math.abs(layer.scale);
  }

  const nextWidth = quantise(width / layer.scale);
  const nextHeight = quantise(height / layer.scale);
  const nextX = quantise(x);
  const nextY = quantise(y);

  if (
    nextWidth === layer.width &&
    nextHeight === layer.height &&
    nextX === layer.x &&
    nextY === layer.y
  ) {
    return layer;
  }

  return { ...layer, width: nextWidth, height: nextHeight, x: nextX, y: nextY };
}

/**
 * Resize a document to a new canvas format and re-authorise every layer on every page so the
 * composition the author made survives the change.
 *
 * Returns the same document instance when there is nothing to do — the same format, an unusable
 * ratio, or a ratio outside the canvas bounds the app authors at. Callers may compare identity
 * to decide whether the change is worth recording in history.
 */
export function resizeDocumentAspect(
  document: CreatorDocument,
  nextAspectRatio: number,
): CreatorDocument {
  const current = document.canvas.aspectRatio;
  if (
    isSameCanvasFormat(current, nextAspectRatio) ||
    nextAspectRatio < CREATOR_CANVAS_ASPECT_LIMITS.min ||
    nextAspectRatio > CREATOR_CANVAS_ASPECT_LIMITS.max
  ) {
    return document;
  }

  const widthFactor = current / nextAspectRatio;

  return {
    ...document,
    canvas: { ...document.canvas, aspectRatio: quantise(nextAspectRatio) },
    pages: document.pages.map((page) => ({
      ...page,
      layers: page.layers.map((layer) => resizeLayer(layer, widthFactor)),
    })),
  };
}

/**
 * The rendered shape a layer carries: its footprint on the canvas in real pixels, which is what
 * a reader sees and what must survive a resize. Exported so the parity is assertable instead of
 * reasoned about.
 */
export function layerRenderedSize(
  layer: CreatorLayer,
  canvasWidth: number,
  canvasHeight: number,
) {
  return {
    width: Math.abs(layer.width * layer.scale) * canvasWidth,
    height: Math.abs(layer.height * layer.scale) * canvasHeight,
  };
}
