import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sellFormStyles as styles } from './sellFormStyles';

interface SellQuickActionsRowProps {
  onBulkListing: () => void;
  onInventory: () => void;
  onSellerHub: () => void;
}

/**
 * Quick actions for related seller tasks — transparent 44pt targets with
 * 20-24pt glyphs (AGENTS.md §4). The screen gates this row to a fresh
 * (empty) form so it never clutters an in-progress listing.
 */
export function SellQuickActionsRow({
  onBulkListing,
  onInventory,
  onSellerHub,
}: SellQuickActionsRowProps) {
  const { colors } = useAppTheme();
  const { t: tSell } = useAppTranslation('sell');
  const actions = [
    {
      key: 'bulk',
      icon: 'copy',
      label: t('listing.create.bulkList'),
      onPress: onBulkListing,
      a11yLabel: tSell('quickActions.bulkA11y'),
      a11yHint: tSell('quickActions.bulkHint'),
    },
    {
      key: 'inventory',
      icon: 'grid',
      label: t('listing.create.inventory'),
      onPress: onInventory,
      a11yLabel: tSell('quickActions.inventoryA11y'),
      a11yHint: tSell('quickActions.inventoryHint'),
    },
    {
      key: 'hub',
      icon: 'storefront',
      label: t('listing.create.hub'),
      onPress: onSellerHub,
      a11yLabel: tSell('quickActions.hubA11y'),
      a11yHint: tSell('quickActions.hubHint'),
    },
  ] as const;
  return (
    <View style={styles.sellQuickActions}>
      {actions.map((action) => (
        <AnimatedPressable
          key={action.key}
          style={styles.sellQuickAction}
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={action.a11yLabel}
          accessibilityHint={action.a11yHint}
        >
          <AppIcon name={action.icon} size={IconSize.lg} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.sellQuickActionLabel, { color: colors.textSecondary }]}>{action.label}</Text>
        </AnimatedPressable>
      ))}
    </View>
  );
}
