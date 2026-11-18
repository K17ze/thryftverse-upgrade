/**
 * colorRecipeNodes — persisted tone-curve helpers (G8).
 *
 * Tone curves are recipe-only in the composition contract: a `curves`
 * RecipeNode lives inside a `filter` EffectNode's `recipe` array and is
 * evaluated by `colorPipeline.evalCurve` (Fritsch–Carlson monotone cubic)
 * identically on preview, Skia export and the backend renderer. There is
 * no top-level `curves` EffectNode and no schema change is needed — the
 * `filter` node's `recipe` field already carries the variant end-to-end
 * (schema, salvage, web mirror, backend renderer).
 *
 * Renderer contract (colorPipeline.compileEffectStack): a `filter` node
 * resolves its `recipe` when present, else `NAMED_FILTER_RECIPES[id]` —
 * so a dedicated `{ type:'filter', id:'curves', recipe:[curves] }` node
 * renders its curve regardless of the unknown id, and composes with any
 * named preset filter already on the layer (recipes fold in stack order:
 * preset look first, curves grade on top).
 *
 * The curves node is a SIBLING of the preset filter, not a replacement:
 * `withToneChannels` upserts only the `CURVES_EFFECT_ID` node and leaves
 * every other effect untouched. The existing filter-select handler still
 * clears all `type:'filter'` nodes on preset pick — curves reset with the
 * look, matching the sheet's single-filter-slot semantics.
 */
import type {
  CreatorDocument,
  EffectNode,
  RecipeNode,
} from '../../core/projectStore/composition';

/** Reserved pseudo-id for the persisted curves carrier. Not a named
 *  preset — `isNamedFilterId('curves')` is false, so the filter rail
 *  honestly shows no preset selected while curves are active. */
export const CURVES_EFFECT_ID = 'curves';

/** One channel's control points — `[input, output]` pairs in 0..1,
 *  exactly the persisted `CurvePointSchema` tuple shape. */
export type ToneCurvePoints = [number, number][];

/** The four editable channels of a curves recipe node. Absent channel =
 *  identity for that channel (evalCurve returns x). */
export interface ToneChannels {
  master?: ToneCurvePoints;
  r?: ToneCurvePoints;
  g?: ToneCurvePoints;
  b?: ToneCurvePoints;
}

type FilterEffectNode = Extract<EffectNode, { type: 'filter' }>;
type CurvesRecipeNode = Extract<RecipeNode, { type: 'curves' }>;

function isCurvesFilter(node: EffectNode): node is FilterEffectNode {
  return node.type === 'filter' && node.id === CURVES_EFFECT_ID;
}

/** Read the tone channels carried by a layer's effect stack, or null
 *  when no curves node is present. */
export function getToneChannels(effects: readonly EffectNode[]): ToneChannels | null {
  const node = effects.find(isCurvesFilter);
  const recipe = node?.recipe?.find(
    (n): n is CurvesRecipeNode => n.type === 'curves',
  );
  if (!recipe) return null;
  const channels: ToneChannels = {};
  if (recipe.master) channels.master = recipe.master;
  if (recipe.r) channels.r = recipe.r;
  if (recipe.g) channels.g = recipe.g;
  if (recipe.b) channels.b = recipe.b;
  return channels;
}

function channelsEmpty(channels: ToneChannels): boolean {
  return !channels.master?.length && !channels.r?.length
    && !channels.g?.length && !channels.b?.length;
}

/**
 * Upsert (or remove, when `channels` is null/empty) the curves carrier
 * node in an effect stack. Returns a NEW array — the input is never
 * mutated. Non-curves effects keep their order and identity; the curves
 * node is appended last so the grade applies over any preset look.
 */
export function withToneChannels(
  effects: readonly EffectNode[],
  channels: ToneChannels | null,
): EffectNode[] {
  const kept = effects.filter((n) => !isCurvesFilter(n));
  if (!channels || channelsEmpty(channels)) return kept;
  const recipeNode: CurvesRecipeNode = {
    type: 'curves',
    ...(channels.master?.length ? { master: channels.master } : {}),
    ...(channels.r?.length ? { r: channels.r } : {}),
    ...(channels.g?.length ? { g: channels.g } : {}),
    ...(channels.b?.length ? { b: channels.b } : {}),
  };
  const node: FilterEffectNode = {
    type: 'filter',
    id: CURVES_EFFECT_ID,
    amount: 1,
    recipe: [recipeNode],
  };
  return [...kept, node];
}

/**
 * Document-level convenience for batch callers: applies `channels` to
 * every media layer (the batch form, mirroring effectBatchOps). Layers
 * without an `effects` field gain one only when channels are non-empty.
 */
export function applyToneChannelsToAllMediaLayers(
  doc: CreatorDocument,
  channels: ToneChannels | null,
): CreatorDocument {
  let touched = false;
  const pages = doc.pages.map((page) => ({
    ...page,
    layers: page.layers.map((layer) => {
      if (layer.type !== 'media') return layer;
      const current = layer.payload.effects ?? [];
      const next = withToneChannels(current, channels);
      if (next === current || sameEffects(next, current)) return layer;
      touched = true;
      return { ...layer, payload: { ...layer.payload, effects: next } };
    }),
  }));
  return touched ? { ...doc, pages } : doc;
}

function sameEffects(a: readonly EffectNode[], b: readonly EffectNode[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}
