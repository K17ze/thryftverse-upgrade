import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Keyboard } from 'react-native';
import { NativeSheet } from '../../platform/native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { FontFamily, Space, Control, Radius, Stroke, ChromeGeometry } from '../../theme/designTokens';
import { DENSITY_CONFIGS } from '../../theme/density';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { SHOP_SORT_VALUES, type ShopSortOption } from '../filters/filterTypes';
import { useSortLabel } from '../filters/useContextualSortOptions';

export interface ShopInventoryControlsProps {
  searchText: string;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  sort: ShopSortOption;
  onSortChange: (sort: ShopSortOption) => void;
  busy?: boolean;
}

/** One input boundary; ordinary utility actions remain transparent. */
export function ShopInventoryControls({ searchText, onSearchChange, onClearSearch, sort, onSortChange, busy }: ShopInventoryControlsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const sortLabel = useSortLabel();
  const [sortVisible, setSortVisible] = useState(false);
  return (
    <View style={styles.wrap}>
      <View style={[styles.inputRow, { borderColor: colors.border }]}>
        <AppIcon concept="search" size="md" color="textMuted" decorative />
        <TextInput
          value={searchText}
          onChangeText={onSearchChange}
          maxLength={120}
          placeholder={t('shop.searchPlaceholder')}
          accessibilityLabel={t('shop.searchPlaceholder')}
          accessibilityHint={t('shop.searchHint')}
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary }]}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => Keyboard.dismiss()}
          accessibilityState={{ busy: Boolean(busy) }}
        />
        {searchText ? <Pressable accessibilityRole="button" accessibilityLabel={t('shop.clear')} accessibilityHint={t('shop.clearHint')}
          onPress={onClearSearch} style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}>
          <AppIcon concept="close" size="md" color="textPrimary" decorative />
        </Pressable> : null}
      </View>
      <Pressable onPress={() => { Keyboard.dismiss(); setSortVisible(true); }}
        accessibilityRole="button" accessibilityLabel={t('shop.sortA11y', { sort: sortLabel(sort) })}
        accessibilityHint={t('shop.sortHint')}
        accessibilityState={{ expanded: sortVisible }}
        style={({ pressed }) => [styles.sort, { opacity: pressed ? 0.6 : 1 }]}>
        <AppIcon name="swap-vertical" size="md" color="textPrimary" decorative />
        <Text style={[styles.label, { color: colors.textPrimary }]}>{sortLabel(sort)}</Text>
      </Pressable>
      <NativeSheet visible={sortVisible} onDismiss={() => setSortVisible(false)} snapPoints={['half', 'full']}>
        <View style={styles.options}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t('shop.sort')}</Text>
          {SHOP_SORT_VALUES.map(option => <Pressable key={option} accessibilityRole="radio"
            accessibilityState={{ checked: option === sort }} accessibilityLabel={sortLabel(option)} accessibilityHint={t('shop.applySortHint')}
            onPress={() => { onSortChange(option); setSortVisible(false); }}
            style={({ pressed }) => [styles.option, { borderBottomColor: colors.border, opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{sortLabel(option)}</Text>
            {option === sort ? <AppIcon concept="check" size="standard" color="textPrimary" decorative /> : null}
          </Pressable>)}
        </View>
      </NativeSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: Space.md, paddingBottom: Space.sm, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  // Search capsule — the reference grammar draws the field fully rounded;
  // ChromeGeometry.searchField is the published 48pt minimum.
  inputRow: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: Stroke.standard, borderRadius: Radius.full, paddingStart: Space.smMd },
  input: { flex: 1, minWidth: 0, minHeight: ChromeGeometry.searchField, paddingVertical: Space.smPlus, paddingHorizontal: Space.sm, fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.regular },
  icon: { width: Control.hit, minHeight: Control.hit, alignItems: 'center', justifyContent: 'center' },
  sort: { minHeight: Control.hit, flexDirection: 'row', alignItems: 'center', maxWidth: 130, gap: Space.xsSm },
  label: { fontSize: TypographyV2.body.size, fontFamily: FontFamily.medium, flexShrink: 1 },
  options: { paddingHorizontal: Space.mdLg, paddingBottom: Space.lg },
  title: { fontSize: TypographyV2.itemTitle.size, fontFamily: TypographyV2.itemTitle.fontFamily, paddingVertical: Space.md },
  option: { minHeight: DENSITY_CONFIGS.compact.rowHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, gap: Space.smMd },
});
