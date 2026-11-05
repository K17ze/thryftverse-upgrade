/**
 * Pure persistence bridge for creator effect recipes.
 *
 * Kept dependency-free so native, browser and server composition code can
 * bake render-graph recipes into the same canonical filter node without
 * importing a client schema, React Native, or a renderer implementation.
 */
export type PersistedRecipeNode =
  | { type: "matrix"; matrix: number[] }
  | {
      type: "adjust";
      exposure?: number;
      contrast?: number;
      highlights?: number;
      shadows?: number;
      saturation?: number;
      vibrance?: number;
      temperature?: number;
      tint?: number;
      fade?: number;
      vignette?: number;
      sharpness?: number;
      grain?: number;
    }
  | { type: "blur"; radius: number }
  | { type: "grain"; amount: number }
  | {
      type: "curves";
      master?: [number, number][];
      r?: [number, number][];
      g?: [number, number][];
      b?: [number, number][];
    }
  | { type: "lut"; size: number; data: string };

export interface PersistedRecipeFilterNode {
  [field: string]: unknown;
  type: "filter";
  id: string;
  amount: number;
  recipe?: PersistedRecipeNode[];
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : null;
}

function toPersistedRecipeNode(value: unknown): PersistedRecipeNode | null {
  const node = objectRecord(value);
  if (!node) return null;
  switch (node["type"]) {
    case "matrix":
      return Array.isArray(node["matrix"]) && node["matrix"].length === 20
        && node["matrix"].every((entry) => typeof entry === "number")
        ? { type: "matrix", matrix: [...node["matrix"]] as number[] }
        : null;
    case "adjust": {
      const fields: Record<string, number> = {};
      for (const field of [
        "exposure", "contrast", "highlights", "shadows", "saturation",
        "vibrance", "temperature", "tint", "fade", "vignette", "sharpness", "grain",
      ]) {
        const entry = node[field];
        if (typeof entry === "number") fields[field] = entry;
      }
      return { type: "adjust", ...fields };
    }
    case "blur":
      return typeof node["radius"] === "number" ? { type: "blur", radius: node["radius"] } : null;
    case "grain":
      return typeof node["amount"] === "number" ? { type: "grain", amount: node["amount"] } : null;
    case "curves": {
      const curves: Record<string, [number, number][]> = {};
      for (const channel of ["master", "r", "g", "b"]) {
        const entries = node[channel];
        if (Array.isArray(entries) && entries.every((point) => Array.isArray(point)
          && point.length === 2 && point.every((coordinate) => typeof coordinate === "number"))) {
          curves[channel] = entries.map((point) => [point[0], point[1]]);
        }
      }
      return { type: "curves", ...curves };
    }
    case "lut":
      return typeof node["size"] === "number" && typeof node["data"] === "string"
        ? { type: "lut", size: node["size"], data: node["data"] }
        : null;
    default:
      // Mask nodes require an external mask reference and have no inline
      // persisted recipe representation.
      return null;
  }
}

/** Bake supported render nodes into the canonical persisted filter shape. */
export function buildPersistedRecipeFilterNode(
  id: string,
  renderNodes: readonly unknown[],
  amount = 1,
): PersistedRecipeFilterNode {
  const recipe = renderNodes
    .map(toPersistedRecipeNode)
    .filter((node): node is PersistedRecipeNode => node !== null);
  return recipe.length > 0
    ? { type: "filter", id, amount, recipe }
    : { type: "filter", id, amount };
}
