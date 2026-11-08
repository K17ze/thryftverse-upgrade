import React, { useCallback } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { ListingApiItem } from '../../services/listingsApi';
import type { SellerPromotion } from '../../services/promotionsApi';
import { InventoryRow } from './InventoryRow';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListPrefetch } from '../../constants/listPrefetch';

export interface InventoryListProps {
  listings: ListingApiItem[];
  colors: ThemeColors;
  styles: InventoryScreenStyles;
  selectionMode: boolean;
  selectedIds: Set<string>;
  pendingActionIds: Set<string>;
  onLongPress: (id: string) => void;
  onPressRow: (item: ListingApiItem) => void;
  /** Opens the row's overflow action sheet (eBay verb grammar). */
  onOverflow: (item: ListingApiItem) => void;
  /** listingId → live promotion — renders the Sponsored state chip. */
  livePromotions?: ReadonlyMap<string, SellerPromotion>;
  /** Opens the promotions management surface from a row's state chip. */
  onManagePromotions?: () => void;
  onToggleSelect: (id: string) => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  onEndReached: () => void;
  isLoadingMore: boolean;
  /** Set when the last page fetch failed — the footer renders a retry row. */
  loadMoreError?: string | null;
  onRetryLoadMore?: () => void;
  selectionBarHeight: number;
}

/** Paginated inventory list — FlashList with refresh + load-more footer. */
export function InventoryList({
  listings,
  colors,
  styles,
  selectionMode,
  selectedIds,
  pendingActionIds,
  onLongPress,
  onPressRow,
  onOverflow,
  livePromotions,
  onManagePromotions,
  onToggleSelect,
  isRefreshing,
  onRefresh,
  onEndReached,
  isLoadingMore,
  loadMoreError,
  onRetryLoadMore,
  selectionBarHeight }: InventoryListProps) {
  const { t } = useAppTranslation('inventory');
  const renderItem = useCallback(({ item, index }: { item: ListingApiItem; index: number }) => (
    <InventoryRow
      item={item}
      isLast={index === listings.length - 1}
      colors={colors}
      styles={styles}
      selectionMode={selectionMode}
      isSelected={selectedIds.has(item.id)}
      isPendingAction={pendingActionIds.has(item.id)}
      onLongPress={() => onLongPress(item.id)}
      onPress={() => onPressRow(item)}
      onOverflow={() => onOverflow(item)}
      promotion={livePromotions?.get(item.id) ?? null}
      onManagePromotions={onManagePromotions}
      onToggleSelect={() => onToggleSelect(item.id)}
    />
  ), [listings, colors, styles, selectionMode, selectedIds, pendingActionIds, onLongPress, onPressRow, onOverflow, livePromotions, onManagePromotions, onToggleSelect]);

  return (
    <FlashList<ListingApiItem>
      data={listings}
      renderItem={renderItem}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.listContent}
      showsVerticalScrollIndicator={false}
      onEndReached={onEndReached}
      onEndReachedThreshold={ListPrefetch.feed}
      refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />}
      ListFooterComponent={
        <View style={{ minHeight: selectionBarHeight || Space.xl, alignItems: 'center', justifyContent: 'center' }}>
          {isLoadingMore ? (
            <ActivityIndicator size="small" color={colors.textMuted} />
          ) : loadMoreError ? (
            <AnimatedPressable
              onPress={onRetryLoadMore}
              accessibilityRole="button"
              accessibilityLabel={t('a11y.retryLoadMore')}
              hapticFeedback="light"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Space.xs,
                paddingVertical: Space.xs,
                paddingHorizontal: Space.md }}
            >
              <AppIcon name="alert-circle-outline" size={IconSize.xs} color="textMuted" accessible={false} />
              <Text style={{ fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textMuted }}>
                {loadMoreError}
              </Text>
              <Text style={{ fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.brand }}>
                {t('retry')}
              </Text>
            </AnimatedPressable>
          ) : null}
        </View>
      }
    />
  );
}
