import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { HorizontalRail } from '../HorizontalRail';
import { AuctionGridItem } from './AuctionGridItem';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { FormatValueLockup } from '../../hooks/auctionhome';

/**
 * "Ending soon" rail (eBay grammar: "Ending soonest").
 *
 * The /auctions/home payload's `closingSoon` set is disjoint from the
 * live floor — live auctions inside the final 60 minutes, attention item
 * excluded. Without this rail they only surfaced through the endingSoon
 * browse sort, so the most time-critical lots were invisible by default.
 * Cards keep the shared AuctionGridItem anatomy (time-left + bid count +
 * current bid); urgency colouring is resolved inside the item.
 */
export function EndingSoonRail({
  items,
  secondClock,
  formatValueLockup,
  onPressItem,
  cardWidth }: {
  items: AuctionHomeItem[];
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onPressItem: (auctionId: string) => void;
  cardWidth: number;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');

  if (items.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.sectionTitle}>{t('auction.home.endingSoon')}</Text>
      <HorizontalRail contentContainerStyle={styles.railContent}>
        {items.map((item) => (
          <AuctionGridItem
            key={item.id}
            item={item}
            secondClock={secondClock}
            formatValueLockup={formatValueLockup}
            onPress={onPressItem}
            cardWidth={cardWidth}
            liveScope
          />
        ))}
      </HorizontalRail>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: {
      paddingHorizontal: Space.md,
      marginTop: Space.xl },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      marginBottom: Space.md },
    railContent: {
      gap: Space.sm } });
}
