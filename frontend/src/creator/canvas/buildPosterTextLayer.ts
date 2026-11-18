/**
 * buildPosterTextLayer — factory for the composer's direct-on-canvas
 * caption DRAFT (Snapchat/Instagram pattern: tapping Text opens the
 * in-place editor over a template layer at canvas center). The draft is
 * not committed to the document — the canvas stage renders it for the
 * editor and a non-empty commit lands it as ONE addLayer (fitted box),
 * while an empty dismiss leaves no layer and no history entry.
 *
 * Extracted from PosterComposerScreen's `handleAddText`.
 */
import { makeStableId } from '../../utils/createStableId';
import type { CreatorLayer } from '../core/projectStore/composition';
import { baseLayer } from '../core/projectStore/composition/baseLayer';

/**
 * Returns a new draft text layer: centered, 70% wide, white "clean"
 * style, empty text. The committed layer's box is refitted to the
 * measured text at confirm time. `addLayerToPage` re-assigns zIndex to
 * maxZ + 1 on insert.
 */
export function buildPosterTextLayer(): CreatorLayer {
  // The pose is the record layer's own defaults — the draft is centered because
  // that is where a new layer lands. What this draft authors is its own box:
  // 70% wide, 12% tall, refitted to the measured text when the edit commits.
  const newLayer: CreatorLayer = {
    ...baseLayer(makeStableId('text'), 10), // addLayerToPage re-assigns to maxZ + 1
    type: 'text',
    width: 0.7,
    height: 0.12,
    payload: {
      text: '',
      textStyle: 'clean',
      fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
      textColor: '#ffffff',
      alignment: 'center',
      opacity: 1,
    },
  } as CreatorLayer;
  return newLayer;
}
