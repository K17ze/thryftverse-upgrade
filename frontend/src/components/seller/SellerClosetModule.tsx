import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { SellerThumbRail, type SellerThumbRailItem } from './SellerThumbRail';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface SellerClosetModuleProps {
  savedCount: number;
  items: SellerThumbRailItem[];
  onViewAll: () => void;
  onItemPress: (id: string) => void;
  isLoading?: boolean;
}

/**
 * SellerClosetModule — saved-pieces rail on the Seller Hub overview.
 * Plain typographic header ("Closet · N saved" + View all) and an honest
 * empty row — shares the exact grammar with SellerListingsModule.
 */
export const SellerClosetModule: React.FC<SellerClosetModuleProps> = ({
  savedCount,
  items,
  onViewAll,
  onItemPress,
  isLoading = false,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const { t } = useAppTranslation('myProfile');
  const hasItems = items.length > 0;
  const showSkeleton = isLoading && !hasItems;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.sectionTitle}>{t('sellerHub.closet.title')}</Text>
          <Text style={styles.countCaption}>{t('sellerHub.closet.savedCount', { count: savedCount })}</Text>
        </View>
        <AnimatedPressable
          onPress={onViewAll}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('sellerHub.closet.viewSavedA11y')}
          style={styles.viewAllHit}
        >
          <Text style={styles.viewAllText}>{t('sellerHub.viewAll')}</Text>
        </AnimatedPressable>
      </View>

      {hasItems ? (
        <SellerThumbRail items={items} onItemPress={onItemPress} />
      ) : showSkeleton ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.skeletonRail}
        >
          <View style={styles.skeletonBox} />
          <View style={styles.skeletonBox} />
          <View style={styles.skeletonBox} />
        </ScrollView>
      ) : (
        <View style={styles.emptyRow}>
          <Text style={styles.emptyText}>{t('sellerHub.closet.savePieces')}</Text>
        </View>
      )}
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginHorizontal: Space.md,
      marginBottom: Space.xxs,
    },
    titleWrap: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.sm,
      flexShrink: 1,
    },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    countCaption: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    viewAllHit: {
      minHeight: Control.row,
      justifyContent: 'center',
    },
    viewAllText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
    emptyRow: {
      minHeight: Control.row,
      justifyContent: 'center',
      marginHorizontal: Space.md,
    },
    emptyText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },
    skeletonRail: {
      paddingHorizontal: Space.md,
      gap: Space.sm,
    },
    skeletonBox: {
      width: 96,
      height: 96,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
    },
  });
}
