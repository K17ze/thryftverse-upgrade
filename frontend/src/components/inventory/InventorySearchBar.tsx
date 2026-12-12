import React from 'react';
import { Pressable, TextInput, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { HitSlop } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface InventorySearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  /**
   * Clears the term outright. Distinct from `onChangeText('')`: typing is
   * debounced because a request per keystroke is not what a seller means, but a
   * tap on the clear affordance is a deliberate act and takes effect at once.
   */
  onClear: () => void;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}

/** Inventory search field — eBay `seller_hub_lists_find_items` ("Find
 *  items") grammar: title/brand query with a clear affordance. */
export function InventorySearchBar({ value, onChangeText, onClear, colors, styles }: InventorySearchBarProps) {
  const { t } = useAppTranslation('inventory');
  return (
    <View style={styles.searchWrap}>
      <AppIcon concept="search" size={IconSize.sm} color="textMuted" style={styles.searchIcon} accessible={false} />
      <TextInput autoCorrect={false} autoCapitalize="none"
        style={styles.searchInput}
        placeholder={t('search.placeholder')}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChangeText}
        accessibilityLabel={t('search.a11yLabel')}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel={t('search.clear')}
          hitSlop={HitSlop.around(IconSize.sm)}
        >
          <AppIcon name="close-circle" size={IconSize.sm} color="textMuted" accessible={false} />
        </Pressable>
      ) : null}
    </View>
  );
}
