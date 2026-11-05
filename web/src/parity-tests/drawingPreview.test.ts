import { describe, expect, it } from "vitest";
import { buildDrawingPreviewModel, drawingPreviewPath } from "../lib/creator/drawingPreview";

const points = [{ x: 0.1, y: 0.5 }, { x: 0.5, y: 0.25 }, { x: 0.9, y: 0.5 }];

describe("browser drawing preview geometry", () => {
  it("matches the shared Catmull-Rom path coordinates", () => {
    expect(drawingPreviewPath(points)).toBe(
      "M30 80 C40 76.667 130 40 150 40 C170 40 260 76.667 270 80",
    );
  });

  it("resolves all selectable brush ids into their shared graph behavior", () => {
    const tools = [
      "pen", "marker", "highlighter", "neon", "glow", "chalk", "wiggle",
      "electricity", "glitter", "water", "pixelate", "eraser", "emoji",
    ] as const;
    const models = Object.fromEntries(tools.map((tool) => [tool, buildDrawingPreviewModel({
      points,
      color: "#ef4444",
      width: 8,
      opacity: 0.75,
      tool,
      emoji: "🔥",
      emojiArtworkId: "twemoji-17.0.3",
      emojiSize: 32,
      emojiSpacing: 16,
    }, 4)]));

    expect(Object.keys(models)).toHaveLength(13);
    expect(models.pen!.brush.core.width).toBe(8);
    expect(models.marker!.stamps.length).toBeGreaterThan(1);
    expect(models.highlighter!.brush.core.blend).toBe("multiply");
    expect(models.neon!.brush.halo).toBeDefined();
    expect(models.glow!.brush.halo).toBeDefined();
    expect(models.chalk!.stamps.length).toBeGreaterThan(1);
    expect(models.wiggle!.brush.animated?.kind).toBe("wiggle");
    expect(models.electricity!.brush.animated?.kind).toBe("electricity");
    expect(models.glitter!.brush.animated?.kind).toBe("glitter");
    expect(models.water!.brush.animated?.kind).toBe("water");
    expect(models.pixelate!.blocks.length).toBeGreaterThan(0);
    expect(models.eraser!.eraser).toBe(true);
    expect(models.emoji!.emojiStamps.length).toBeGreaterThan(1);
    expect(models.emoji!.emojiArtwork).toContain("<svg");
  });

  it("applies shared opacity, core alpha and deterministic t=0 geometry", () => {
    const stroke = { points, color: "#ff0000", width: 6, opacity: 0.5, tool: "highlighter" as const };
    const first = buildDrawingPreviewModel(stroke, 7);
    const second = buildDrawingPreviewModel(stroke, 7);

    expect(first.coreOpacity).toBeCloseTo(0.15);
    expect(first.stamps).toEqual(second.stamps);
    expect(first.path).toBe(second.path);
  });
});
