import { describe, expect, it } from "vitest";
import { resolveTimelineKeyframedPose } from "@/components/create/timelineKeyframePreview";
import { CreatorLayerSchema } from "@/lib/creator/document";

describe("composition timeline keyframe preview", () => {
  it("interpolates persisted transform and opacity tracks at clip-relative scrub time", () => {
    const layer = CreatorLayerSchema.parse({
      id: "caption",
      type: "text",
      payload: { text: "Archive find" },
      keyframes: [
        { id: "x0", layerId: "caption", property: "positionX", timeMs: 0, value: 0.2, easing: "linear" },
        { id: "x1", layerId: "caption", property: "positionX", timeMs: 1000, value: 0.8, easing: "linear" },
        { id: "y0", layerId: "caption", property: "positionY", timeMs: 0, value: 0.3, easing: "linear" },
        { id: "y1", layerId: "caption", property: "positionY", timeMs: 1000, value: 0.7, easing: "linear" },
        { id: "s0", layerId: "caption", property: "scale", timeMs: 0, value: 1, easing: "linear" },
        { id: "s1", layerId: "caption", property: "scale", timeMs: 1000, value: 2, easing: "linear" },
        { id: "r0", layerId: "caption", property: "rotation", timeMs: 0, value: 0, easing: "linear" },
        { id: "r1", layerId: "caption", property: "rotation", timeMs: 1000, value: 90, easing: "linear" },
        { id: "o0", layerId: "caption", property: "opacity", timeMs: 0, value: 1, easing: "linear" },
        { id: "o1", layerId: "caption", property: "opacity", timeMs: 1000, value: 0.4, easing: "linear" },
      ],
    });

    expect(resolveTimelineKeyframedPose(layer, 500)).toEqual({
      x: 0.5,
      y: 0.5,
      scale: 1.5,
      rotation: 45,
      opacity: 0.7,
    });
  });

  it("keeps pinned layers on their authored geometry in this browser preview", () => {
    const layer = CreatorLayerSchema.parse({
      id: "tag",
      type: "text",
      payload: { text: "Vintage" },
      pin: { layerId: "photo", anchor: { x: 0.5, y: 0.5 } },
      keyframes: [
        { id: "x0", layerId: "tag", property: "positionX", timeMs: 0, value: 0.2, easing: "linear" },
        { id: "x1", layerId: "tag", property: "positionX", timeMs: 1000, value: 0.8, easing: "linear" },
      ],
    });

    expect(resolveTimelineKeyframedPose(layer, 500)).toEqual({});
  });
});
