/**
 * lutRecipeNodes — persisted imported-`.cube` LUT helpers.
 *
 * Mirrors colorRecipeNodes.ts: the LUT lives inside the composition's
 * `effects` array as a dedicated `filter` carrier whose `recipe` holds the
 * `lut` node, so it survives save/load/export exactly like named filters
 * and curves, and stays a sibling of every other effect — applying or
 * removing a LUT never touches presets, curves, or other filters.
 *
 *   { type: 'filter', id: 'lut', amount: 1, recipe: [{ type: 'lut', size, data }] }
 *
 * `LUT_EFFECT_ID` is deliberately NOT in FILTER_REGISTRY: a registry id
 * would resolve a named filter through lookupFilter, but the carrier
 * exists only to hold an explicit recipe — compileEffectStack prefers the
 * recipe and never consults the registry for it.
 */
import type { EffectNode } from '../../core/projectStore/composition';
import { LutParseError } from './lutCube';
import type { LutRecipeNode } from './lutCube';

export type { LutRecipeNode } from './lutCube';
type FilterEffectNode = Extract<EffectNode, { type: 'filter' }>;

/** Reserved carrier id for the imported LUT. Not a registered filter. */
export const LUT_EFFECT_ID = 'lut';

function isLutCarrier(node: EffectNode): node is FilterEffectNode {
  return node.type === 'filter' && node.id === LUT_EFFECT_ID;
}

/** The persisted `lut` recipe node, or null when no LUT is applied. */
export function getAppliedLut(effects: readonly EffectNode[]): LutRecipeNode | null {
  const carrier = effects.find(isLutCarrier);
  return carrier?.recipe?.find((n): n is LutRecipeNode => n.type === 'lut') ?? null;
}

/**
 * Return the effect stack with exactly one imported LUT — or none.
 * Removes the previous LUT carrier before appending the new one so a
 * re-import replaces rather than stacks, and every non-LUT effect is
 * preserved in order.
 */
export function withLutNode(
  effects: readonly EffectNode[],
  lut: LutRecipeNode | null,
): EffectNode[] {
  const kept = effects.filter((n) => !isLutCarrier(n));
  if (lut == null) return kept;
  const carrier: FilterEffectNode = {
    type: 'filter',
    id: LUT_EFFECT_ID,
    amount: 1,
    recipe: [lut],
  };
  return [...kept, carrier];
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Honest failure copy for a rejected import. Parse errors get specific
 * reasons (1-D, custom domain, malformed); file-read and picker failures
 * get the generic message — never a fake success.
 */
export function lutImportErrorText(t: Translate, error: unknown): string {
  if (error instanceof LutParseError) {
    switch (error.code) {
      case 'unsupported-1d':
        return t('effects.lut.errors.unsupported1d');
      case 'domain':
        return t('effects.lut.errors.domain');
      default:
        return t('effects.lut.errors.invalid');
    }
  }
  return t('effects.lut.errors.generic');
}
