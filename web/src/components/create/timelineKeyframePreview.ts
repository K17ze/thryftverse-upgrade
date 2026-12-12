import type { CreatorLayer } from "@/lib/creator";
import { evaluateAllKeyframes } from "../../../../frontend/src/creator/core/playback/KeyframeEvaluator";

export interface TimelineKeyframedPose {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
}

/** Resolve saved clip-relative tracks with the same evaluator as native playback. */
export function resolveTimelineKeyframedPose(layer: CreatorLayer, clipTimeMs: number): TimelineKeyframedPose {
  if (layer.pin || !layer.keyframes?.length) return {};
  const values = evaluateAllKeyframes(layer.keyframes, Math.max(0, clipTimeMs));
  const pose: TimelineKeyframedPose = {};
  const x = values.positionX ?? values.position;
  if (x !== undefined) pose.x = x;
  if (values.positionY !== undefined) pose.y = values.positionY;
  if (values.scale !== undefined) pose.scale = values.scale;
  if (values.rotation !== undefined) pose.rotation = values.rotation;
  if (values.opacity !== undefined) pose.opacity = values.opacity;
  return pose;
}
