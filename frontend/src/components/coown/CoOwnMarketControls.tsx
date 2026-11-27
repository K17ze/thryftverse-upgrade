import React, { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { ModalBottomSheet } from '../ModalBottomSheet';
import { TypographyV2 } from '../../theme/typography.v2';
import { Control, Space, RowGeometry } from '../../theme/designTokens';
import { AppInput } from '../ui/AppInput';
import { AnimatedPressable } from '../AnimatedPressable';

export type CoOwnSortOption = 'newest' | 'price' | 'price_desc' | 'activity' | 'movers';
const OPTIONS: Array<{ value: CoOwnSortOption; label: string; controlLabel: string; description: string }> = [
  { value: 'newest', label: 'Newest', controlLabel: 'Newest', description: 'Most recently listed' },
  { value: 'price', label: 'Reference price: low to high', controlLabel: 'Price ↑', description: 'Lowest reference price first' },
  { value: 'price_desc', label: 'Reference price: high to low', controlLabel: 'Price ↓', description: 'Highest reference price first' },
  { value: 'activity', label: 'Most active', controlLabel: 'Active', description: 'Highest settled trading volume in 24 hours' },
  { value: 'movers', label: 'Largest 24h move', controlLabel: '24h move', description: 'Largest reported price change, up or down' },
];
const INLINE_CONTENT_MIN_WIDTH = 296;

export function shouldStackMarketControls(width: number, fontScale: number): boolean {
  const contentWidth = Math.max(0, width - Space.md * 2);
  return contentWidth < INLINE_CONTENT_MIN_WIDTH * Math.max(fontScale, 1);
}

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
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const stacked = shouldStackMarketControls(measuredWidth || windowWidth, fontScale);
  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0 && width !== measuredWidth) setMeasuredWidth(width);
  };
  const selected = OPTIONS.find(option => option.value === sort)!;
  return (
    <View onLayout={handleLayout} style={[styles.controls, stacked && styles.controlsStacked]}>
      <View style={[styles.search, stacked && styles.searchStacked]}>
        <AppInput value={query} onChangeText={onQueryChange} placeholder={placeholder}
          accessibilityLabel={placeholder} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          onSubmitEditing={Keyboard.dismiss}
          prefix={<AppIcon concept="search" size="md" color="textSecondary" decorative />}
          suffix={query ? <AnimatedPressable onPress={() => onQueryChange('')} style={styles.iconTarget}
            accessibilityRole="button" accessibilityLabel="Clear market search">
            <AppIcon concept="close" size="md" color="textSecondary" decorative />
          </AnimatedPressable> : undefined} />
      </View>
      <AnimatedPressable onPress={() => { Keyboard.dismiss(); setOpen(true); }} style={[styles.sort, stacked && styles.sortStacked]}
        accessibilityRole="button" accessibilityLabel={`Sort markets: ${selected.label}`}
        accessibilityHint={`Currently sorted by ${selected.description}. Opens sorting options.`}
        accessibilityState={{ expanded: open }}>
        <Text style={[styles.sortLabel, { color: colors.textPrimary }]}>Sort</Text>
        <Text style={[styles.sortValue, { color: colors.textSecondary }]}>{selected.controlLabel}</Text>
        <AppIcon concept="chevron-down" size="sm" color="textSecondary" decorative />
      </AnimatedPressable>
      <ModalBottomSheet visible={open} onDismiss={() => setOpen(false)} snapPoint={0.8} scrollable={false}>
          <View accessibilityViewIsModal style={[styles.content, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Sort markets</Text>
              <AnimatedPressable onPress={() => setOpen(false)} style={styles.iconTarget} accessibilityRole="button" accessibilityLabel="Close sort options">
                <AppIcon concept="close" size="standard" color="textPrimary" decorative />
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
                {sort === option.value && <AppIcon concept="check" size="standard" color="textPrimary" decorative />}
              </AnimatedPressable>)}
            </ScrollView>
          </View>
      </ModalBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Space.sm, gap: Space.smMd },
  controlsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  search: { flex: 1, minWidth: 0 },
  searchStacked: { flex: 0, width: '100%' },
  sort: { minHeight: Control.hit, flexDirection: 'row', alignItems: 'center', gap: Space.xsSm },
  sortStacked: { alignSelf: 'flex-end' },
  sortLabel: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  sortValue: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  iconTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: Space.mdLg },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: Space.smMd, paddingBottom: Space.sm },
  heading: { fontSize: TypographyV2.sectionTitle.size, fontFamily: TypographyV2.sectionTitle.fontFamily },
  // RowGeometry.target: this option's height is its label line + description line + Space.md padding, which
  // already adds up to 68 on its own. The number that used to sit here was a restatement of the row's own
  // arithmetic rather than an owner, and it would have stayed 68 if the copy changed. Nothing renders differently.
  option: { minHeight: RowGeometry.target, paddingVertical: Space.md, flexDirection: 'row', alignItems: 'center', gap: Space.smMd, borderTopWidth: StyleSheet.hairlineWidth },
  optionCopy: { flex: 1, gap: Space.xs },
  optionLabel: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  description: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
});
