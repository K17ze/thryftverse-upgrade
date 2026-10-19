import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Typography } from '../../theme/designTokens';
import type { ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  INVENTORY_FILTER_TABS,
  type InventoryFilterTab,
  type InventoryTabCounts,
} from '../../hooks/inventory/types';
import type { InventoryScreenStyles } from './inventoryScreenStyles';

export interface InventoryFilterRailProps {
  activeFilter: InventoryFilterTab;
  onSelectFilter: (tab: InventoryFilterTab) => void;
  /**
   * eBay grammar — "Active (12)". Null counts render the bare label rather
   * than a fabricated number (e.g. 'offers'/'underReview' have no server
   * bucket in the totals payload).
   */
  counts?: InventoryTabCounts;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}

/** Filter tabs — underline indicator (InboxScreen segment rail pattern). */
export function InventoryFilterRail({ activeFilter, onSelectFilter, counts, colors, styles }: InventoryFilterRailProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('inventory');

  return (
    <View style={styles.filterRail}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRailContent}>
        {INVENTORY_FILTER_TABS.map((tab) => {
          const isActive = tab.key === activeFilter;
          const label = t(tab.labelKey);
          const count = counts?.[tab.key];
          const display = count != null ? t('tabs.withCount', { label, count }) : label;
          return (
            <Pressable
              key={tab.key}
              onPress={() => { haptic.selection(); onSelectFilter(tab.key); }}
              style={styles.filterTab}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={count != null ? t('a11y.tabWithCount', { label, count }) : label}
            >
              <Text
                style={[
                  styles.filterTabLabel,
                  { color: isActive ? colors.textPrimary : colors.textMuted },
                  isActive && { fontFamily: Typography.family.semibold },
                ]}
                numberOfLines={1}
              >
                {display}
              </Text>
              <View style={[styles.filterIndicator, isActive && { backgroundColor: colors.textPrimary }]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
