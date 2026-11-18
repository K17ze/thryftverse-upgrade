// ── Preview ghost loading ──────────────────────────────────────────
// preview_ghost_loading parity (research §A.10): Snap renders a bundled
// placeholder that is the *skeleton of the final layout* while the real
// preview composes — never a grey box, never a spinner. While this
// document's pages are still hydrating, this block occupies exactly the
// canvas region the live render will fill, painted with the authored
// canvas background when it can be produced synchronously (color and
// gradient are pure style) and a muted fill when it cannot (image/blur
// backgrounds need a decode that has not happened yet).
//
// No shimmer, no invented layers — the swap to the live canvas is a
// content fill inside identical geometry, not a layout change.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { gradientEndpoints } from '../../../modules/thryft-media-export/src/backgroundGeometry';
import { Radius, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { ScrimChrome } from '../shared/scrimChrome';
import type { CreatorBackground, CreatorDocument } from '../core/projectStore/composition';

export interface PreviewGhostLoadingProps {
  /** The document being hydrated — supplies the authored background so
   *  the ghost matches the canvas the live preview will render. */
  document: CreatorDocument;
  /** Pixel bounds of the canvas region the live preview occupies. The
   *  caller computes them with the same aspect-fit math as the live path
   *  so ghost and content are pixel-identical in size and position. */
  width: number;
  height: number;
  /** Honest status copy rendered inside the canvas region. */
  label: string;
}

/**
 * The authored canvas background, painted only when it is free to render
 * — a flat fill or a pure-style gradient. 'image' and 'blur' backgrounds
 * require a media decode that has not run; the muted fill underneath is
 * the honest stand-in for those.
 */
function GhostCanvasBackground({
  background,
  width,
  height,
}: {
  background: CreatorBackground;
  width: number;
  height: number;
}) {
  if (background.type === 'color') {
    const backgroundColor = background.value;
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor }]}
      />
    );
  }
  if (background.type === 'gradient') {
    const stops = background.gradientStops && background.gradientStops.length >= 2
      ? background.gradientStops
      : [
          { position: 0, color: background.value },
          { position: 1, color: background.secondaryValue ?? '#000000' },
        ];
    const [first, second, ...rest] = stops;
    const { start, end } = gradientEndpoints(width, height, background.gradientAngle);
    return (
      <LinearGradient
        pointerEvents="none"
        colors={[first.color, second.color, ...rest.map((stop) => stop.color)]}
        locations={[first.position, second.position, ...rest.map((stop) => stop.position)]}
        style={StyleSheet.absoluteFill}
        start={start}
        end={end}
      />
    );
  }
  return null;
}

export function PreviewGhostLoading({ document, width, height, label }: PreviewGhostLoadingProps) {
  const { colors } = useAppTheme();
  return (
    <View
      // Muted fill for media that can't render synchronously — a recessed
      // scrim well in the always-dark editor room, not a themed surface
      // that would flash light-grey on light app themes.
      style={[styles.canvas, { width, height, backgroundColor: ScrimChrome.trackWell }]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <GhostCanvasBackground background={document.canvas.background} width={width} height={height} />
      <Text
        style={[styles.caption, { color: colors.scrimTextSecondary }]}
        accessible={false}
        importantForAccessibility="no"
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Matches the live canvas chrome: CreatorCanvas rounds to Radius.lg in
  // view/preview modes, so the ghost uses the same corner geometry.
  canvas: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center' },
  caption: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center' } });
