// ── Temporal visibility & keyframe evaluation ──────────────────────
// Extracted verbatim from CreatorCanvas.tsx's LayerRenderer.
//
// CRITICAL — two time bases are deliberately separate:
//   `timeMs`         — ABSOLUTE timeline ms; drives `timeRange`
//                      temporal visibility (TimelineProjector contract).
//   `keyframeTimeMs` — CLIP-RELATIVE ms (`clipTimeMs`); keyframes are
//                      authored against clip-local time, so keyframe
//                      evaluation uses this base. Do NOT merge them —
//                      using the absolute clock for keyframes pins
//                      layers on page 2+ at their final keyframed state
//                      for the whole clip.
import { useEffect, useMemo, useRef } from 'react';
import {
  withTiming,
  withSpring,
  type SharedValue } from 'react-native-reanimated';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { PlaybackClock } from '../../core/playback/PlaybackClock';
import { evaluateKeyframes } from '../../core/playback/KeyframeEvaluator';
import {
  evaluateMotionEffect,
  IDENTITY_MOTION,
  type MotionTransform,
} from '../../../../modules/thryft-media-export/src/motionEffects';
import { keyframeEasingToReanimated, type KeyframeEasing, type KeyframeProperty } from '../../poster/keyframes/KeyframeTypes';
import { resolveAnimatedTransform, type AnimatedLayerTransform } from '../../engine/pinResolver';
import { Motion } from '../../../theme/motionTokens';
import type { useMotionConfig } from '../../../hooks/useMotionConfig';
import { KEYFRAME_SEEK_JUMP_MS } from './layerGeometry';
import type { LayerManipulation } from './layerManipulation';

// Position is evaluated as two independent tracks. `position` is the
// legacy single-axis track (drives X — that was the authored semantic);
// `positionX`/`positionY` are the split pair so a keyframe move can
// finally travel vertically. Aliased to the schema type so the canvas
// playback union can never drift from what the editor authors and the
// evaluator evaluates (evaluateAllKeyframes iterates the same six).
export type KeyframedProperty = KeyframeProperty;
export type KeyframedValues = Partial<Record<KeyframedProperty, number>>;

const KEYFRAMED_PROPS: KeyframeProperty[] = ['position', 'positionX', 'positionY', 'scale', 'rotation', 'opacity'];

export interface LayerTemporalPlaybackParams {
  layer: CreatorLayer;
  /** Playback clock — drives temporal visibility, keyframes, video play/pause/seek. */
  playbackClock?: PlaybackClock | null;
  /** Current playback time (ms) — absolute timeline clock, used for
   *  temporal visibility (`layer.timeRange` is absolute). */
  currentTimeMs?: number;
  /** Clip-relative playback time (ms) — keyframes are authored against
   *  clip-local time, so keyframe evaluation uses this base. */
  clipTimeMs?: number;
  /** The clip's output window (ms) — progress-keyed motion effects span
   *  it (the same basis the backend exporter samples). Resolved by the
   *  caller: the active clip's durationMs for video, else the page's
   *  authored duration. */
  clipDurationMs?: number;
  canvasWidth: number;
  canvasHeight: number;
  reducedMotion: boolean;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  /** The layer's manipulation session — keyframe writes are suspended
   *  while a gesture owns the transform so playback never rubber-bands
   *  the dragged layer. */
  session?: SharedValue<LayerManipulation>;
  /** ALL page layers (including hidden/temporally-invisible) — the pin
   *  resolver needs the full set to distinguish "target deleted" (fall
   *  back to authored transform) from "target hidden" (pinned layer
   *  hides with it). */
  pinTargetLayers?: CreatorLayer[];
  /** The page's authored duration (ms) — progress-keyed motion effects
   *  span it; also forwarded to the pin resolver for target motion. */
  pageDurationMs?: number;
  translateX: SharedValue<number>;
  translateY: SharedValue<number>;
  scaleSV: SharedValue<number>;
  rotationSV: SharedValue<number>;
}

