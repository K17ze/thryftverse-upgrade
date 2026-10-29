/**
 * Real filter presets for the creator effect system.
 *
 * Every preset's render data lives in the canonical recipe table —
 * `NAMED_FILTER_RECIPES` in modules/thryft-media-export/colorPipeline.ts —
 * shared by the studio preview, the JS export, and the backend renderer.
 * A preset's `nodes` carry the same recipe expressed as EffectTypes nodes
 * (a `vignette` recipe node maps onto an `adjust` node's vignette field —
 * the compiler folds both to the same spatial value), so thumbnails can
 * compile the exact look the document will render.
 *
 * Per spec 07 §2: a preset contains actual render data, not a CSS label.
 * Per AGENTS.md §11: no CSS filter hack remains in the production path.
 */
import type { EffectNode, EffectPreset, EffectPresetCategory } from './EffectTypes';
import {
  NAMED_FILTER_RECIPES,
  type RecipeNodeLike,
} from '../../../../modules/thryft-media-export/src/colorPipeline';

/** Bump this when any preset's render data changes (invalidates thumbnail caches). */
const PRESET_VERSION = 5;

/**
 * Express a pipeline recipe as EffectTypes nodes for the preset's `nodes`
 * field. `vignette` recipe nodes become an adjust field — the compiler
 * produces the same spatial value from either shape.
 */
function recipeToNodes(recipe: RecipeNodeLike[]): EffectNode[] {
  return recipe.map((node) =>
    node.type === 'vignette'
      ? ({ type: 'adjust', vignette: node.amount } as EffectNode)
      : node.type === 'lut'
        ? ({ type: 'lut', size: node.size, data: node.data } as EffectNode)
        : (node as EffectNode),
  );
}

function makePreset(
  id: string,
  name: string,
  category: EffectPresetCategory,
): EffectPreset {
  const recipe = NAMED_FILTER_RECIPES[id];
  if (!recipe) throw new Error(`FILTER_PRESETS: no recipe for "${id}"`);
  return {
    id,
    name,
    category,
    nodes: recipeToNodes(recipe),
    intensity: 1,
    version: PRESET_VERSION,
  };
}

/**
 * The canonical filter preset list. "Original" is always first.
 * Ids match `NAMED_FILTER_RECIPES` — every renderer resolves the same
 * recipe for the same id.
 */
export const FILTER_PRESETS: EffectPreset[] = [
  makePreset('original', 'Original', 'original'),
  makePreset('warm', 'Warm', 'warm'),
  makePreset('cool', 'Cool', 'cool'),
  makePreset('vivid', 'Vivid', 'dramatic'),
  makePreset('vintage', 'Vintage', 'vintage'),
  makePreset('mono', 'Mono', 'mono'),
  makePreset('noir', 'Noir', 'mono'),
  makePreset('fade', 'Fade', 'soft'),
  makePreset('dramatic', 'Dramatic', 'dramatic'),
  makePreset('soft', 'Soft', 'soft'),
  makePreset('golden', 'Golden', 'warm'),
  makePreset('forest', 'Forest', 'warm'),
  makePreset('crimson', 'Crimson', 'warm'),
  makePreset('azure', 'Azure', 'cool'),
  makePreset('matte', 'Matte', 'vintage'),
  makePreset('ember', 'Ember', 'warm'),
  makePreset('glacier', 'Glacier', 'cool'),
  makePreset('chrome', 'Chrome', 'mono'),
  makePreset('dusk', 'Dusk', 'dramatic'),
  makePreset('haze', 'Haze', 'soft'),
  // ── IG classic catalog ports (colorPipeline recipe comments note which
  //    are 1-D map ports vs 3-D LUT-derived approximations) ──
  makePreset('clarendon', 'Clarendon', 'dramatic'),
  makePreset('gingham', 'Gingham', 'vintage'),
  makePreset('moon', 'Moon', 'mono'),
  makePreset('lark', 'Lark', 'cool'),
  makePreset('reyes', 'Reyes', 'vintage'),
  makePreset('juno', 'Juno', 'warm'),
  makePreset('slumber', 'Slumber', 'vintage'),
  makePreset('crema', 'Crema', 'vintage'),
  makePreset('ludwig', 'Ludwig', 'vintage'),
  makePreset('aden', 'Aden', 'soft'),
  makePreset('perpetua', 'Perpetua', 'cool'),
  makePreset('amaro', 'Amaro', 'warm'),
  makePreset('hefe', 'Hefe', 'dramatic'),
  makePreset('hudson', 'Hudson', 'cool'),
  makePreset('inkwell', 'Inkwell', 'mono'),
  makePreset('nashville', 'Nashville', 'vintage'),
  makePreset('sierra', 'Sierra', 'vintage'),
  makePreset('valencia', 'Valencia', 'warm'),
  makePreset('willow', 'Willow', 'mono'),
  makePreset('xpro2', 'X-Pro II', 'dramatic'),
  makePreset('lo_fi', 'Lo-Fi', 'dramatic'),
  makePreset('mayfair', 'Mayfair', 'soft'),
  makePreset('rise', 'Rise', 'soft'),
  // ── IG creative-set ports ──
  makePreset('tritone', 'Tritone', 'dramatic'),
  makePreset('grainy', 'Grainy', 'vintage'),
  makePreset('color_leak', 'Color Leak', 'warm'),
  makePreset('cinema_blue', 'Cinema Blue', 'cool'),
  makePreset('cinema_red', 'Cinema Red', 'dramatic'),
  makePreset('boost', 'Boost', 'dramatic'),
  makePreset('boost_cool', 'Boost Cool', 'cool'),
  makePreset('boost_warm', 'Boost Warm', 'warm'),
  makePreset('anti_lux', 'Anti Lux', 'soft'),
  makePreset('ayra_starr', 'Starrgirl', 'cool'),
  // ── IG city-name LUT ports (binary-derived tables) ──
  makePreset('melbourne', 'Melbourne', 'cool'),
  makePreset('oslo', 'Oslo', 'soft'),
  makePreset('rio_de_janeiro', 'Rio De Janeiro', 'warm'),
  makePreset('jaipur', 'Jaipur', 'warm'),
  makePreset('cairo', 'Cairo', 'cool'),
  makePreset('new_york', 'New York', 'vintage'),
  makePreset('jakarta', 'Jakarta', 'soft'),
  makePreset('tokyo', 'Tokyo', 'mono'),
  // ── magic — decoded 32³ binary table (assets/filters/magic/map.png) ──
  makePreset('magic', 'Magic', 'warm'),
  // ── color_wide_lut family — descriptions-derived only; the .lutpk
  //    payloads are remote hub assets absent from the dump (see the
  //    family comment in colorPipeline.NAMED_FILTER_RECIPES) ──
  makePreset('negative', 'Negative', 'dramatic'),
  makePreset('greyscale', 'Greyscale', 'mono'),
  makePreset('overexposed', 'Overexposed', 'soft'),
];

