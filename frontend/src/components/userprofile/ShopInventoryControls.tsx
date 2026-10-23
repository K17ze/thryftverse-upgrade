import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Keyboard } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeSheet } from '../../platform/native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FontFamily } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { UserListingSort } from '../../services/listingsApi';

export interface ShopInventoryControlsProps {
  searchText: string;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  sort: UserListingSort;
  onSortChange: (sort: UserListingSort) => void;
  busy?: boolean;
}

const sorts: UserListingSort[] = ['newest', 'price_asc', 'price_desc'];

/** One input boundary; ordinary utility actions remain transparent. */
export function ShopInventoryControls({ searchText, onSearchChange, onClearSearch, sort, onSortChange, busy }: ShopInventoryControlsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const [sortVisible, setSortVisible] = useState(false);
  return (
    <View style={styles.wrap}>
      <View style={[styles.inputRow, { borderColor: colors.border }]}>
        <Ionicons name="search-outline" size={20} color={colors.textMuted} accessible={false} />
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
          <Ionicons name="close" size={20} color={colors.textPrimary} />
        </Pressable> : null}
      </View>
      <Pressable onPress={() => { Keyboard.dismiss(); setSortVisible(true); }}
        accessibilityRole="button" accessibilityLabel={t('shop.sortA11y', { sort: t(`shop.${sort}`) })}
        accessibilityHint={t('shop.sortHint')}
        accessibilityState={{ expanded: sortVisible }}
        style={({ pressed }) => [styles.sort, { opacity: pressed ? 0.6 : 1 }]}>
        <Ionicons name="swap-vertical-outline" size={20} color={colors.textPrimary} />
        <Text style={[styles.label, { color: colors.textPrimary }]}>{t(`shop.${sort}`)}</Text>
      </Pressable>
      <NativeSheet visible={sortVisible} onDismiss={() => setSortVisible(false)} snapPoints={['half', 'full']}>
        <View style={styles.options}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t('shop.sort')}</Text>
          {sorts.map(option => <Pressable key={option} accessibilityRole="radio"
            accessibilityState={{ checked: option === sort }} accessibilityLabel={t(`shop.${option}`)} accessibilityHint={t('shop.applySortHint')}
            onPress={() => { onSortChange(option); setSortVisible(false); }}
            style={({ pressed }) => [styles.option, { borderBottomColor: colors.border, opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{t(`shop.${option}`)}</Text>
            {option === sort ? <Ionicons name="checkmark" size={22} color={colors.textPrimary} /> : null}
          </Pressable>)}
        </View>
      </NativeSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputRow: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingStart: 12 },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 10, paddingHorizontal: 8, fontSize: 15, fontFamily: FontFamily.regular },
  icon: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sort: { minHeight: 44, flexDirection: 'row', alignItems: 'center', maxWidth: 130, gap: 6 },
  label: { fontSize: 14, fontFamily: FontFamily.medium, flexShrink: 1 },
  options: { paddingHorizontal: 20, paddingBottom: 24 },
  title: { fontSize: 18, fontFamily: FontFamily.semibold, paddingVertical: 16 },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
});
