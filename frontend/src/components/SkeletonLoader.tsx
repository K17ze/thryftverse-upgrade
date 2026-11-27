import React from 'react';
import { ViewStyle, StyleProp, DimensionValue } from 'react-native';
import { Radius } from '../theme/designTokens';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { SkeletonBlock } from './flagship/skeleton/SkeletonPrimitives';

// ── One placeholder implementation, one legacy entry point ────────────────────
// `SkeletonLoader` is the app's oldest placeholder. It used to run its own shimmer
// (a primary white sweep + a delayed brand-tinted sweep + a whole-block breathing pulse, with hand-typed
// travel constants) and its own set of composite placeholders. Both are gone.
//
// The sweep now comes from `SkeletonBlock`, which draws the single directional sweep grammar shared by
// FlagshipState, every flagship layout and this entry point (see `flagship/skeleton/shimmerSweep.tsx` for the
// EBAY-011/Vinted evidence trail). The props, the base colour (`colors.surface`) and the geometry of every
// consumer are unchanged — one implementation, not two placeholder engines.
//
// The composites were retired in Wave 78 (2026-11-23) against the reference measurement in
// `.flagship/ops/wave78ReferencePlaceholderGeometry.cjs` → `.flagship/metrics/reference-placeholder-geometry-wave78.json`:
// of 95 placeholder/empty/loading layouts across the five reference packages whose resource names survive, 84
// declare no hand-typed dimension, and the state each one draws is a component from the same design-system
// family as the live surface (`com.pinterest.design.empty.PinterestEmptyStateLayout`,
// `com.pinterest.component.legacy.grid.GridPlaceholderLoadingLayout`, `com.depop.view.EmptyContainerView`).
// These composites were the opposite: `ProductGridSkeleton` reserved 180pt of media and 12pt/10pt text bars
// while the masonry grid it previewed reserves media by aspect ratio and renders titles at 24pt line height;
// `ConversationListSkeleton` drew a 50pt circle for lists that carry no avatar at all (`ArchivedConversationsScreen`,
// `MutedConversationsScreen` — both now render `components/chat/ConversationManagementRowSkeleton`, which reads
// `ConversationManagementRow`'s own geometry); `ProfileSkeleton` duplicated `components/profile/ProfileSkeleton`,
// which is what the profile screens import; `StoriesRowSkeleton` had no consumer. `.flagship/ops/wave78AppSkeletonGeometry.cjs`
// is the instrument that read each placeholder against the surface previewed in the same file — the numbers are
// in `.flagship/metrics/app-skeleton-geometry-wave78.json`.
//
// Reduced motion still parks the sweep off-block, both through the `reducedMotion` prop and through the
// overlay's own system-level guard.

interface SkeletonProps {
  width: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  /** When true, disable shimmer/breathing animations (reduced motion). */
  reducedMotion?: boolean;
}

export function SkeletonLoader({ width, height, borderRadius = Radius.md, style, reducedMotion: reducedMotionProp = false }: SkeletonProps) {
  // OR the prop with the system/in-app setting so all consumers automatically
  // get reduced-motion compliance even when they don't pass the prop (§2.5).
  const systemReducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const reducedMotion = reducedMotionProp || systemReducedMotion;

  return (
    <SkeletonBlock
      width={width}
      height={height}
      radius={borderRadius}
      backgroundColor={colors.surface}
      style={style}
      shimmer={!reducedMotion}
    />
  );
}
