import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { BottomSheet } from '../BottomSheet';
import { haptics } from '../../utils/haptics';
import { Radius, Space, Control, FontFamily, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  OVERFLOW_FILTERS,
  filterLabelForKey,
  type NotificationFilter } from './notificationViewModels';

export interface NotificationFilterSheetProps {
  visible: boolean;
  onDismiss: () => void;
  activeFilter: NotificationFilter;
  filterCounts: Record<NotificationFilter, number>;
  onSelect: (filter: NotificationFilter) => void;
}

/**
 * Filter sheet — all filters behind a single overflow funnel icon.
 * No per-filter icons — the label is the object (AGENTS.md §4 anti
 * label-everything). The filter sheet is a selection list, not a settings
 * catalogue: label + count + checkmark is the complete grammar.
 */
export function NotificationFilterSheet({
  visible,
  onDismiss,
  activeFilter,
  filterCounts,
  onSelect,
}: NotificationFilterSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.65}
    >
      <View style={styles.overflowSheetContent}>
        <View style={styles.overflowSheetHeader}>
          <Text style={styles.overflowSheetTitle}>{t('filters.sheetTitle')}</Text>
          <AnimatedPressable
            onPress={onDismiss}
            style={styles.overflowCloseBtn}
            accessibilityRole="button"
            accessibilityLabel={t('filters.closeSheetA11y')}
            hitSlop={{ top: HitSlop.around(Control.iconCompact), bottom: HitSlop.around(Control.iconCompact), left: 8, right: 8 }}
          >
            <AppIcon name="close" size={Control.iconCompact} color="textSecondary" decorative />
          </AnimatedPressable>
        </View>
        <View style={styles.overflowList}>
          {OVERFLOW_FILTERS.map((filter) => {
            const isActive = activeFilter === filter.key;
            const count = filterCounts[filter.key] ?? 0;
            const label = filterLabelForKey(filter.key);
            return (
              <AnimatedPressable
                key={filter.key}
                style={[
                  styles.overflowRow,
                  isActive && styles.overflowRowActive,
                ]}
                onPress={() => {
                  haptics.tap();
                  onSelect(filter.key);
                }}
                activeOpacity={0.7}
                scaleValue={0.985}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={
                  count > 0
                    ? t('filters.rowA11yWithCount', { label, count })
                    : t('filters.rowA11y', { label })
                }
                accessibilityState={{ selected: isActive }}
              >
                <Text
                  style={[
                    styles.overflowRowText,
                    isActive && styles.overflowRowTextActive,
                  ]}
                >
                  {label}
                </Text>
                <View style={styles.overflowRowRight}>
                  {count > 0 ? (
                    <Text style={styles.overflowCountText}>{count}</Text>
                  ) : null}
                  {isActive ? (
                    <AppIcon name="checkmark" size="sm" color="brand" decorative />
                  ) : null}
                </View>
              </AnimatedPressable>
            );
          })}
        </View>
      </View>
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  overflowSheetContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.xl },
  overflowSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.md,
    paddingHorizontal: Space.xs },
  overflowSheetTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: FontFamily.bold,
    color: colors.textPrimary },
  overflowCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  overflowList: {
    gap: Space.xs },
  // Selection row — the row IS the 44pt touch target. No icon container,
  // no count pill: label left, count + checkmark right (Telegram/Instagram
  // filter-sheet grammar). Count is quiet tabular metadata, not a badge.
  overflowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Control.row,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.lg,
    backgroundColor: 'transparent' },
  overflowRowActive: {
    backgroundColor: colors.surfaceAlt },
  overflowRowText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    color: colors.textPrimary },
  overflowRowTextActive: {
    fontFamily: FontFamily.semibold,
    color: colors.brand },
  overflowRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  overflowCountText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },
  });
}
