import { makeStableId } from '../../../utils/createStableId';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../projectStore/composition';

export interface CreatorTemplate {
  id: string;
  name: string;
  type: 'look' | 'poster';
  description: string;
  category: 'featured' | 'announcement' | 'interactive' | 'story' | 'editorial' | 'sale' | 'moodboard';
  /** Optional style tags used to sort templates by user preferences. */
  styleTags?: string[];
  build: () => CreatorDocument;
}

/**
 * The record layer's layer pose, with its default size taken back off.
 *
 * Under the name the template files already call it, so nothing here changes
 * shape: a template spreads the pose and then authors `width` and `height`
 * itself, because a template that inherited a size would be describing a
 * composition while ignoring the composition it is describing. The pose is
 * defined once, in `creator/core/projectStore/composition/baseLayer.ts`, beside
 * the version that carries the default box — this file used to carry a second
 * copy of it, which is how two layer defaults came to exist in one department.
 */
export { baseLayerPose as baseLayer } from '../projectStore/composition/baseLayer';

export function page(layers: CreatorLayer[], durationMs?: number): CreatorPage {
  return { id: makeStableId('page'), layers, durationMs };
}