export function useLayerTemporalPlayback({
  layer,
  playbackClock,
  currentTimeMs,
  clipTimeMs,
  clipDurationMs,
  canvasWidth,
  canvasHeight,
  reducedMotion,
  spring,
  session,
  pinTargetLayers,
  pageDurationMs,
  translateX,
  translateY,
  scaleSV,
  rotationSV }: LayerTemporalPlaybackParams) {
  // When a playback clock is provided, layers with a timeRange are only
  // visible during that time window. Layers with keyframes have their
  // position/scale/rotation/opacity interpolated at the current time.
  const hasPlaybackClock = !!playbackClock;
  const timeMs = currentTimeMs ?? 0;
  // Keyframes are authored in clip-relative ms — global timeline time would
  // pin layers on page 2+ at their final keyframed state for the whole clip.
  const keyframeTimeMs = clipTimeMs ?? timeMs;

  // ── Object pin ────────────────────────────────────────────────────
  // A layer carrying `pin` resolves its transform through the shared
  // pinResolver — the same math evaluateScene runs for preview/viewer/
  // export — so the canvas, the scene, and the exporters can never
  // disagree about where a pinned sticker sits. `pinTransform` is null
  // when the layer is unpinned or its target is absent (deleted): the
  // resolver then reports the layer's own animated transform, which is
  // exactly the authored fallback.
  const pinLayersById = useMemo(() => {
    if (!pinTargetLayers) return undefined;
    return new Map(pinTargetLayers.map((l) => [l.id, l]));
  }, [pinTargetLayers]);
  const pinTarget = layer.pin ? pinLayersById?.get(layer.pin.layerId) : undefined;
  const pinTransform: AnimatedLayerTransform | null = useMemo(() => {
    if (!layer.pin || !pinTarget || !pinLayersById) return null;
    return resolveAnimatedTransform(layer, {
      // Static composers (no playback clock) resolve the authored pose —
      // identical to evaluateScene's timeMs === undefined contract.
      clipTimeMs: hasPlaybackClock ? keyframeTimeMs : undefined,
      pageDurationMs,
      viewport: { width: canvasWidth, height: canvasHeight },
      layersById: pinLayersById,
    });
  }, [layer, pinTarget, pinLayersById, hasPlaybackClock, keyframeTimeMs, pageDurationMs, canvasWidth, canvasHeight]);

  // A pinned layer hides with its target: hidden targets and targets
  // outside their timeRange at the playhead make the pin unresolvable
  // on screen — the layer fades out exactly like a temporally-invisible
  // layer instead of floating at a stale anchor. An absent target does
  // NOT hide it (authored fallback, matching evaluateScene).
  const pinTargetVisible = useMemo(() => {
    if (!hasPlaybackClock || !layer.pin || !pinTarget) return true;
    if (pinTarget.hidden) return false;
    if (!pinTarget.timeRange) return true;
    return timeMs >= pinTarget.timeRange.startMs && timeMs < pinTarget.timeRange.endMs;
  }, [hasPlaybackClock, layer.pin, pinTarget, timeMs]);

  // Temporal visibility: if the layer has a timeRange and we have a clock,
  // check whether the current time is within the range.
  const isTemporallyVisible = useMemo(() => {
    const ownVisible = !hasPlaybackClock || !layer.timeRange
      || (timeMs >= layer.timeRange.startMs && timeMs < layer.timeRange.endMs);
    return ownVisible && pinTargetVisible;
  }, [hasPlaybackClock, layer.timeRange, timeMs, pinTargetVisible]);

  // Keyframe evaluation: if the layer has keyframes and we have a clock,
  // compute the interpolated values at the current time.
  const keyframeValues = useMemo(() => {
    if (!hasPlaybackClock || !layer.keyframes || layer.keyframes.length === 0) return null;
    const result: KeyframedValues = {};
    for (const prop of KEYFRAMED_PROPS) {
      const val = evaluateKeyframes(layer.keyframes!, keyframeTimeMs, prop);
      if (val !== null) result[prop] = val;
    }
    return Object.keys(result).length > 0 ? result : null;
  }, [hasPlaybackClock, layer.keyframes, keyframeTimeMs]);

  // Declared easing of the active keyframe segment per property (the
  // outgoing keyframe's easing, matching the evaluator's contract). Null
  // outside an active segment (holds before the first / after the last
  // keyframe have no easing to honour).
  const activeKeyframeEasings = useMemo(() => {
    if (!hasPlaybackClock || !layer.keyframes || layer.keyframes.length === 0) return null;
    const result: Partial<Record<KeyframedProperty, KeyframeEasing>> = {};
    const props = KEYFRAMED_PROPS;
    for (const prop of props) {
      const track = layer.keyframes.filter((k) => k.property === prop).sort((a, b) => a.timeMs - b.timeMs);
      if (track.length < 2) continue;
      if (keyframeTimeMs <= track[0].timeMs || keyframeTimeMs >= track[track.length - 1].timeMs) continue;
      const after = track.find((k) => k.timeMs >= keyframeTimeMs);
      if (after) result[prop] = after.easing;
    }
    return Object.keys(result).length > 0 ? result : null;
  }, [hasPlaybackClock, layer.keyframes, keyframeTimeMs]);

  // Apply keyframe values to shared values when in playback mode
  const lastKeyframeTimeRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hasPlaybackClock || !keyframeValues) return;
    // Never fight a live gesture: while the user drags/pinches/rotates
    // the layer (session.active !== 0), per-tick keyframe writes would
    // rubber-band the transform out from under the finger. The canonical
    // resync in useLayerTransformSync re-applies after the commit.
    if (session && session.value.active !== 0) return;
    const prevTimeMs = lastKeyframeTimeRef.current;
    lastKeyframeTimeRef.current = timeMs;
    const isSeekJump = prevTimeMs !== null && Math.abs(timeMs - prevTimeMs) > KEYFRAME_SEEK_JUMP_MS;
    const applyKeyframed = (sv: SharedValue<number>, target: number, easing: KeyframeEasing | undefined) => {
      if (!isSeekJump || reducedMotion || !easing) {
        sv.value = target;
        return;
      }
      const mapped = keyframeEasingToReanimated(easing);
      sv.value = mapped
        ? withTiming(target, { duration: Motion.duration.fast, easing: mapped })
        : withSpring(target, spring.settle);
    };
    // Position is a two-axis track: `positionX` wins when present, and
    // the legacy `position` track drives X for back-compat. `positionY`
    // finally lets keyframed motion travel vertically — the old writer
    // only ever touched translateX.
    const positionX = keyframeValues.positionX ?? keyframeValues.position;
    if (positionX !== undefined) {
      applyKeyframed(translateX, positionX * canvasWidth,
        activeKeyframeEasings?.positionX ?? activeKeyframeEasings?.position);
    }
    if (keyframeValues.positionY !== undefined) {
      applyKeyframed(translateY, keyframeValues.positionY * canvasHeight, activeKeyframeEasings?.positionY);
    }
    if (keyframeValues.scale !== undefined) {
      applyKeyframed(scaleSV, keyframeValues.scale, activeKeyframeEasings?.scale);
    }
    if (keyframeValues.rotation !== undefined) {
      applyKeyframed(rotationSV, keyframeValues.rotation, activeKeyframeEasings?.rotation);
    }
  }, [hasPlaybackClock, keyframeValues, activeKeyframeEasings, timeMs, canvasWidth, canvasHeight, reducedMotion, spring, session, translateX, translateY, scaleSV, rotationSV]);

  // Apply pin-resolved transform to the shared values each tick. Runs
  // AFTER the keyframe effect so the pin placement (which already
  // composes the layer's own keyframed scale/rotation) wins the shared
  // values — position keyframes are pin-owned and never surface while
  // pinned. Suspended during a live gesture for the same reason
  // keyframes are: never rubber-band a dragged layer.
  useEffect(() => {
    if (!hasPlaybackClock || !pinTransform) return;
    if (session && session.value.active !== 0) return;
    translateX.value = pinTransform.x * canvasWidth;
    translateY.value = pinTransform.y * canvasHeight;
    scaleSV.value = pinTransform.scale;
    rotationSV.value = pinTransform.rotationDeg;
  }, [hasPlaybackClock, pinTransform, session, translateX, translateY, scaleSV, rotationSV, canvasWidth, canvasHeight]);

  // Motion effect — the animated transform overlay for media layers
  // (payload.motionEffect). Evaluated on the same clip-relative clock as
  // keyframes and composed with them by the renderer (added to position/
  // rotation, multiplied into scale) — an authored wobble never fights a
  // gesture because it is applied INSIDE the transform composition, not
  // written into the gesture-owned shared values.
  const motionTransform: MotionTransform = useMemo(() => {
    if (layer.type !== 'media' || !hasPlaybackClock) return IDENTITY_MOTION;
    return evaluateMotionEffect(
      layer.payload.motionEffect,
      keyframeTimeMs,
      clipDurationMs ?? 1,
      layer.id,
    );
  }, [layer, hasPlaybackClock, keyframeTimeMs, clipDurationMs]);

  // Compute effective opacity (layer opacity * keyframe opacity * temporal visibility)
  const effectiveOpacity = useMemo(() => {
    let opacity = layer.opacity;
    if (keyframeValues?.opacity !== undefined) {
      opacity *= keyframeValues.opacity;
    }
    if (hasPlaybackClock && !isTemporallyVisible) {
      opacity = 0;
    }
    return opacity;
  }, [layer.opacity, keyframeValues, hasPlaybackClock, isTemporallyVisible]);

  return { effectiveOpacity, keyframeValues, isTemporallyVisible, motionTransform, pinTransform };
}
