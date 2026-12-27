/**
 * PosterToolRailDock — the default bottom surface of the Poster composer.
 *
 * One flat tool strip floating over the media scrim: the rail follows the
 * active editing context and "More" stays at its trailing edge. Frame
 * position is owned by the page segments below the top bar (Design.md —
 * "Keep frame navigation below the top bar"), so this dock carries editing
 * tools only and never restates position with a second readout.
 *
 * Rendered by the parent only when `bottomSurface === 'tools'` — one
 * bottom surface at a time per the spec. The rail recedes during active
 * layer manipulation via the shared `chromeFadeStyle`.
 */
import React from 'react';
import { View, StyleSheet, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Scrim } from '../../../theme/designTokens';
import { ResolvedContextToolRail } from '../../controls/ContextToolRail';
import type { ContextToolRailModel } from '../../controls/ContextToolRail';
import type { ActiveSheet } from '../useActiveSheet';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The subset of the screen's StyleSheet styles the tool rail renders. The
 * parent passes its full `styles` object; only these keys are read.
 */
export interface PosterToolRailDockStyles {
  bottomRailContainer: ViewStyle;
  bottomRailContent: ViewStyle;
  contextRail: ViewStyle;
}

export interface PosterToolRailDockProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterToolRailDockStyles;
  /** Bottom safe-area inset (padding under the rail). */
  bottomInset: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Reanimated animated opacity — recedes chrome during manipulation. */
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  /** Whether the rail should ignore touches (layer being dragged). */
  isManipulating: boolean;
  /** Opens the tools overflow sheet. */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** The resolved rail model from usePosterToolRail. */
  railModel: ContextToolRailModel;
  /** Summary data for the "More" button. */
  moreSummary: { count: number; firstLabel?: string };
}

export function PosterToolRailDock({
  styles,
  bottomInset,
  onLayout,
  chromeFadeStyle,
  isManipulating,
  openSheet,
  railModel,
  moreSummary,
}: PosterToolRailDockProps) {
  return (
    <Reanimated.View style={[styles.bottomRailContainer, { paddingBottom: bottomInset }, chromeFadeStyle]} pointerEvents={isManipulating ? 'none' : 'auto'}>
      {/* Material rule: the rail is transient chrome floating over media —
          always-dark Scrim.bottom, never a themed panel fill. Opaque themed
          surfaces (colors.surface / surfaceElevated) are reserved for modal
          work surfaces — the effects sheet, the Look items/layout/effects
          panels — which own the bottom edge until dismissed. */}
      <LinearGradient
        colors={Scrim.bottom.colors}
        locations={Scrim.bottom.locations}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* Flat strip: the measured, padded row that owns the dock layout and
          the safe-area clearance the frame tray reads. The rail sits directly
          on the scrim — the scrim already provides glyph contrast, so there
          is no nested dock surface between it and the canvas. */}
      <View style={styles.bottomRailContent} onLayout={onLayout}>
        <ResolvedContextToolRail
          model={railModel}
          onOverflowPress={() => openSheet('overflow')}
          style={styles.contextRail}
          moreSummary={moreSummary}
        />
      </View>
    </Reanimated.View>
  );
}