/**
 * Layer accent colors — shared across the poster/creator surfaces.
 *
 * Premium selection visuals use distinct accent colors per layer category:
 *   text → blue, sticker → purple, drawing → green, image → orange.
 *
 * Subtle but distinguishable, matching the CreatorLayersSheet type icons.
 * Extracted from CreatorCanvas.tsx and CreatorLayersSheet.tsx so that the
 * poster composition surface, the creator canvas, and the layers sheet all
 * share one source of truth for layer-type accent colouring.
 *
 * This file owns colour only. Which category a layer type belongs to — the thing the accent
 * colour, the layer-row icon and the screen-reader announcement all agree on — is declared with
 * the record it classifies, in `creator/core/projectStore/composition/layerCategories.ts`. The
 * spoken label (`getLayerCategoryLabel`) used to live here, which is what forced a capability
 * file (`creator/core/a11y/CanvasAccessibilityLabels.ts`) to import a feature for a record
 * description; it moved there.
 */
import type { CreatorLayer } from '../../../creator/core/projectStore/composition';
import { getLayerCategory } from '../../../creator/core/projectStore/composition/layerCategories';

// ── Accent colour constants ──────────────────────────────────────────
/** Text layers — blue. */
export const ACCENT_TEXT = '#3B82F6';
/** Sticker-type layers — purple. */
export const ACCENT_STICKER = '#8B5CF6';
/** Drawing layers — green. */
export const ACCENT_DRAWING = '#10B981';
/** Image / media / gif layers — orange. */
export const ACCENT_IMAGE = '#F59E0B';

/**
 * Returns the accent colour for a given layer type.
 *
 * Colour follows category, and the category is declared with the record it classifies
 * (creator/core/projectStore/composition/layerCategories.ts): text blue, drawing green, media
 * and gif orange, every sticker-type layer purple. This file used to carry its own 19-case
 * switch, which meant a new layer type had to be enumerated here as well as in the record and
 * in the label table. It cannot reach here unclassified: the category table is keyed by the
 * record's own union, so an unclassified layer type fails the typecheck.
 */
export function getLayerAccentColor(type: CreatorLayer['type']): string {
  switch (getLayerCategory(type)) {
    case 'text':
      return ACCENT_TEXT;
    case 'drawing':
      return ACCENT_DRAWING;
    case 'image':
    case 'gif':
      return ACCENT_IMAGE;
    case 'sticker':
      return ACCENT_STICKER;
    // A grading layer keeps the accent it has drawn today (the old `default:` branch returned the
    // text accent). Its classification is now correct in the record layer; changing its colour is
    // a visual decision that needs a render to justify it, and this pass renders nothing.
    case 'adjustment':
      return ACCENT_TEXT;
  }
}
