import { TEXT_ANIMATION_IDS, type TextAnimationId } from "../../../../frontend/modules/thryft-media-export/src/textTreatments";
import type { CSSProperties } from "react";

const ANIMATION_CLASS: Record<Exclude<TextAnimationId, "none">, string> = {
  typewriter: "typewriter",
  bounce: "bounce",
  fade: "fade",
  slide: "slide",
  glitchIn: "glitch-in",
  glitchOut: "glitch-out",
  wave: "wave",
  karaoke: "karaoke",
  blurIn: "blur-in",
  blurOut: "blur-out",
  displaceIn: "displace-in",
  displaceOut: "displace-out",
  stretch: "stretch",
  bulge: "bulge",
  softMaskIn: "soft-mask-in",
  softMaskOut: "soft-mask-out",
  path: "path",
  crafty: "crafty",
  spooky: "spooky",
};

type AnimationPreset = {
  durationMs: number;
  iterationCount: "1" | "infinite";
  easing: string;
  fillMode: "both" | "none";
};

const PRESET: Record<Exclude<TextAnimationId, "none">, AnimationPreset> = {
  typewriter: { durationMs: 800, iterationCount: "1", easing: "steps(var(--text-steps), end)", fillMode: "both" },
  bounce: { durationMs: 600, iterationCount: "1", easing: "cubic-bezier(0.2, 0.9, 0.3, 1.25)", fillMode: "both" },
  fade: { durationMs: 300, iterationCount: "1", easing: "ease-out", fillMode: "both" },
  slide: { durationMs: 300, iterationCount: "1", easing: "ease-out", fillMode: "both" },
  glitchIn: { durationMs: 750, iterationCount: "1", easing: "steps(12, end)", fillMode: "both" },
  glitchOut: { durationMs: 750, iterationCount: "1", easing: "steps(12, end)", fillMode: "both" },
  wave: { durationMs: 1800, iterationCount: "infinite", easing: "linear", fillMode: "none" },
  karaoke: { durationMs: 2200, iterationCount: "infinite", easing: "linear", fillMode: "none" },
  blurIn: { durationMs: 300, iterationCount: "1", easing: "ease-out", fillMode: "both" },
  blurOut: { durationMs: 300, iterationCount: "1", easing: "ease-in", fillMode: "both" },
  displaceIn: { durationMs: 650, iterationCount: "1", easing: "ease-out", fillMode: "both" },
  displaceOut: { durationMs: 650, iterationCount: "1", easing: "ease-in", fillMode: "both" },
  stretch: { durationMs: 3400, iterationCount: "infinite", easing: "linear", fillMode: "none" },
  bulge: { durationMs: 2600, iterationCount: "infinite", easing: "linear", fillMode: "none" },
  softMaskIn: { durationMs: 800, iterationCount: "1", easing: "linear", fillMode: "both" },
  softMaskOut: { durationMs: 800, iterationCount: "1", easing: "linear", fillMode: "both" },
  path: { durationMs: 3400, iterationCount: "infinite", easing: "linear", fillMode: "none" },
  crafty: { durationMs: 3000, iterationCount: "infinite", easing: "steps(12, end)", fillMode: "none" },
  spooky: { durationMs: 1600, iterationCount: "infinite", easing: "steps(20, end)", fillMode: "none" },
};

export type TextAnimationPreview = {
  className: string;
  style: CSSProperties;
} | null;

export function getTextAnimationPreview(
  animation: string,
  textLength: number,
  reducedMotion: boolean,
): TextAnimationPreview {
  if (reducedMotion || !TEXT_ANIMATION_IDS.includes(animation as TextAnimationId) || animation === "none") return null;

  const id = animation as Exclude<TextAnimationId, "none">;
  const preset = PRESET[id];
  const durationMs = id === "typewriter" ? Math.max(800, textLength * 60) : preset.durationMs;
  return {
    className: `text-animation-preview--${ANIMATION_CLASS[id]}`,
    style: {
      animationDuration: `${durationMs}ms`,
      animationIterationCount: preset.iterationCount,
      animationTimingFunction: preset.easing,
      animationFillMode: preset.fillMode,
      "--text-steps": Math.max(1, textLength),
    } as CSSProperties,
  };
}
