import { describe, expect, it } from "vitest";
import { TEXT_ANIMATION_IDS } from "../../../frontend/modules/thryft-media-export/src/textTreatments";
import { getTextAnimationPreview } from "@/lib/creator/textAnimationPreview";

describe("canonical text animation preview mapping", () => {
  it("has a playback preset for every persisted animation except the static none value", () => {
    for (const id of TEXT_ANIMATION_IDS.filter((value) => value !== "none")) {
      expect(getTextAnimationPreview(id, 12, false), id).toMatchObject({
        className: expect.stringMatching(/^text-animation-preview--/),
        style: {
          animationDuration: expect.stringMatching(/^\d+ms$/),
          animationIterationCount: expect.any(String),
          animationTimingFunction: expect.any(String),
        },
      });
    }
    expect(getTextAnimationPreview("none", 12, false)).toBeNull();
  });

  it("uses native typewriter timing and shared loop periods", () => {
    expect(getTextAnimationPreview("typewriter", 8, false)?.style.animationDuration).toBe("800ms");
    expect(getTextAnimationPreview("typewriter", 20, false)?.style.animationDuration).toBe("1200ms");
    expect(getTextAnimationPreview("wave", 8, false)?.style.animationDuration).toBe("1800ms");
    expect(getTextAnimationPreview("stretch", 8, false)?.style.animationDuration).toBe("3400ms");
    expect(getTextAnimationPreview("crafty", 8, false)?.style.animationDuration).toBe("3000ms");
    expect(getTextAnimationPreview("spooky", 8, false)?.style.animationDuration).toBe("1600ms");
  });

  it("keeps looping families distinct and disables motion when requested", () => {
    expect(getTextAnimationPreview("karaoke", 8, false)?.style.animationIterationCount).toBe("infinite");
    expect(getTextAnimationPreview("path", 8, false)?.style.animationIterationCount).toBe("infinite");
    expect(getTextAnimationPreview("fade", 8, false)?.style.animationIterationCount).toBe("1");
    expect(getTextAnimationPreview("glitchIn", 8, true)).toBeNull();
    expect(getTextAnimationPreview("not-a-native-animation", 8, false)).toBeNull();
  });
});
