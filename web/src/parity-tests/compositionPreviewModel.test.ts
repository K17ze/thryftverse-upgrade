import { describe, expect, it } from "vitest";
import {
  isCompositionLayerVisibleAt,
  projectCompositionDocumentForPreview,
  resolveTimelineVideoSourcePosition,
} from "../lib/creator/compositionPreviewModel";

describe("composition timeline preview model", () => {
  const laterPage = {
    pageStartMs: 4500,
    pageDurationMs: 5000,
    totalDurationMs: 9500,
  };

  it("evaluates explicit absolute ranges and defaults to the absolute page span", () => {
    expect(isCompositionLayerVisibleAt(null, { ...laterPage, playheadMs: 4499 })).toBe(false);
    expect(isCompositionLayerVisibleAt(null, { ...laterPage, playheadMs: 4500 })).toBe(true);
    expect(isCompositionLayerVisibleAt(null, { ...laterPage, playheadMs: 9499 })).toBe(true);
    expect(isCompositionLayerVisibleAt(null, { ...laterPage, playheadMs: 9500 })).toBe(false);
    expect(isCompositionLayerVisibleAt(
      { startMs: 7000, endMs: 8000 },
      { ...laterPage, playheadMs: 7500 },
    )).toBe(true);
    expect(isCompositionLayerVisibleAt(
      { startMs: 7000, endMs: 8000 },
      { ...laterPage, playheadMs: 6000 },
    )).toBe(false);
  });

  it("maps absolute playback through video trim and constant speed, clamping at trim end", () => {
    expect(resolveTimelineVideoSourcePosition({
      ...laterPage,
      playheadMs: 5000,
      videoDurationMs: 10_000,
      trimStartMs: 1000,
      trimEndMs: 9000,
      speed: 2,
    })).toEqual({ sourceTimeMs: 2000, trimEndMs: 9000, playbackRate: 2 });

    expect(resolveTimelineVideoSourcePosition({
      ...laterPage,
      playheadMs: 10_000,
      videoDurationMs: 10_000,
      trimStartMs: 1000,
      trimEndMs: 9000,
      speed: 2,
    }).sourceTimeMs).toBe(9000);
  });

  it("validates a preview projection and applies renderer defaults without changing editor input", () => {
    const editorDocument = {
      id: "draft-1",
      type: "look",
      canvas: { background: {} },
      pages: [{ id: "page-1" }],
      metadata: {},
    };
    const original = structuredClone(editorDocument);

    const projection = projectCompositionDocumentForPreview(editorDocument);

    expect(projection.success).toBe(true);
    if (!projection.success) return;
    expect(projection.document.version).toBe(1);
    expect(projection.document.canvas.aspectRatio).toBe(0.8);
    expect(projection.document.canvas.background).toMatchObject({ type: "color", value: "#1a1a1a" });
    expect(projection.document.pages[0]?.layers).toEqual([]);
    expect(projection.document.metadata).toMatchObject({ title: "", caption: "", visibility: "public" });
    expect(editorDocument).toEqual(original);
    expect(editorDocument.canvas).toEqual({ background: {} });
  });

  it("returns a validation failure for a document the renderer cannot consume", () => {
    const projection = projectCompositionDocumentForPreview({
      id: "draft-1",
      type: "look",
      canvas: { background: { type: "color", value: "#000000" } },
      pages: [{ id: "page-1", layers: [{ id: "layer-1", type: "unsupported" }] }],
      metadata: {},
    });

    expect(projection.success).toBe(false);
    if (projection.success) return;
    expect(projection.error).toContain("Invalid discriminator value");
  });
});
