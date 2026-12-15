import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { SellerThumbRail, type SellerThumbRailItem } from './SellerThumbRail';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface SellerListingsModuleProps {
  activeCount: number;
  /** Server-reported lifecycle counts — eBay's Unsold/Drafts lanes. */
  draftsCount?: number;
  pausedCount?: number;
  soldCount?: number;
  items: SellerThumbRailItem[];
  onViewAll?: () => void;
  /** Opens full inventory management (all lifecycle states). */
  onManage?: () => void;
  onItemPress: (id: string) => void;
  isLoading?: boolean;
  /** Listings fetch rejected — the host renders an inline retry; suppress empty copy. */
  isFailed?: boolean;
}

/**
 * SellerListingsModule — active-listings rail on the Seller Hub overview.
 * Plain typographic header ("Listings · N active" + View all) and an
 * honest empty row — shares the exact grammar with SellerClosetModule.
 * Listed value moved into the financial block's sub-metrics — it answers
 * the money question there, not here.
 *
 * Below the rail, one hairline row surfaces the non-active lifecycle the
 * way eBay's Active/Unsold/Drafts tabs do — real server counts, then a
 * manage affordance into the full inventory surface. All-zero renders
 * nothing; an active-only shop has nothing to manage there.
 */
export const SellerListingsModule: React.FC<SellerListingsModuleProps> = ({
  activeCount,
  draftsCount = 0,
  pausedCount = 0,
  soldCount = 0,
  items,
  onViewAll,
  onManage,
  onItemPress,
  isLoading = false,
  isFailed = false,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const { t } = useAppTranslation('myProfile');
  const hasItems = items.length > 0;
  const showSkeleton = isLoading && !hasItems;

  const lifecycleParts: string[] = [];
  if (draftsCount > 0) lifecycleParts.push(t('sellerHub.listings.draftCount', { count: draftsCount }));
  if (pausedCount > 0) lifecycleParts.push(t('sellerHub.listings.pausedCount', { count: pausedCount }));
  if (soldCount > 0) lifecycleParts.push(t('sellerHub.listings.soldCount', { count: soldCount }));
  const showManageRow = onManage != null && lifecycleParts.length > 0;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.sectionTitle}>{t('sellerHub.listings.title')}</Text>
          <Text style={styles.countCaption}>{t('sellerHub.listings.activeCount', { count: activeCount })}</Text>
        </View>
        {onViewAll ? (
          <AnimatedPressable
            onPress={onViewAll}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('sellerHub.listings.viewListingsA11y')}
            style={styles.viewAllHit}
          >
            <Text style={styles.viewAllText}>{t('sellerHub.viewAll')}</Text>
          </AnimatedPressable>
        ) : null}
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
      ) : isFailed ? null : (
        <View style={styles.emptyRow}>
          <Text style={styles.emptyText}>{t('sellerHub.listings.nothingListed')}</Text>
        </View>
      )}

      {/* ── Lifecycle row — drafts / paused / sold + manage affordance ── */}
      {showManageRow ? (
        <AnimatedPressable
          onPress={onManage}
          activeOpacity={0.7}
          scaleValue={0.985}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('sellerHub.listings.manageInventoryA11y', { parts: lifecycleParts.join(', ') })}
          style={styles.manageRow}
        >
          <Text style={styles.manageCounts} numberOfLines={1}>
            {lifecycleParts.join(' · ')}
          </Text>
          <Text style={styles.manageLabel}>{t('sellerHub.listings.manage')}</Text>
          <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
        </AnimatedPressable>
      ) : null}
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
    manageRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginHorizontal: Space.md,
      marginTop: Space.xs,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    manageCounts: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    manageLabel: {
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
