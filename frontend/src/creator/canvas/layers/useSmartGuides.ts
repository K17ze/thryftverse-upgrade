// ── Smart alignment guides ─────────────────────────────────────────
// Detects, on the UI thread, when the layer being manipulated lines up with a
// sibling's edge or centre, and mirrors the resulting guide positions to JS
// state for rendering.
//
// The geometry lives here as pure 'worklet' functions so that (a) the guide
// display and a future edge-snap read the same model, and (b) the model is
// testable without a device — see useSmartGuides.test.ts.
//
// Why it reads live shared values instead of the layer object: `layer.scale`
// only changes when a transform commits. Sizing a text layer with a corner
// handle or a pinch changes `scaleSV` every frame while `layer.scale` stays at
// the pre-gesture value, so computing the layer's own edges from `layer.scale`
// produces guides for the box the layer had *before* this resize — lines that
// describe a size the user has already left behind. The reaction therefore
// reads translateX/translateY/scaleSV together and re-evaluates when the scale
// moves, not only when the position moves.
import { useCallback, useMemo } from 'react';
import {
  useAnimatedReaction,
  runOnJS,
  useSharedValue,
  type SharedValue } from 'react-native-reanimated';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { SMART_GUIDE_THRESHOLD_PX } from './layerGeometry';

export interface GuideTargets {
  /** X positions (canvas px) a vertical guide may be drawn at. */
  x: number[];
  /** Y positions (canvas px) a horizontal guide may be drawn at. */
  y: number[];
}

export interface LayerEdges {
  left: number;
  right: number;
  centerX: number;
  top: number;
  bottom: number;
  centerY: number;
}

/** The six x/y positions a manipulated layer can be measured against: the
 *  edges and centres of every sibling. These are also the guide lines. */
export function siblingEdgeTargets(
  siblings: readonly CreatorLayer[],
  canvasWidth: number,
  canvasHeight: number,
): GuideTargets {
  'worklet';
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < siblings.length; i++) {
    const sibling = siblings[i];
    const halfW = (sibling.width * sibling.scale * canvasWidth) / 2;
    const halfH = (sibling.height * sibling.scale * canvasHeight) / 2;
    const cx = sibling.x * canvasWidth;
    const cy = sibling.y * canvasHeight;
    x.push(cx - halfW, cx, cx + halfW);
    y.push(cy - halfH, cy, cy + halfH);
  }
  return { x, y };
}

/** The live box of the layer being manipulated, from live shared values. */
export function layerEdges(
  centerX: number,
  centerY: number,
  halfWidth: number,
  halfHeight: number,
): LayerEdges {
  'worklet';
  return {
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    centerX,
    top: centerY - halfHeight,
    bottom: centerY + halfHeight,
    centerY,
  };
}

export interface GuideMatch {
  vertical: number[];
  horizontal: number[];
}

/** Which target lines the layer's own edges or centres are sitting on. */
export function matchAlignmentGuides(
  edges: LayerEdges,
  targets: GuideTargets,
  thresholdPx?: number,
): GuideMatch {
  'worklet';
  // Default resolves in the body, not the parameter list — the UI-thread
  // worklet runtime evaluates parameter defaults before the closure
  // destructuring, where an imported constant is an unresolvable global
  // (ReferenceError). See the same fix in layerTransformSnap.snapWithHysteresis.
  const threshold = thresholdPx ?? SMART_GUIDE_THRESHOLD_PX;
  const myX = [edges.left, edges.centerX, edges.right];
  const myY = [edges.top, edges.centerY, edges.bottom];
  const vertical: number[] = [];
  const horizontal: number[] = [];
  for (let t = 0; t < targets.x.length; t++) {
    for (let m = 0; m < myX.length; m++) {
      if (Math.abs(myX[m] - targets.x[t]) < threshold) {
        if (vertical.indexOf(targets.x[t]) === -1) vertical.push(targets.x[t]);
        break;
      }
    }
  }
  for (let t = 0; t < targets.y.length; t++) {
    for (let m = 0; m < myY.length; m++) {
      if (Math.abs(myY[m] - targets.y[t]) < threshold) {
        if (horizontal.indexOf(targets.y[t]) === -1) horizontal.push(targets.y[t]);
        break;
      }
    }
  }
  return { vertical, horizontal };
}

