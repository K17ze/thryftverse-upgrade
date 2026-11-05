import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, Radius, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { HorizontalRail } from '../HorizontalRail';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface LookExploreFilterRailProps {
  /** Tag labels carried by the source look — the vocabulary Pinterest's
   *  related-pins filter reps expose above the "More to explore" feed. */
  options: string[];
  /** The active tag filter, or null for the unfiltered grid. */
  active: string | null;
  onSelect: (label: string | null) => void;
}

/**
 * Related-feed filter chips — Pinterest ships `related_pins_filter_rep`
 * selected/unselected reps above the related grid so a person can narrow
 * "More like this" to one facet of the pin they opened. Our vocabulary is
 * the source look's own tag labels (real data — the same labels the
 * backend ranks the related feed by), never a fabricated taxonomy.
 * Selected = filled chip, unselected = hairline ghost.
 */
function LookExploreFilterRailImpl({ options, active, onSelect }: LookExploreFilterRailProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('lookDetail');

  if (options.length < 2) return null;

  return (
    <HorizontalRail
      contentContainerStyle={styles.railContent}
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t('explore.filterRailA11y')}
    >
      <AnimatedPressable
        style={[styles.chip, !active && styles.chipActive]}
        onPress={() => onSelect(null)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={t('explore.filterAllA11y')}
        accessibilityState={{ selected: !active }}
      >
        <Text style={[styles.chipText, !active && styles.chipTextActive]}>
          {t('explore.filterAll')}
        </Text>
      </AnimatedPressable>
      {options.map((label) => {
        const selected = active === label;
        return (
          <AnimatedPressable
            key={label}
            style={[styles.chip, selected && styles.chipActive]}
            onPress={() => onSelect(selected ? null : label)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('explore.filterTagA11y', { tag: label })}
            accessibilityState={{ selected }}
          >
            <Text style={[styles.chipText, selected && styles.chipTextActive]} numberOfLines={1}>
              {label}
            </Text>
          </AnimatedPressable>
        );
      })}
    </HorizontalRail>
  );
}

export const LookExploreFilterRail = React.memo(LookExploreFilterRailImpl);

export interface LookExploreFilteredEmptyProps {
  /** The active filter label shown in the reset affordance — Pinterest's
   *  `related_pins_filtered_feed_reset_last_selection_button` ("Reset %1$s"). */
  tag: string;
  onReset: () => void;
}

/**
 * Filtered-empty state — `related_pins_filtered_feed_empty_text`
 * ("We don't have matches for those selections") rendered as a quiet
 * honest line plus a Reset affordance, not a dead end.
 */
function LookExploreFilteredEmptyImpl({ tag, onReset }: LookExploreFilteredEmptyProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('lookDetail');
  return (
    <View style={styles.filteredEmpty}>
      <Text style={styles.filteredEmptyText}>{t('explore.filteredEmpty', { tag })}</Text>
      <AnimatedPressable
        style={styles.resetChip}
        onPress={onReset}
        activeOpacity={0.85}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('explore.resetFilterA11y', { tag })}
      >
        <Text style={styles.resetChipText}>{t('explore.resetFilter', { tag })}</Text>
      </AnimatedPressable>
    </View>
  );
}

export const LookExploreFilteredEmpty = React.memo(LookExploreFilteredEmptyImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    railContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm,
      gap: Space.xs },
    // Filter reps — hairline ghost → filled on selection, matching the
    // selected/unselected rep grammar Pinterest draws for this rail. The box is
    // declared at `Control.hit` (44dp, the named inline-control class these reps
    // belong to) instead of being inferred from the label, which is what put the
    // sibling inbox chips at 28.6dp on device. Because the drawn box now clears
    // the floor, the `HitSlop.around(12)` that used to prop these reps up is
    // gone: padding outside a box overlaps its neighbours and steals their taps.
    chip: {
      minHeight: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.md,
      borderRadius: Radius.full,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.background },
    chipActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary },
    chipText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary },
    chipTextActive: { color: colors.textInverse },

    // ── Filtered-empty ──
    filteredEmpty: {
      paddingVertical: Space.xxl,
      paddingHorizontal: Space.lg,
      alignItems: 'center',
      gap: Space.sm },
    filteredEmptyText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center' },
    resetChip: {
      minHeight: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Space.xs,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt },
    resetChipText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary } });
}
