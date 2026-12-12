import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { INVENTORY_SORT_OPTIONS, type InventorySortOption } from '../../hooks/inventory/types';
import { SortOptionsMenu } from '../filters/SortOptionsMenu';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

export interface InventorySortMenuProps {
  sortOption: InventorySortOption;
  sortMenuOpen: boolean;
  onToggleMenu: () => void;
  onSelectOption: (option: InventorySortOption) => void;
  styles: InventoryScreenStyles;
}

/** Sort trigger row plus the inline dropdown menu it opens.
 *  Option grammar mirrors eBay seller_listings_impl_list_sort_*. */
export function InventorySortMenu({
  sortOption,
  sortMenuOpen,
  onToggleMenu,
  onSelectOption,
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
          <AppIcon concept="sort" size={IconSize.xs} color="textMuted" accessible={false} />
          <Text style={styles.sortTriggerText} numberOfLines={1}>
            {activeLabel}
          </Text>
          <AppIcon name={sortMenuOpen ? 'chevron-up' : 'chevron-down'} size={IconSize.micro} color="textMuted" accessible={false} />
        </Pressable>
      </View>

      {/* The option list is the shared sort control: a radiogroup with checked
         state, presented as a sheet. This surface used to write its own inline
         dropdown and announce each option as a plain button, so the active sort
         was never voiced as selected. */}
      <SortOptionsMenu<InventorySortOption>
        options={INVENTORY_SORT_OPTIONS.map((opt) => ({
          value: opt.key,
          label: t(opt.labelKey),
          accessibilityLabel: t('a11y.sortBy', { option: t(opt.labelKey) }),
        }))}
        activeValue={sortOption}
        onSelect={(option) => { haptic.selection(); onSelectOption(option); }}
        open={sortMenuOpen}
        onDismiss={onToggleMenu}
      />
    </>
  );
}
