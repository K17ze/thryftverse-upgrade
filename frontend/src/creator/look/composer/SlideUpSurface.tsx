import React from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { BottomSurfaceTransition } from '../../shared/BottomSurfaceTransition';

// ── SlideUpSurface — bottom-anchored host for the Look composer's panels ──
// Per spec: "Reanimated for surface transitions (slide in/out)." The slide +
// fade itself now lives in the shared BottomSurfaceTransition primitive
// (creator/shared) so the Look panels, the Poster docks and the tools rails
// all share one motion spec: Motion.tier.deliberate on Motion.easing.entrance
// in, Motion.easing.exit out, instant under reduced motion.
//
// `active` defaults to true for the original mount-only usage; the
// LookBottomSurfaces call sites pass the live bottomSurface discriminator so
// closing a panel plays the exit leg instead of hard-unmounting.
// Per §5.14: entrance uses timing (ease-out), not spring — spring is
// reserved for direct manipulation or mode selection.
export function SlideUpSurface({
  children, bottomInset, onLayout, active = true,
}: {
  children: React.ReactNode;
  bottomInset: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Whether this surface is the active bottom surface (default: mounted = active). */
  active?: boolean;
}) {
  return (
    <BottomSurfaceTransition active={active} bottomInset={bottomInset} onLayout={onLayout}>
      {children}
    </BottomSurfaceTransition>
  );
}
