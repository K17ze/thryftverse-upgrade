/**
 * filterNode — bridge between the effect registry (render-graph
 * EffectNodes) and the persisted composition `filter` node.
 *
 * The 10 named flagship presets resolve by `id` at render time
 * (NAMED_FILTER_RECIPES). Registry effects
 * (`AIEffectRegistry`) have ids outside that set, so persisting only
 * `{ type: 'filter', id, amount }` fails closed to identity on every
 * surface — the authored effect silently drops in preview AND export.
 *
 * `buildFilterEffectNode` bakes the effect's `render(1)` recipe onto the
 * persisted node so unknown ids still render their real authored result.
 * Named presets get no recipe — they continue to resolve by id.
 *
 * `resolveFilterSelection` is the same bridge read the other way: a layer's effect stack to the
 * preset the filter rail should show as selected. Which id means "no change" is declared by the
 * colour contract in `namedFilters.ts`, and documents authored before that declaration carry its
 * alias, so the rail asks the contract instead of comparing raw ids.
 */
import { getEffect } from '../../../../../packages/domain/creatorEffectRegistry';
import type { EffectNode as RenderNode } from '../../../../../packages/domain/creatorEffectTypes';
import {
  IDENTITY_FILTER_ID,
  isIdentityFilterId,
} from '../../../../modules/thryft-media-export/src/namedFilters';
import type {
  EffectNode as CompositionEffectNode,
  RecipeNode,
} from '../../core/projectStore/composition';
import { CURVES_EFFECT_ID } from './colorRecipeNodes';
import { LUT_EFFECT_ID } from './lutRecipeNodes';

function toRecipeNode(node: RenderNode): RecipeNode | null {
  switch (node.type) {
    case 'matrix':
      return node.matrix.length === 20
        ? { type: 'matrix', matrix: [...node.matrix] }
        : null;
    case 'adjust': {
      const { type: _t, ...fields } = node;
      return { type: 'adjust', ...fields };
    }
    case 'blur':
      return { type: 'blur', radius: node.radius };
    case 'grain':
      return { type: 'grain', amount: node.amount };
    case 'curves':
      return {
        type: 'curves',
        master: node.master, r: node.r, g: node.g, b: node.b,
      };
    case 'lut':
      // Inline LUT tables persist — RecipeNodeSchema carries the
      // size+data variant end-to-end (salvage, save contract, backend
      // renderer). assetId references have no resolvable content here —
      // they fail closed to identity at render time regardless.
      return typeof node.size === 'number' && typeof node.data === 'string'
        ? { type: 'lut', size: node.size, data: node.data }
        : null;
    default:
      // mask nodes have no persisted recipe representation.
      return null;
  }
}

/**
 * Build the persisted `filter` effect node for a preset/effect id.
 * Attaches the baked recipe when the id belongs to a registry effect.
 * Registry effects are stored under the `ai:` namespace — the prefix is
 * stripped for the registry lookup but preserved on the persisted id so
 * apply/remove semantics keep working.
 */
export function buildFilterEffectNode(
  id: string,
  amount = 1,
): CompositionEffectNode {
  const definition = getEffect(id.startsWith('ai:') ? id.slice(3) : id);
  if (!definition) {
    return { type: 'filter', id, amount };
  }
  const recipe = definition
    .render(1)
    .map(toRecipeNode)
    .filter((n): n is RecipeNode => n !== null);
  return recipe.length > 0
    ? { type: 'filter', id, amount, recipe }
    : { type: 'filter', id, amount };
}

type PersistedFilterNode = Extract<CompositionEffectNode, { type: 'filter' }>;

function isPresetSlot(node: CompositionEffectNode): node is PersistedFilterNode {
  return node.type === 'filter' && node.id !== CURVES_EFFECT_ID && node.id !== LUT_EFFECT_ID;
}

export function getPresetFilter(nodes: readonly CompositionEffectNode[]): PersistedFilterNode | undefined {
  return nodes.find(isPresetSlot);
}

/** Replace the rail's filter slot while preserving the authored curves and LUT. */
export function withPresetFilter(
  nodes: readonly CompositionEffectNode[],
  replacement?: CompositionEffectNode,
): CompositionEffectNode[] {
  const existing = nodes.findIndex(isPresetSlot);
  const kept: CompositionEffectNode[] = nodes.filter((node) => !isPresetSlot(node));
  if (!replacement) return kept;
  const firstGrade = kept.findIndex((node) => node.type === 'filter');
  const insertAt = existing >= 0 ? existing : firstGrade >= 0 ? firstGrade : kept.length;
  kept.splice(insertAt, 0, replacement);
  return kept;
}

export function withPresetAmount(nodes: readonly CompositionEffectNode[], amount: number): CompositionEffectNode[] {
  const index = nodes.findIndex(isPresetSlot);
  return nodes.map((node, i) => i === index ? { ...node, amount } : node);
}

/**
 * The preset id a filter rail should show as selected for a layer's effect stack.
 *
 * The rail highlights a preset by id, so a persisted id has to be read in the same vocabulary
 * before it can be compared with one. An identity id — the one the colour contract declares, or
 * the alias documents authored before that declaration carry — names "no change", and so does the
 * absence of a filter node: both are the catalog's identity preset, which is the tile the user
 * reads as "this image is unmodified".
 *
 * An id this rail does not offer — a namespaced registry effect, or an id that resolves to no
 * recipe at all — is returned unchanged. No tile matches it, and showing the identity tile there
 * would claim the layer is unfiltered when it is carrying a look.
 */
export function resolveFilterSelection(nodes: readonly CompositionEffectNode[]): string {
  const filter = getPresetFilter(nodes);
  if (!filter || isIdentityFilterId(filter.id)) return IDENTITY_FILTER_ID;
  return filter.id;
}