export interface SmartGuidesParams {
  layer: CreatorLayer;
  siblingLayers: CreatorLayer[];
  canvasWidth: number;
  canvasHeight: number;
  /** Whether guide computation is active (set while a gesture runs). */
  showGuides: boolean;
  lastGuideX: SharedValue<number>;
  lastGuideY: SharedValue<number>;
  translateX: SharedValue<number>;
  translateY: SharedValue<number>;
  /** Live scale of the layer being manipulated — the value a resize writes. */
  scaleSV: SharedValue<number>;
  onGuidesChange?: (guides: { vertical: number[]; horizontal: number[]; center: boolean } | null) => void;
}

/** Canvas-centre proximity that earns a centre guide (px). */
const CENTER_GUIDE_PX = 8;
/** Only re-evaluate when the box actually moved: 2px, or 0.2% of scale. */
const GUIDE_THROTTLE_PX = 2;
const GUIDE_THROTTLE_SCALE = 0.002;

export function useSmartGuides({
  layer,
  siblingLayers,
  canvasWidth,
  canvasHeight,
  showGuides,
  lastGuideX,
  lastGuideY,
  translateX,
  translateY,
  scaleSV,
  onGuidesChange }: SmartGuidesParams) {
  // Throttle state is private to the guide model: it belongs to the model that
  // decides "did the box actually change", not to the caller drawing the lines.
  const lastScaleSV = useSharedValue(0);
  // Guides are a *set of lines*, not a position. Publishing on every 2px of
  // movement posted a brand-new guide object into canvas state ~60x a second
  // during a drag, re-rendering the whole canvas subtree for lines that had not
  // changed. Only a change in the set is worth a bridge hop.
  const lastPublishedKeySV = useSharedValue('');

  // Built once per geometry change on the JS thread and captured by the
  // worklet (the same way the pan snap captures its target lists).
  const targets = useMemo(
    () => siblingEdgeTargets(siblingLayers, canvasWidth, canvasHeight),
    [siblingLayers, canvasWidth, canvasHeight],
  );

  const publishGuides = useCallback((vertical: number[], horizontal: number[], center: boolean) => {
    onGuidesChange?.({ vertical, horizontal, center });
  }, [onGuidesChange]);

  useAnimatedReaction(
    () => ({ x: translateX.value, y: translateY.value, scale: scaleSV.value }),
    (live) => {
      if (!showGuides) {
        // Reset so the next drag republishes even if it lands on the same lines.
        lastPublishedKeySV.value = '';
        return;
      }
      const dx = Math.abs(live.x - lastGuideX.value);
      const dy = Math.abs(live.y - lastGuideY.value);
      const ds = Math.abs(live.scale - lastScaleSV.value);
      if (dx < GUIDE_THROTTLE_PX && dy < GUIDE_THROTTLE_PX && ds < GUIDE_THROTTLE_SCALE) return;
      lastGuideX.value = live.x;
      lastGuideY.value = live.y;
      lastScaleSV.value = live.scale;

      const halfWidth = (layer.width * canvasWidth / 2) * live.scale;
      const halfHeight = (layer.height * canvasHeight / 2) * live.scale;
      const match = matchAlignmentGuides(layerEdges(live.x, live.y, halfWidth, halfHeight), targets);
      const center = Math.abs(live.x - canvasWidth / 2) < CENTER_GUIDE_PX
        || Math.abs(live.y - canvasHeight / 2) < CENTER_GUIDE_PX;
      const key = `${match.vertical.join(',')}|${match.horizontal.join(',')}|${center ? 1 : 0}`;
      if (key !== lastPublishedKeySV.value) {
        lastPublishedKeySV.value = key;
        runOnJS(publishGuides)(match.vertical, match.horizontal, center);
      }
    },
    [showGuides, layer.width, layer.height, canvasWidth, canvasHeight, targets, publishGuides,
      lastGuideX, lastGuideY, lastScaleSV, lastPublishedKeySV, translateX, translateY, scaleSV],
  );
}
