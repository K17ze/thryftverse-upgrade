import React, { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { TypographyV2 } from '../../theme/typography.v2';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AppInput } from '../ui/AppInput';
import { AnimatedPressable } from '../AnimatedPressable';

export type CoOwnSortOption = 'newest' | 'price' | 'activity' | 'movers';
const OPTIONS: Array<{ value: CoOwnSortOption; label: string; description: string }> = [
  { value: 'newest', label: 'Newest', description: 'Most recently listed' },
  { value: 'price', label: 'Unit price: low to high', description: 'Lowest reference price first' },
  { value: 'activity', label: 'Most active', description: 'Highest settled trading volume in 24 hours' },
  { value: 'movers', label: 'Largest 24h move', description: 'Largest reported price change, up or down' },
];

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  sort: CoOwnSortOption;
  onSortChange: (sort: CoOwnSortOption) => void;
  placeholder: string;
}

/** Search stays in place while the catalogue scrolls; sort is a temporary selection task. */
export function CoOwnMarketControls({ query, onQueryChange, sort, onSortChange, placeholder }: Props) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const selected = OPTIONS.find(option => option.value === sort)!;
  return (
    <View style={styles.controls}>
      <View style={styles.search}>
        <AppInput value={query} onChangeText={onQueryChange} placeholder={placeholder}
          accessibilityLabel={placeholder} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          onSubmitEditing={Keyboard.dismiss}
          prefix={<Ionicons name="search-outline" size={20} color={colors.textSecondary} accessible={false} />}
          suffix={query ? <AnimatedPressable onPress={() => onQueryChange('')} style={styles.iconTarget}
            accessibilityRole="button" accessibilityLabel="Clear market search">
            <Ionicons name="close" size={20} color={colors.textSecondary} accessible={false} />
          </AnimatedPressable> : undefined} />
      </View>
      <AnimatedPressable onPress={() => { Keyboard.dismiss(); setOpen(true); }} style={styles.sort}
        accessibilityRole="button" accessibilityLabel={`Sort markets: ${selected.label}`}
        accessibilityState={{ expanded: open }}>
        <Text style={[styles.sortLabel, { color: colors.textPrimary }]}>Sort</Text>
        <Ionicons name="chevron-down" size={16} color={colors.textSecondary} accessible={false} />
      </AnimatedPressable>
      <Modal visible={open} transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={() => setOpen(false)}>
        <View style={[styles.modal, { backgroundColor: colors.overlay }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close sort options" />
          <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Sort markets</Text>
              <AnimatedPressable onPress={() => setOpen(false)} style={styles.iconTarget} accessibilityRole="button" accessibilityLabel="Close sort options">
                <Ionicons name="close" size={22} color={colors.textPrimary} accessible={false} />
              </AnimatedPressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {OPTIONS.map(option => <AnimatedPressable key={option.value}
                onPress={() => { onSortChange(option.value); setOpen(false); }}
                accessibilityRole="radio" accessibilityState={{ checked: sort === option.value }}
                accessibilityLabel={option.label} accessibilityHint={option.description}
                style={[styles.option, { borderTopColor: colors.borderSubtle }]}>
                <View style={styles.optionCopy}>
                  <Text style={[styles.optionLabel, { color: colors.textPrimary }]}>{option.label}</Text>
                  <Text style={[styles.description, { color: colors.textSecondary }]}>{option.description}</Text>
                </View>
                {sort === option.value && <Ionicons name="checkmark" size={22} color={colors.textPrimary} accessible={false} />}
              </AnimatedPressable>)}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 12 },
  search: { flex: 1, minWidth: 0 },
  sort: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  sortLabel: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  iconTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  modal: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 20, maxHeight: '80%' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, paddingBottom: 8 },
  heading: { fontSize: TypographyV2.sectionTitle.size, fontFamily: TypographyV2.sectionTitle.fontFamily },
  option: { minHeight: 68, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth },
  optionCopy: { flex: 1, gap: 4 },
  optionLabel: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  description: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
});