// ── Adjustment parameter metadata ───────────────────────────────────────

// Every parameter in this list renders end-to-end through the canonical
// colour pipeline: the studio preview's develop shader, the JS export,
// and the backend pixel pass all evaluate the same compiled ops.
//
// No label text lives here. `titleKey` names a key in the `creator` i18n
// namespace, so a control's visible name comes from the same catalogue the
// rest of the editor uses. Nothing type-checks those keys: this repository
// types translation namespaces as `Record<string, string>` (see
// i18n/locales/index.ts), so what keeps a bad key from shipping is the
// contract test in __tests__/adjustPanelLocaleContract.test.ts, which reads
// all thirteen locale files.
export const ADJUST_PARAMETERS = [
  { id: 'exposure', titleKey: 'adjust.exposure', min: -1, max: 1, default: 0 },
  { id: 'contrast', titleKey: 'adjust.contrast', min: -1, max: 1, default: 0 },
  { id: 'highlights', titleKey: 'adjust.highlights', min: -1, max: 1, default: 0 },
  { id: 'shadows', titleKey: 'adjust.shadows', min: -1, max: 1, default: 0 },
  { id: 'temperature', titleKey: 'adjust.temperature', min: -1, max: 1, default: 0 },
  { id: 'tint', titleKey: 'adjust.tint', min: -1, max: 1, default: 0 },
  { id: 'saturation', titleKey: 'adjust.saturation', min: -1, max: 1, default: 0 },
  { id: 'vibrance', titleKey: 'adjust.vibrance', min: -1, max: 1, default: 0 },
  { id: 'fade', titleKey: 'adjust.fade', min: 0, max: 1, default: 0 },
  { id: 'vignette', titleKey: 'adjust.vignette', min: 0, max: 1, default: 0 },
  { id: 'sharpness', titleKey: 'adjust.sharpness', min: 0, max: 1, default: 0 },
  { id: 'grain', titleKey: 'adjust.grain', min: 0, max: 1, default: 0 },
] as const;

export type AdjustParameterId = (typeof ADJUST_PARAMETERS)[number]['id'];
export type AdjustTitleKey = (typeof ADJUST_PARAMETERS)[number]['titleKey'];

/**
 * Lookup map for O(1) parameter metadata access.
 */
export const ADJUST_PARAM_MAP: Record<string, (typeof ADJUST_PARAMETERS)[number]> =
  Object.fromEntries(ADJUST_PARAMETERS.map((p) => [p.id, p]));
