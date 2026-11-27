import React, { memo } from 'react';
import {
  View,
  useWindowDimensions,
  StyleProp,
  ViewStyle,
  DimensionValue,
} from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Radius } from '../../../theme/designTokens';
import { TypographyV2, type TypographyV2RoleName } from '../../../theme/typography.v2';
import { SkeletonGeometry } from '../../../theme/skeletonGeometry';
import { ShimmerSweepOverlay } from './shimmerSweep';

/**
 * SkeletonPrimitives — the base building blocks for the flagship skeleton
 * system.
 *
 * 2026 research (August):
 *   - Skeletons must match the final layout geometry exactly (same spacing,
 *     radius, density).
 *   - Static placeholders are underrated — for short loads, gray blocks are
 *     enough. Shimmer is opt-in via the `shimmer` prop.
 *   - Shimmer must respect reduced motion and be subtle in dark mode.
 *
 * All colors come from theme tokens (`colors.surfaceAlt`). No hardcoded
 * values. The shimmer overlay is the shared directional sweep
 * (`shimmerSweep.tsx` — the ONE shimmer grammar per the UX-polish audit
 * P1-2): the block's measured width drives one highlight band crossing
 * left→right per `Motion.transitions.shimmer` cycle, parked invisible
 * under reduced motion. The former whole-block opacity pulse is retired —
 * every skeleton surface now sweeps identically.
 */

/** Resolve a width that may be a number or a percentage string. */
function resolveWidth(width: number | string): DimensionValue {
  return width as DimensionValue;
}

/**
 * Base skeleton block — a gray placeholder with an optional shimmer sweep
 * overlay (the shared `ShimmerSweepOverlay` grammar).
 *
 * The block fills its declared `width` × `height` with `colors.surfaceAlt`
 * and rounds the corners with `radius` (default `Radius.sm`). When `shimmer`
 * is true the directional sweep crosses the block once per shimmer cycle;
 * under reduced motion the band parks off-block and the placeholder reads
 * static.
 */
export const SkeletonBlock = memo(function SkeletonBlock({
  width,
  height,
  radius = Radius.sm,
  backgroundColor,
  style,
  shimmer = true,
}: {
  width: number | string;
  height: DimensionValue;
  radius?: number;
  /** The fill a surface's placeholder needs. Left unset it takes `colors.surfaceAlt`, the placeholder tone the
   *  flagship layouts use; `SkeletonLoader` passes `colors.surface` because every consumer of that entry point
   *  has always drawn on it. One implementation, two entry points, no second placeholder engine. */
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
  shimmer?: boolean;
}) {
  const theme = useAppTheme();

  return (
    <View
      style={[
        {
          width: resolveWidth(width),
          height,
          borderRadius: radius,
          backgroundColor: backgroundColor ?? theme.colors.surfaceAlt,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {shimmer ? <ShimmerSweepOverlay /> : null}
    </View>
  );
});

/**
 * Skeleton circle — for avatars and icons. Renders a square block with a full
 * radius so it reads as a circular placeholder.
 */
export const SkeletonCircle = memo(function SkeletonCircle({
  size,
  style,
  shimmer = true,
}: {
  size: number;
  style?: ViewStyle;
  shimmer?: boolean;
}) {
  return (
    <SkeletonBlock
      width={size}
      height={size}
      radius={size / 2}
      style={style}
      shimmer={shimmer}
    />
  );
});

/**
 * Skeleton text line — a placeholder for a line of text.
 *
 * Its height is the line it stands in for: pass the `role` and the block takes `TypographyV2[role].lineHeight`.
 * It used to default to a 14pt bar, which is the height of no text role in this app (the smallest is 16pt) —
 * a placeholder that reserves less than the content that replaces it is a layout jump, not a loading state.
 * The measured reason is in `theme/skeletonGeometry.ts`: across the reference packages, 84 of 95 placeholder
 * layouts declare no dimension at all, and the widths the app's own placeholders were typing by hand
 * (478 literal props against 196 derived ones, `.flagship/ops/wave78SkeletonCallSites.cjs`) now default to a
 * proportion of the row from `SkeletonGeometry.width`.
 *
 * `height` remains as the documented override for the cases where a placeholder must sit on a baseline rather
 * than fill a line (§29 optical authority); a call site that names it must say why.
 */
export const SkeletonTextLine = memo(function SkeletonTextLine({
  width = SkeletonGeometry.width.long,
  role = 'body',
  height,
  style,
  shimmer = true,
}: {
  width?: number | string;
  /** The text role this line stands in for. The block reserves that role's line height. */
  role?: TypographyV2RoleName;
  height?: number;
  style?: ViewStyle;
  shimmer?: boolean;
}) {
  const line = height ?? TypographyV2[role].lineHeight;
  return (
    <SkeletonBlock
      width={width}
      height={line}
      radius={Math.min(line / 2, Radius.sm)}
      style={style}
      shimmer={shimmer}
    />
  );
});

/**
 * Skeleton image — for media placeholders with a correct aspect ratio. The
 * height is derived from the width and aspect ratio so the skeleton occupies
 * the same space the final image will, preventing layout shift.
 *
 * For percentage widths, the height is computed from the screen width at
 * render time via `useWindowDimensions` so the skeleton matches the final
 * image footprint.
 */
export const SkeletonImage = memo(function SkeletonImage({
  aspectRatio = 1,
  width = '100%',
  radius = Radius.lg,
  style,
  shimmer = true,
}: {
  aspectRatio?: number;
  width?: number | string;
  radius?: number;
  style?: ViewStyle;
  shimmer?: boolean;
}) {
  const { width: screenWidth } = useWindowDimensions();

  let computedHeight: number;
  if (typeof width === 'number') {
    computedHeight = width / aspectRatio;
  } else {
    // Percentage width — approximate from screen width. The parent container
    // is responsible for the actual layout; this gives a close-enough height
    // for the skeleton to match the final image footprint.
    const pct = parseFloat(width);
    const px = (screenWidth * pct) / 100;
    computedHeight = px / aspectRatio;
  }

  return (
    <SkeletonBlock
      width={width}
      height={computedHeight}
      radius={radius}
      style={style}
      shimmer={shimmer}
    />
  );
});
