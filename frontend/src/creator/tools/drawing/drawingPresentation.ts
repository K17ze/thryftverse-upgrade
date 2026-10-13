import { evaluateKeyframes } from '../../core/playback/KeyframeEvaluator';
import type { DrawingScene } from './DrawingCompositionStage';
import type { DrawLayer } from './drawingViewport';

/** Freeze the same clip-local transform the canonical renderer uses, while
 * allowing the selected layer to be edited even when hidden at this frame.
 * The persisted layer's timing, visibility and animation are never replaced. */
export function drawingPresentation(layer: DrawLayer, scene: DrawingScene) {
  const time = scene.currentTimeMs ?? 0;
  const clipTime = scene.activeClip
    ? Math.max(0, Math.min(time - scene.activeClip.timelineStartMs, scene.activeClip.durationMs))
    : time;
  const animated = (property: 'position' | 'scale' | 'rotation' | 'opacity') =>
    scene.playbackClock && layer.keyframes?.length
      ? evaluateKeyframes(layer.keyframes, clipTime, property)
      : null;
  const scale = animated('scale') ?? layer.scale;
  const opacity = layer.opacity * (animated('opacity') ?? 1);
  const outsideTime = !!(
    scene.playbackClock &&
    layer.timeRange &&
    (time < layer.timeRange.startMs || time >= layer.timeRange.endMs)
  );
  const hiddenPreview =
    layer.hidden || outsideTime || opacity <= 0 || layer.payload.opacity <= 0 || scale <= 0;
  const frame: DrawLayer = {
    ...layer,
    x: animated('position') ?? layer.x,
    rotation: animated('rotation') ?? layer.rotation,
    scale: scale > 0 ? scale : layer.scale,
    hidden: false,
    opacity: opacity > 0 ? opacity : 1,
    timeRange: undefined,
    keyframes: undefined,
    payload: layer.payload.opacity > 0 ? layer.payload : { ...layer.payload, opacity: 1 },
  };
  return { frame, hiddenPreview };
}
