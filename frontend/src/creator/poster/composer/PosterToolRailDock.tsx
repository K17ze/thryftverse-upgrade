/**
 * PosterToolRailDock — the default bottom surface of the Poster composer.
 *
 * The tool strip follows the active editing context. More stays at its
 * trailing edge, and the share shortcut appears when selection replaces
 * the primary Next action in the top bar.
 *
 * Rendered by the parent only when `bottomSurface === 'tools'` — one
 * bottom surface at a time per the spec. The rail recedes during active
 * layer manipulation via the shared `chromeFadeStyle`.
 */
import React from 'react';
import { View, Text, StyleSheet, type ViewStyle, type TextStyle } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Scrim } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ContextToolRail } from '../ContextToolRail';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { ToolContext, ToolGroup } from '../../core/toolRegistry';
import type { useHaptic } from '../../../hooks/useHaptic';
import type { ActiveSheet } from '../useActiveSheet';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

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
  bottomStoryPostBtn: ViewStyle;
}

export interface PosterToolRailDockProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterToolRailDockStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Bottom safe-area inset (padding under the rail). */
  bottomInset: number;
  /** Reanimated animated opacity — recedes chrome during manipulation. */
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  /** Whether the rail should ignore touches (layer being dragged). */
  isManipulating: boolean;
  hasMultipleFrames: boolean;
  /** Currently selected layer (suppresses the frame badge when set). */
  selectedLayer: CreatorLayer | null;
  showShareShortcut: boolean;
  activePageIndex: number;
  pageCount: number;
  /** The resolved ToolContext (editor mode + selection state). */
  activeToolContext: ToolContext;
  /** Tool groups from buildPosterToolRail. */
  toolGroups: ToolGroup[];
  /** Opens a mutually-exclusive sheet ('overflow' for More, 'publish' for Send). */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** Haptic engine (medium on Send). */
  haptic: Haptic;
}

export function PosterToolRailDock({
  styles,
  colors,
  bottomInset,
  chromeFadeStyle,
  isManipulating,
  hasMultipleFrames,
  selectedLayer,
  showShareShortcut,
  activePageIndex,
  pageCount,
  activeToolContext,
  toolGroups,
  openSheet,
  haptic,
}: PosterToolRailDockProps) {
  const { t } = useAppTranslation('creator');
  return (
    <Reanimated.View style={[styles.bottomRailContainer, { paddingBottom: bottomInset }, chromeFadeStyle]} pointerEvents={isManipulating ? 'none' : 'auto'}>
      <LinearGradient
        colors={Scrim.bottom.colors}
        locations={Scrim.bottom.locations}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.bottomRailContent}>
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
          <ContextToolRail
            context={activeToolContext}
            groups={toolGroups}
            onOverflowPress={() => openSheet('overflow')}
            style={styles.contextRail}
          />
        </View>

        {showShareShortcut && (
          <AnimatedPressable
            onPress={() => { haptic.medium(); openSheet('publish'); }}
            style={[styles.bottomStoryPostBtn, { backgroundColor: colors.brand }]}
            accessibilityRole="button"
            accessibilityLabel={t('composer.shareStory')}
            accessibilityHint={t('composer.shareStoryHint')}
            hitSlop={0}
          >
            <AppIcon name="paper-plane" size="lg" color="textInverse" decorative />
          </AnimatedPressable>
        )}
      </View>
    </Reanimated.View>
  );
}
