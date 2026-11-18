/**
 * transitionSnapshot — the pure geometry half of TransitionStage's
 * multi-window snapshot path. Kept module-pure (no react-native / Skia
 * imports) so the engine tests can pin the reveal-eligibility rules and
 * the view-style ↔ Skia transform parity without a native runtime.
 *
 * The snapshot reveal rasterizes the incoming frame ONCE into a view
 * bitmap (`Skia.Image.MakeImageFromViewTag` on a single offscreen host)
 * and clips/transforms that bitmap per window inside one Skia canvas —
 * the alternative is one live CreatorCanvas mount per window, which is
 * what made blinds (6–10 strips) and invert-mask (~112 window) specs the
 * engine's heaviest composite.
 */
import type { Transforms3d } from '@shopify/react-native-skia';

import type {
  TransitionClipInsets,
  TransitionNodeSpec,
} from '../../../../../modules/thryft-media-export/src/transitionGraph';

/**
 * The same per-side transform as TransitionStage's `transitionNodeStyle`
 * expressed as a Skia transform list — degrees → radians; the RN view
 * pivot is the element center, which callers reproduce with `origin` on
 * the Group. The op order is identical so both renderers agree.
 */
export function transitionNodeTransforms(
  n: TransitionNodeSpec,
  w: number,
  h: number,
): Transforms3d {
  const ops: Transforms3d = [];
  if (n.rotateY !== 0) ops.push({ perspective: Math.max(w, h) * 2.4 });
  if (n.translateX !== 0) ops.push({ translateX: n.translateX * w });
  if (n.translateY !== 0) ops.push({ translateY: n.translateY * h });
  if (n.rotateY !== 0) ops.push({ rotateY: (n.rotateY * Math.PI) / 180 });
  if (n.rotateZ !== 0) ops.push({ rotateZ: (n.rotateZ * Math.PI) / 180 });
  if (n.scale !== 1) ops.push({ scale: n.scale });
  return ops;
}

/**
 * Whether the reveal renders from a single view snapshot instead of one
 * live B mount per window. Requires a multi-window spec (`bClips`/`bMask`
 * strips) whose windows are all axis-aligned rects — a `clip.angle`
 * rotated clip space only exists on single-window presets today, so the
 * live path stays the honest fallback if a future spec combines them.
 */
export function canSnapshotWindows(
  windows: ReadonlyArray<TransitionClipInsets | undefined>,
): boolean {
  return windows.length > 1 && windows.every((c) => c != null && c.angle == null);
}
