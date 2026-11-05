import { getAllEffects, getEffect } from "../../../../frontend/src/creator/tools/effects/AIEffectRegistry";
import { buildPersistedRecipeFilterNode } from "../../../../packages/domain/creatorEffectRecipes";

/**
 * Native registry recipes available to the browser authoring surface.
 * These entries are deterministic filter recipes, despite the historical
 * AIEffectRegistry name; they do not invoke an ML or generative provider.
 */
export const CREATOR_CREATIVE_EFFECTS = getAllEffects().map((effect) => ({
  id: `ai:${effect.id}`,
  name: effect.name,
  description: effect.description,
}));

const CREATOR_CREATIVE_EFFECT_IDS = new Set(CREATOR_CREATIVE_EFFECTS.map((effect) => effect.id));

/** Build a persisted native-compatible filter node with its baked recipe. */
export function buildCreatorCreativeEffect(id: string, amount: number) {
  if (!CREATOR_CREATIVE_EFFECT_IDS.has(id)) return null;
  const effect = getEffect(id.slice("ai:".length));
  return effect
    ? buildPersistedRecipeFilterNode(id, effect.render(1), amount)
    : null;
}
