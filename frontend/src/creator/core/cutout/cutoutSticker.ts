/**
 * cutoutSticker — confirmed cutout → first-class sticker entity.
 *
 * Benchmark (`snap_editor_scissor_tool`, research doc 121 §A.7): Snap's
 * scissor tool ends with `stickerFromNativeSticker` → `createStickerEntity`
 * → `customStickerPastingProvider` — the cutout lands on the canvas as
 * its own movable sticker, not as a mutation of the source photo.
 *
 * The entity seam in this codebase is the `CreatorLayer` union
 * (`core/projectStore/composition`) inserted through `addLayer` /
 * `addLayerToPage`. A cutout sticker is a `media` layer that:
 *   - carries the ORIGINAL image URI (never replaced — §8.3),
 *   - carries the alpha-mask reference (`maskRef`) so the render
 *     pipeline (MediaLayerContent / SkiaVideoLayerContent) composites
 *     the subject non-destructively,
 *   - sizes itself to the cutout's opaque bounds so the pasted sticker
 *     frames the subject instead of the full photo.
 *
 * CONSTRAINT — read before adopting in a composer:
 *   `useLayerOps.addLayer` rejects a second media layer on `poster`
 *   documents (the timeline projector and export bake only the first
 *   media layer). On poster docs the confirmed cutout must keep the
 *   current behaviour — `maskRef` applied to the source media layer.
 *   This factory is the paste seam for document types that allow
 *   multiple media layers (e.g. look), and the audit trail both paths
 *   share: provenance rides on the MaskRef (`modelVersion`).
 */
import { makeStableId } from '../../../utils/createStableId';
import type { CreatorLayer } from '../projectStore/composition';
import { baseLayer } from '../projectStore/composition/baseLayer';
import type { AlphaBounds } from './maskRefinement';
import type { CutoutResult } from './CutoutService';

/** Default on-canvas footprint for a pasted cutout (normalized). */
const STICKER_DEFAULT_WIDTH = 0.5;
const STICKER_MIN_DIM = 0.05;
const STICKER_MAX_DIM = 1;

export interface CutoutStickerOptions {
  /**
   * Aspect ratio (width / height) of the kept region — pass
   * `maskBounds(mask)` scaled into image space when available so the
   * sticker frames the subject. Falls back to `fallbackAspect`.
   */
  contentAspect?: number;
  /** Aspect of the source image, used when `contentAspect` is unknown. */
  fallbackAspect?: number;
  /** Normalized width of the pasted sticker. Defaults to 0.5. */
  width?: number;
}

function clampDim(value: number): number {
  return Math.min(STICKER_MAX_DIM, Math.max(STICKER_MIN_DIM, value));
}

/**
 * Derive the opaque-bounds aspect (w/h) of a mask region. Returns null
 * for degenerate bounds so callers fall back to the image aspect.
 */
export function cutoutContentAspect(
  bounds: AlphaBounds | null,
): number | null {
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
  return bounds.width / bounds.height;
}

/**
 * Build a `media` CreatorLayer that pastes a confirmed cutout onto the
 * canvas as its own entity — centred, unrotated, sized to the subject.
 *
 * `addLayerToPage` re-assigns zIndex to maxZ + 1 on insert, so the
 * sticker lands on top. The layer is schema-valid: it satisfies
 * `CreatorLayerSchema` including the media payload requirements.
 *
 * The sticker keeps the non-destructive contract: `payload.mediaUri` is
 * the original image, the alpha lives in `maskRef`, and nothing about
 * the source layer is touched.
 */
export function buildCutoutStickerLayer(
  result: CutoutResult,
  options: CutoutStickerOptions = {},
): CreatorLayer {
  const aspect =
    options.contentAspect && options.contentAspect > 0
      ? options.contentAspect
      : options.fallbackAspect && options.fallbackAspect > 0
        ? options.fallbackAspect
        : 1;
  const width = clampDim(options.width ?? STICKER_DEFAULT_WIDTH);
  const height = clampDim(width / aspect);

  // The pose is the record layer's own; only what a cutout genuinely authors —
  // its measured size, its mask, and its media — is written here.
  return {
    ...baseLayer(makeStableId('cutout'), 10), // addLayerToPage re-assigns to maxZ + 1
    type: 'media',
    width,
    height,
    maskRef: result.maskRef?.uri,
    payload: {
      mediaUri: result.uri,
      mediaType: 'image',
      // contain — the masked subject must never be cover-cropped.
      contentFit: 'contain',
      opacity: 1,
    },
  } as CreatorLayer;
}
