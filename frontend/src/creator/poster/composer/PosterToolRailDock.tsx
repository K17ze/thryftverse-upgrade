/**
 * PosterToolRailDock — the default bottom surface of the Poster composer.
 *
 * The tool strip follows the active editing context. More stays at its trailing edge.
 *
 * Rendered by the parent only when `bottomSurface === 'tools'` — one
 * bottom surface at a time per the spec. The rail recedes during active
 * layer manipulation via the shared `chromeFadeStyle`.
 */
import React from 'react';
import { View, Text, StyleSheet, type LayoutChangeEvent, type ViewStyle, type TextStyle } from 'react-native';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Scrim } from '../../../theme/designTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ResolvedContextToolRail } from '../../controls/ContextToolRail';
import type { ContextToolRailModel } from '../../controls/ContextToolRail';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { ActiveSheet } from '../useActiveSheet';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The subset of the screen's StyleSheet styles the tool rail renders. The
 * parent passes its full `styles` object; only these keys are read.
 */
export interface PosterToolRailDockStyles {
  bottomRailContainer: ViewStyle;
  bottomRailContent: ViewStyle;
  bottomRailGlassDock: ViewStyle;
  frameBadgePill: ViewStyle;
  frameCountText: TextStyle;
  frameCountDivider: TextStyle;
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
  hasMultipleFrames: boolean;
  /** Currently selected layer (suppresses the frame badge when set). */
  selectedLayer: CreatorLayer | null;
  activePageIndex: number;
  pageCount: number;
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
  hasMultipleFrames,
  selectedLayer,
  activePageIndex,
  pageCount,
  openSheet,
  railModel,
  moreSummary,
}: PosterToolRailDockProps) {
  const { t } = useAppTranslation('creator');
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
      <View style={styles.bottomRailContent} onLayout={onLayout}>
        {/* Frame position label — non-interactive; page dots at top
            handle navigation. The frame organizer is in the More menu. */}
        {hasMultipleFrames && !selectedLayer && (
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={t('composer.framePosition', { position: activePageIndex + 1, total: pageCount })}
            style={styles.frameBadgePill}
          >
            <Text style={styles.frameCountText}>
              {activePageIndex + 1}<Text style={styles.frameCountDivider}> / </Text>{pageCount}
            </Text>
          </View>
        )}

        <View style={styles.bottomRailGlassDock}>
          <ResolvedContextToolRail
            model={railModel}
            onOverflowPress={() => openSheet('overflow')}
            style={styles.contextRail}
            moreSummary={moreSummary}
          />
        </View>

      </View>
    </Reanimated.View>
  );
}
