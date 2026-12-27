/**
 * PosterPageSegments — Instagram-style frame progress segments for the
 * Poster composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). Thinner, quieter tracks than the viewer; rendered by
 * the parent only when there are multiple frames and no layer is selected.
 * Tapping a segment switches frames; long-press opens frame options. The
 * add-frame control sits at the end of the row.
 */
import React from 'react';
import { Text, View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Control, HitSlop } from '../../../theme/designTokens';
import { AppIcon } from '../../../components/common/AppIcon';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorPage } from '../../core/projectStore/composition';
import type { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { TOP_BAR_HEIGHT } from '../../shared/safeZone';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * The subset of the screen's StyleSheet styles the segments render. The
 * parent passes its full `styles` object; only these keys are read.
 */
export interface PosterPageSegmentsStyles {
  pageSegmentsContainer: ViewStyle;
  pageSegmentsRow: ViewStyle;
  pageSegmentTarget: ViewStyle;
  pageSegmentTrack: ViewStyle;
  pageSegmentFill: ViewStyle;
  pageSegmentAddTarget: ViewStyle;
  pageSegmentAdd: ViewStyle;
  pageSegmentNotice: TextStyle;
}

export interface PosterPageSegmentsProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterPageSegmentsStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Top safe-area inset (positions the row below the composer bar). */
  topInset: number;
  /** Document pages — one segment per frame. */
  pages: CreatorPage[];
  activePageIndex: number;
  /** Canonical page-change handler (resets transient selection). */
  goToPage: (index: number) => void;
  /** Haptic engine (medium on long-press). */
  haptic: Haptic;
  /** Opens the per-frame options menu (long-press on a segment). */
  setPageMenuIndex: (index: number | null) => void;
  pageCount: number;
  /** Adds a new frame (trailing "+" control; hidden at the 10-page cap). */
  handleAddFrame: () => void;
  /** Keep frame controls unavailable while inline text has an uncommitted edit. */
  navigationDisabled?: boolean;
}

export function PosterPageSegments({
  styles,
  colors,
  topInset,
  pages,
  activePageIndex,
  goToPage,
  haptic,
  setPageMenuIndex,
  pageCount,
  handleAddFrame,
  navigationDisabled = false,
}: PosterPageSegmentsProps) {
  const { t } = useAppTranslation('creator');
  const position = [styles.pageSegmentsContainer, { top: topInset + TOP_BAR_HEIGHT }];

  if (navigationDisabled) {
    return (
      <View style={position} pointerEvents="none">
        <Text accessibilityLiveRegion="polite" style={styles.pageSegmentNotice}>
          {t('poster.timeline.finishEditingTextSwitchFrames')}
        </Text>
      </View>
    );
  }

  return (
    <View style={position} pointerEvents="box-none">
      <View style={styles.pageSegmentsRow}>
        {pages.map((p, i) => (
          <AnimatedPressable
            key={p.id}
            onPress={() => goToPage(i)}
            onLongPress={() => { haptic.medium(); setPageMenuIndex(i); }}
            style={styles.pageSegmentTarget}
            // SR label carries position + total (composer.framePosition);
            // the flat tool dock never restates it visually.
            accessibilityLabel={t('composer.framePosition', { position: i + 1, total: pageCount })}
            accessibilityHint={t('composer.frameHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: i === activePageIndex }}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          >
            <View style={styles.pageSegmentTrack}>
              <View
                style={[
                  styles.pageSegmentFill,
                  {
                    flex: i === activePageIndex ? 1 : 0,
                    // Scrim fill — solid white for visited/active; the
                    // translucent track shows through for upcoming frames.
                    backgroundColor: i <= activePageIndex ? colors.scrimTextPrimary : 'transparent',
                  },
                ]}
              />
            </View>
          </AnimatedPressable>
        ))}
        {/* Add frame — sits at the end of the page dots row */}
        {pageCount < 10 && (
          <AnimatedPressable
            onPress={handleAddFrame}
            style={styles.pageSegmentAddTarget}
            accessibilityLabel={t('composer.addFrame')}
            accessibilityHint={t('composer.addFrameHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.row)}
          >
            <View style={styles.pageSegmentAdd}>
              <AppIcon concept="add" size="sm" color="scrimTextSecondary" decorative />
            </View>
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}
