import { describe, expect, it } from "vitest";
import { CreatorLayerSchema as WebCreatorLayerSchema, EffectNodeSchema } from "../lib/creator/document";
import { buildCreatorCreativeEffect, CREATOR_CREATIVE_EFFECTS } from "../lib/creator/creativeEffectRecipes";
import { buildPersistedRecipeFilterNode } from "../../../packages/domain/creatorEffectRecipes";

describe("browser creative effect recipe catalog", () => {
  it("persists every native registry effect as a recipe accepted by the browser document schema", () => {
    expect(CREATOR_CREATIVE_EFFECTS).toHaveLength(12);
    expect(new Set(CREATOR_CREATIVE_EFFECTS.map((effect) => effect.id)).size).toBe(12);

    for (const effect of CREATOR_CREATIVE_EFFECTS) {
      const node = buildCreatorCreativeEffect(effect.id, 0.65);
      expect(node, effect.id).not.toBeNull();
      expect(node?.type).toBe("filter");
      if (!node || node.type !== "filter") continue;
      expect(node.id).toBe(effect.id);
      expect(node.amount).toBe(0.65);
      expect(node.recipe?.length, effect.id).toBeGreaterThan(0);
      expect(EffectNodeSchema.parse(node)).toEqual(node);

      const layer = {
        id: `media-${effect.id}`,
        type: "media",
        payload: { mediaUri: "https://example.test/photo.jpg", effects: [node] },
      };
      expect(WebCreatorLayerSchema.parse(layer).type).toBe("media");
    }
  });

  it("does not present AI processing or create a recipe for unknown IDs", () => {
    expect(CREATOR_CREATIVE_EFFECTS.every((effect) => effect.id.startsWith("ai:"))).toBe(true);
    expect(CREATOR_CREATIVE_EFFECTS.every((effect) => effect.description.length > 0)).toBe(true);
    expect(buildCreatorCreativeEffect("ai:unknown", 1)).toBeNull();
  });

  it("converts portable nodes and drops nonportable masks or invalid shapes", () => {
    const node = buildPersistedRecipeFilterNode("ai:example", [
      { type: "matrix", matrix: Array.from({ length: 20 }, (_, index) => index) },
      { type: "adjust", exposure: 0.2, contrast: -0.1 },
      { type: "blur", radius: 3 },
      { type: "grain", amount: 0.4 },
      { type: "curves", master: [[0, 0], [1, 1]] },
      { type: "lut", size: 2, data: "AQID" },
      { type: "lut", assetId: "external-lut" },
      { type: "mask", maskId: "segmentation", children: [] },
      { type: "matrix", matrix: [1, 0, 0] },
    ], 0.5);

    expect(node).toEqual({
      type: "filter",
      id: "ai:example",
      amount: 0.5,
      recipe: [
        { type: "matrix", matrix: Array.from({ length: 20 }, (_, index) => index) },
        { type: "adjust", exposure: 0.2, contrast: -0.1 },
        { type: "blur", radius: 3 },
        { type: "grain", amount: 0.4 },
        { type: "curves", master: [[0, 0], [1, 1]] },
        { type: "lut", size: 2, data: "AQID" },
      ],
    });
  });
});
