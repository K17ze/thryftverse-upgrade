import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Typography } from '../../theme/designTokens';
import type { ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { INVENTORY_SORT_OPTIONS, type InventorySortOption } from '../../hooks/inventory/types';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

export interface InventorySortMenuProps {
  sortOption: InventorySortOption;
  sortMenuOpen: boolean;
  onToggleMenu: () => void;
  onSelectOption: (option: InventorySortOption) => void;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}

/** Sort trigger row plus the inline dropdown menu it opens.
 *  Option grammar mirrors eBay seller_listings_impl_list_sort_*. */
export function InventorySortMenu({
  sortOption,
  sortMenuOpen,
  onToggleMenu,
  onSelectOption,
  colors,
  styles,
}: InventorySortMenuProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('inventory');
  const activeLabel = t(
    INVENTORY_SORT_OPTIONS.find((o) => o.key === sortOption)?.labelKey ?? 'sort.label',
  );

  return (
    <>
      <View style={styles.sortRow}>
        <Pressable
          onPress={onToggleMenu}
          style={styles.sortTrigger}
          accessibilityRole="button"
          accessibilityLabel={t('a11y.sortBy', { option: activeLabel })}
        >
          <AppIcon name="swap-vertical-outline" size={IconSize.xs} color="textMuted" accessible={false} />
          <Text style={styles.sortTriggerText} numberOfLines={1}>
            {activeLabel}
          </Text>
          <AppIcon name={sortMenuOpen ? 'chevron-up' : 'chevron-down'} size={IconSize.micro} color="textMuted" accessible={false} />
        </Pressable>
      </View>

      {/* Sort menu — inline dropdown */}
      {sortMenuOpen ? (
        <View style={styles.sortMenu}>
          {INVENTORY_SORT_OPTIONS.map((opt) => {
            const isActive = opt.key === sortOption;
            const label = t(opt.labelKey);
            return (
              <Pressable
                key={opt.key}
                onPress={() => { haptic.selection(); onSelectOption(opt.key); }}
                style={[styles.sortMenuItem, opt.key === INVENTORY_SORT_OPTIONS[INVENTORY_SORT_OPTIONS.length - 1].key && { borderBottomWidth: 0 }]}
                accessibilityRole="button"
                accessibilityLabel={t('a11y.sortBy', { option: label })}
              >
                <Text
                  style={[
                    styles.sortMenuItemText,
                    { color: isActive ? colors.brand : colors.textPrimary },
                    isActive && { fontFamily: Typography.family.semibold },
                  ]}
                >
                  {label}
                </Text>
                {isActive ? <AppIcon name="checkmark" size={IconSize.sm} color="brand" accessible={false} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </>
  );
}
