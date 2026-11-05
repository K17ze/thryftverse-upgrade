import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { Typography, Radius, Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  PRIMARY_FILTERS,
  primaryFilterLabelForKey,
  type NotificationFilter } from './notificationViewModels';

export interface NotificationFilterTabsProps {
  activeFilter: NotificationFilter;
  filterCounts: Record<NotificationFilter, number>;
  onSelect: (filter: NotificationFilter) => void;
}

/**
 * Primary pill-style filter tabs — always visible at the top of the list.
 * The most useful commerce/social filters get direct one-tap access; the
 * remaining filters stay behind the overflow funnel icon.
 */
export function NotificationFilterTabs({
  activeFilter,
  filterCounts,
  onSelect,
}: NotificationFilterTabsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View
      style={styles.filterTabRow}
      accessibilityRole="tablist"
      accessibilityLabel={t('filters.tabListA11y')}
    >
      {PRIMARY_FILTERS.map((filter) => {
        const isActive = activeFilter === filter.key;
        const count = filterCounts[filter.key] ?? 0;
        const label = primaryFilterLabelForKey(filter.key);
        return (
          <AnimatedPressable
            key={filter.key}
            style={[
              styles.filterTab,
              isActive && styles.filterTabActive,
            ]}
            onPress={() => { haptics.tap(); onSelect(filter.key); }}
            activeOpacity={0.7}
            scaleValue={0.96}
            hapticFeedback="light"
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={
              count > 0
                ? t('filters.tabA11yWithCount', { label, count })
                : t('filters.tabA11y', { label })
            }
          >
            <Text
              style={[
                styles.filterTabText,
                isActive && styles.filterTabTextActive,
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
            {count > 0 ? (
              <Text style={[styles.filterTabCount, isActive && styles.filterTabCountActive]}>
                {count > 99 ? '99+' : count}
              </Text>
            ) : null}
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  filterTabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingTop: Space.smPlus,
    paddingBottom: Space.xs },
  // The pill's box is declared, not inferred from its text. The sibling inbox
  // chips measured 28.6 dp tall on device (1080x2400 px @420 dpi) while they
  // relied on label height plus literal padding; `Control.hit` is this
  // codebase's 44 dp secondary/inline control token (the value Pinterest
  // publishes as `closeup_action_button_size`) and 22 components already use it
  // this way. Content is centred inside the drawn box, and no `hitSlop` is
  // needed to reach the standard.
  filterTab: {
    minHeight: Control.hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.smMd,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent' },
  // Active filter tab uses a solid brand fill, not brandSubtle (a 6% grey
  // wash). A solid fill creates a clear visual anchor at the top of the
  // screen and makes the selected state unmistakable at thumbnail scale.
  filterTabActive: {
    backgroundColor: colors.brand,
    borderColor: 'transparent' },
  filterTabText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  filterTabTextActive: {
    fontFamily: Typography.family.semibold,
    color: colors.textInverse },
  // The count used to ride `TypographyV2.meta.size - 1`, i.e. an 11 sp size no
  // token in the type scale declares. It takes the 12 sp label/meta tier and
  // stays subordinate to the filter label through colour and `tabular-nums`
  // rather than through a one-point decrement, so the scale has no orphan size.
  filterTabCount: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },
  filterTabCountActive: {
    color: colors.textInverse,
    opacity: 0.7 },
  });
}
