/**
 * cameraEffects — the camera lens grammar: which lenses exist, and what a lens means
 * everywhere it is honoured.
 *
 * A lens is a capture intent. What makes it a grammar rather than a component's private
 * list is that its value is written into a document: `mediaBuilders` persists a media
 * layer's effect node from it, the live viewfinder and the lens tiles bake a LUT from it,
 * the review image grades with it, and the backend compositor resolves the same node. The
 * mapping is therefore the document layer's business, and it lives here, in the creator
 * capability layer, beside the record that carries the field (`composition/entryMedia.ts`)
 * and the builder that decides which capture fields survive (`composition/mediaBuilders.ts`).
 *
 * The feature keeps the rail. Order, labels and the legacy icon metadata stay in
 * `creator/camera/CameraEffectBar.tsx`: which lens a shop sees first, and what it is called,
 * are presentation decisions, and nothing outside the camera cares about them.
 *
 * Why the ids and their look cannot be declared where they were declared before:
 * - `CameraEffectId` was declared inside `CameraEffectBar.tsx`, a component file. A record
 *   layer that wanted to type the field had to import a feature component, which the
 *   boundary instrument counts as an inverted edge (measured 18 → 19 when tried).
 * - `EFFECT_TO_FILTER` pointed its values at `ImageFilter`, a 43-name union declared in
 *   `components/poster/filters/filterConfig.ts` — a Poster feature's UI configuration, which
 *   implemented 10 of those names. That file is gone: no production file in the tree imported
 *   it, and the filter rail both editors render is built from the shared catalog. Now every
 *   value is a `NamedFilterId` from the contract that owns the recipe table, so a lens may not
 *   name a look the pipeline does not implement, and no layer has to reach into a feature to
 *   find a look.
 *
 * `cameraEffectNodes` is the single bridge from a lens to a persisted effect node. It is
 * what the viewfinder compiles, what the lens tiles compile, and what `mediaBuilders`
 * writes. Before this file, the preview path used the map while the document path wrote the
 * lens id verbatim, and a test asserted the two coincided.
 */
import {
  FILTER_PRESET_MATRICES,
  IDENTITY_MATRIX,
} from '../../../../modules/thryft-media-export/src/filterMatrices';
import {
  IDENTITY_FILTER_ID,
  type NamedFilterId,
} from '../../../../modules/thryft-media-export/src/namedFilters';

/**
 * The camera lens set. 'none' is the identity — it is a lens the rail shows, not an effect,
 * and it writes no effect node anywhere.
 */
export const CAMERA_EFFECT_IDS = [
  'none',
  'vintage',
  'noir',
  'vivid',
  'warm',
  'cool',
  'fade',
  // Instagram classic catalog ports. These are separate lens ids because the rail presents
  // them as its own choices; each resolves to a recipe in the shared table.
  'clarendon',
  'moon',
  'gingham',
] as const;

export type CameraEffectId = (typeof CAMERA_EFFECT_IDS)[number];

/**
 * The lens → look mapping. Typed on both sides: a key may not be outside the lens set, and a
 * value may not name a look the colour pipeline does not implement. The mapping is identity
 * today except for 'none', which resolves to the identity id the colour contract declares — the
 * same "no change" the editor calls an unmodified image — and it is the place a future lens that
 * renders a different look from its name would be written.
 */
export const EFFECT_TO_FILTER: Record<CameraEffectId, NamedFilterId> = {
  none: IDENTITY_FILTER_ID,
  vintage: 'vintage',
  noir: 'noir',
  vivid: 'vivid',
  warm: 'warm',
  cool: 'cool',
  fade: 'fade',
  clarendon: 'clarendon',
  moon: 'moon',
  gingham: 'gingham',
};

/**
 * The effect node a lens writes. It is the record layer's filter node, narrowed to what a
 * capture authors: one filter at full intensity, named by the colour contract. The document
 * validator (`composition/layers.ts`) and the colour pipeline (`EffectNodeLike`) both accept
 * it, which is the point — there is one node type for a lens, not a preview spelling and a
 * document spelling.
 */
export interface CameraEffectNode {
  readonly type: 'filter';
  /** The named look this lens resolves, from the colour contract's vocabulary. */
  readonly id: NamedFilterId;
  /** A lens is authored at full strength; intensity is an editor control on the layer. */
  readonly amount: number;
}

/**
 * The effect stack a lens produces — the same `{type:'filter', id, amount:1}` node the editor
 * persists from capture metadata and the backend resolves through `NAMED_FILTER_RECIPES`.
 * 'none' produces no node: an identity is the absence of an effect, not a filter at 0%.
 */
export function cameraEffectNodes(effectId: CameraEffectId): CameraEffectNode[] {
  if (effectId === 'none') return [];
  return [{ type: 'filter', id: EFFECT_TO_FILTER[effectId], amount: 1 }];
}

/**
 * The camera-only approximation of a lens: the 4×5 affine matrix derived from the same
 * recipe, for a surface that cannot build the LUT develop shader. Derived from
 * `FILTER_PRESET_MATRICES`, which `filterMatrices.ts` documents as kept for exactly this
 * surface and derives from the recipe table itself. A matrix is only missing when the
 * contract has no recipe for the lens, and then the honest answer is no change.
 */
export function cameraFallbackMatrix(effectId: CameraEffectId): number[] {
  return FILTER_PRESET_MATRICES[EFFECT_TO_FILTER[effectId]] ?? IDENTITY_MATRIX;
}
