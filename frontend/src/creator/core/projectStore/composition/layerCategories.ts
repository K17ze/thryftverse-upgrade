/**
 * layerCategories — what a layer type *is*, said once.
 *
 * A layer type is a value of the document record (`CreatorLayer['type']`, declared in
 * ./layers.ts). Three separate consumers classify it: the accent colour a selection ring uses,
 * the icon a layer row shows, and the word a screen reader hears. Until now each one carried
 * its own copy of the answer — `getLayerCategoryLabel` and a 19-case accent switch lived in
 * `components/poster/shared/layerAccents.ts`, which is inside a feature, so
 * `creator/core/a11y/CanvasAccessibilityLabels.ts` had to import a feature file to describe a
 * record (the direction Design.md forbids).
 *
 * The classification belongs with the record it classifies. Adding a layer type here is a
 * compile-time error, not a runtime `default` branch, because the table is keyed by the record's
 * own union.
 *
 * A category is not a layer type and it is not a label for the user: `LayerCategory` is the
 * grouping the visuals and the announcements agree on; `getLayerCategoryLabel` is the spoken
 * word, and it is derived from the same table so the two cannot drift apart.
 */

import type { LayerType } from './layers';
import { namespaceT } from '../../../../i18n/i18n';

export type LayerCategory = 'text' | 'drawing' | 'image' | 'gif' | 'sticker' | 'adjustment';

/**
 * Every layer type, classified. `Record<LayerType, LayerCategory>` rather than a partial map:
 * a new layer type must be classified here before it can reach a canvas, and forgetting to do so
 * fails the typecheck instead of falling into a `default` branch in three different files.
 */
const LAYER_CATEGORY_BY_TYPE: Record<LayerType, LayerCategory> = {
  text: 'text',
  draw: 'drawing',
  media: 'image',
  gif: 'gif',
  // All sticker-type layers. Mirrors the grouping the backend's sticker projection and the
  // editor's sticker tools already use (creator/core/projectStore/compositionContract.ts
  // mapLayerTypeToStickerType, creator/capabilities/registry.ts INTERACTIVE_LAYER_TYPES).
  decorative: 'sticker',
  product: 'sticker',
  mention: 'sticker',
  look: 'sticker',
  vote: 'sticker',
  quiz: 'sticker',
  question: 'sticker',
  emojiSlider: 'sticker',
  countdown: 'sticker',
  music: 'sticker',
  link: 'sticker',
  location: 'sticker',
  hashtag: 'sticker',
  time: 'sticker',
  weather: 'sticker',
  // A grading layer is not a sticker: it carries `effects` scoped to media layers
  // (layers.ts AdjustmentLayerPayloadSchema), is evaluated on its own
  // (creator/core/playback/AdjustmentLayerEvaluator.ts) and is skipped by the layer renderer
  // (creator/canvas/layers/LayerRenderer.tsx:233). The word it used to get from a `default:`
  // branch here was "Sticker".
  adjustment: 'adjustment',
};

export function getLayerCategory(type: LayerType): LayerCategory {
  return LAYER_CATEGORY_BY_TYPE[type];
}

/** The spoken word for a layer, for announcements and context menus. */
export function getLayerCategoryLabel(type: LayerType): string {
  const t = namespaceT('creator');
  switch (getLayerCategory(type)) {
    case 'text':
      return t('a11yCanvas.layerKind.text');
    case 'drawing':
      return t('a11yCanvas.layerKind.drawing');
    case 'image':
      return t('a11yCanvas.layerKind.image');
    case 'gif':
      return t('a11yCanvas.layerKind.gif');
    case 'sticker':
      return t('a11yCanvas.layerKind.sticker');
    case 'adjustment':
      return t('a11yCanvas.layerKind.adjustment');
  }
}
