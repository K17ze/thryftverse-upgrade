import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { HorizontalRail } from '../HorizontalRail';
import { HomeRailTile, type HomeRailTileData } from './HomeRailTile';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RecentListingEntry } from '../../hooks/useRecentlyViewed';

/**
 * Recently viewed content for the Home feed. Home owns the shared history
 * subscription and guest/loading visibility so it inserts no empty feed module.
 */
export function RecentlyViewedRail({ entries, onClear }: { entries: RecentListingEntry[]; onClear: () => void }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('home');
  if (entries.length === 0) return null;

  const tiles: HomeRailTileData[] = entries.map((entry) => ({
    id: entry.id,
    title: entry.title,
    price: entry.priceGbp,
    image: entry.imageUrl }));

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.headerLabel} maxFontSizeMultiplier={1.4}>
          {t('recentlyViewed.title')}
        </Text>
        <AnimatedPressable
          style={styles.clearButton}
          onPress={() => {
            haptic.light();
            onClear();
          }}
          accessibilityRole="button"
          accessibilityLabel={t('recentlyViewed.clearA11y')}
        >
          <Text style={styles.clearLabel} maxFontSizeMultiplier={1.4}>
            {t('recentlyViewed.clear')}
          </Text>
        </AnimatedPressable>
      </View>
      <HorizontalRail contentContainerStyle={styles.railContent}>
        {tiles.map((tile) => (
          <HomeRailTile key={tile.id} item={tile} />
        ))}
      </HorizontalRail>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      paddingBottom: Space.sm },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      marginBottom: Space.xs },
    headerLabel: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary },
    clearButton: {
      minHeight: Control.row,
      justifyContent: 'center' },
    clearLabel: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted },
    railContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xxs,
      gap: Space.sm },
  });
