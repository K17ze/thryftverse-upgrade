import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Control, Space, Radius } from '../../theme/designTokens';
import { IconHitTarget } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import type { AuctionFilterChip } from '../../hooks/auctionhome';

/**
 * Active filter chips — individually removable, with result count.
 * Renders nothing when no filters are active.
 */

/**
 * A removable chip draws 32pt of visible chrome (Control.chromeCompact) and must still be
 * pressable across 48pt. This app's own IconHitTarget.preferred is 48pt, and so is the
 * value the reference apps' compiled resource tables use most often in the 40-64dp band
 * (Depop 52 entries, eBay 58, Pinterest 80, Snapchat 60 - census in
 * .flagship/w89/reference-dimension-tables.txt). (48 - 32) / 2 = 8 on the vertical axis.
 * Horizontally the slop stays at 2: the rail gap is Space.xs (4), so a wider slop would
 * make two chips steal each other's taps, which is worse than a slightly smaller target.
 * The bar itself reserves the 48pt row, so the extra reach lands in space this component
 * owns rather than on a neighbour.
 */
const CHIP_HIT_SLOP = { top: 8, bottom: 8, left: 2, right: 2 };

export function FilterChipsBar({
  chips,
  resultCount,
  onRemoveChip,
  onClearAll }: {
  chips: AuctionFilterChip[];
  resultCount?: number;
  onRemoveChip: (chipType: AuctionFilterChip['type'], value?: string) => void;
  onClearAll: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (chips.length === 0) return null;

  return (
    <View style={styles.filterChipsBar}>
      {resultCount != null && (
        <Text style={styles.filterResultSummary}>
          {resultCount} {resultCount === 1 ? 'result' : 'results'}
        </Text>
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterChipsContent}
      >
        {chips.map((chip) => (
          <AnimatedPressable
            key={chip.key}
            style={styles.filterChip}
            onPress={() => onRemoveChip(chip.type, chip.value)}
            hitSlop={CHIP_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`Remove filter ${chip.label}`}
            scaleValue={0.97}
            hapticFeedback="light"
          >
            <Text style={styles.filterChipText} numberOfLines={1}>{chip.label}</Text>
            <AppIcon concept="close" size={13} color="textSecondary" decorative />
          </AnimatedPressable>
        ))}
        <AnimatedPressable
          style={styles.filterChipClear}
          onPress={onClearAll}
          hitSlop={CHIP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Clear all filters"
          scaleValue={0.95}
        >
          <Text style={styles.filterChipClearText}>Clear all</Text>
        </AnimatedPressable>
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    filterChipsBar: {
      paddingVertical: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    filterResultSummary: {
      fontSize: TypographyV2.meta.size,
      color: colors.textSecondary,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: 0,
      fontVariant: ['tabular-nums'],
      paddingHorizontal: Space.md,
      paddingBottom: Space.xs },
    filterChipsContent: {
      paddingHorizontal: Space.md,
      gap: Space.xs,
      alignItems: 'center',
      minHeight: IconHitTarget.preferred },
    filterChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm + 2,
      paddingVertical: Space.xs + 1,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      minHeight: Control.chromeCompact },
    filterChipText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: 0,
      maxWidth: 160 },
    filterChipClear: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs + 1,
      minHeight: Control.chromeCompact,
      justifyContent: 'center' },
    filterChipClearText: {
      fontSize: TypographyV2.meta.size,
      color: colors.brand,
      fontFamily: TypographyV2.meta.fontFamily } });
}
