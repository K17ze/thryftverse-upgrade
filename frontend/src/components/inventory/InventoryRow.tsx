import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type StyleProp,
  type ImageStyle,
  type ViewStyle } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatShortDate, parseServerDate } from '../../utils/dateFormat';
import type { ListingApiItem } from '../../services/listingsApi';
import type { SellerPromotion } from '../../services/promotionsApi';
import { inventorySharedStyles, type InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon, type AppIconProps } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { HitSlop } from '../../theme/designTokens';

// ── Status config ──
// Localized, truthful labels — 'risk_pending' is a real seller-visible hold
// (risk/moderation gate) rendered as "Under review", never collapsed into
// Active or dropped to the raw enum.
// One spelling per status word: these resolve through the same inventory
// namespace the tab bar uses, so a status cannot read differently in two places.
type InventoryStatusLabelKey =
  | 'tabs.active'
  | 'tabs.sold'
  | 'tabs.paused'
  | 'tabs.draft'
  | 'tabs.underReview'
  | 'status.reserved'
  | 'status.unknown';

const STATUS_CONFIG: Record<string, { labelKey: InventoryStatusLabelKey; accent: 'success' | 'muted' | 'warning' | 'brand' | 'default' }> = {
  active: { labelKey: 'tabs.active', accent: 'success' },
  sold: { labelKey: 'tabs.sold', accent: 'muted' },
  paused: { labelKey: 'tabs.paused', accent: 'warning' },
  draft: { labelKey: 'tabs.draft', accent: 'brand' },
  reserved: { labelKey: 'status.reserved', accent: 'warning' },
  risk_pending: { labelKey: 'tabs.underReview', accent: 'warning' },
  unknown: { labelKey: 'status.unknown', accent: 'default' } };

/**
 * eBay seller-listing row grammar (REA, seller_hub_lists / seller_listings_impl):
 *   photo · title · price (or current bid + bids on auctions) ·
 *   watchers/saves/offers signals · lifecycle context (Updated / Ends in) ·
 *   status badge · overflow affordance.
 *
 * Truthfulness contract: the inventory list endpoint only ever emits
 * wishlistCount, collectionSaveCount and activeOfferCount — `views` and
 * `questionCount` are never served here, so no metric renders them.
 * Quantity is not served either; the gap is registered for the backend lane.
 */
export interface InventoryRowProps {
  item: ListingApiItem;
  isLast: boolean;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
  selectionMode: boolean;
  isSelected: boolean;
  isPendingAction: boolean;
  onLongPress: () => void;
  onPress: () => void;
  /** Opens the row's overflow action sheet (eBay overflow grammar). */
  onOverflow: () => void;
  /**
   * The listing's live (non-ended) promotion, when one exists. Renders a
   * quiet Sponsored state chip in place of the create affordance so a
   * promoted listing never dead-ends into a 409.
   */
  promotion?: SellerPromotion | null;
  /** Opens the promotions management surface (chip tap target). */
  onManagePromotions?: () => void;
  onToggleSelect: () => void;
}

/** Compact "Ends in …" phrase for live-auction rows (eBay time-left slot). */
function useEndsInLabel(auctionEndsAt: string | null | undefined): string | null {
  const { t: ti } = useAppTranslation('inventory');
  const end = parseServerDate(auctionEndsAt);
  if (!end) return null;
  const diffMs = end.getTime() - Date.now();
  if (diffMs <= 0) return ti('row.ended');
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 60) return ti('row.endsInMin', { count: Math.max(1, minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return ti('row.endsInHours', { count: hours });
  return ti('row.endsInDays', { count: Math.floor(hours / 24) });
}

/** Inventory row — flat canvas, hairline separator between rows. */
export function InventoryRow({
  item,
  isLast,
  colors,
  styles,
  selectionMode,
  isSelected,
  isPendingAction,
  onLongPress,
  onPress,
  onOverflow,
  promotion,
  onManagePromotions,
  onToggleSelect }: InventoryRowProps) {
  const { t: ti } = useAppTranslation('inventory');
  const { currencySymbol, formatFromFiat } = useFormattedPrice();
  const statusConfig = STATUS_CONFIG[item.status] ?? STATUS_CONFIG.unknown;
  const statusColor =
    statusConfig.accent === 'success' ? colors.successText
    : statusConfig.accent === 'muted' ? colors.textMuted
    : statusConfig.accent === 'warning' ? colors.warningText
    : statusConfig.accent === 'brand' ? colors.brand
    : colors.textMuted;

  // Real engagement signals only (see contract note above).
  const watchers = item.engagement?.wishlistCount ?? 0;
  const saves = item.engagement?.collectionSaveCount ?? 0;
  const pendingOffers = item.engagement?.activeOfferCount ?? 0;
  const bidCount = item.bidCount ?? 0;
  const endsInLabel = useEndsInLabel(item.auctionEndsAt);
  const updatedLabel = item.status === 'draft' && item.updatedAt
    ? ti('row.updated', { date: formatShortDate(item.updatedAt) })
    : null;
  const hasMetrics = watchers > 0 || saves > 0 || pendingOffers > 0 || bidCount > 0;

  return (
    <View style={[styles.rowWrap, !isLast && { borderBottomColor: colors.border }]}>
      <AnimatedPressable
        style={styles.row}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={400}
        activeOpacity={0.88}
        accessibilityLabel={`${item.title}, ${currencySymbol}${item.priceGbp.toFixed(2)}, status: ${item.status}`}
        accessibilityRole="button"
        accessibilityHint={selectionMode
          ? ti('a11y.rowToggleSelection')
          : ti('a11y.rowOpenDetails')}
      >
        {/* Selection checkbox */}
        {selectionMode ? (
          <Pressable
            onPress={onToggleSelect}
            style={[styles.selectCheckbox, isSelected && { backgroundColor: colors.brand, borderColor: colors.brand }]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={isSelected ? ti('a11y.deselectListing') : ti('a11y.selectListing')}
            hitSlop={HitSlop.around(IconSize.xs)}
          >
            {isSelected ? <AppIcon concept="check" size={IconSize.xs} color="textInverse" accessible={false} /> : null}
          </Pressable>
        ) : null}

        {/* Thumbnail */}
        {item.images[0] ? (
          <CachedImage
            uri={item.images[0]}
            style={styles.thumbnail as StyleProp<ImageStyle>}
            containerStyle={styles.thumbnailWrap as StyleProp<ViewStyle>}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.thumbnailWrap, styles.thumbnailFallback]}>
            <AppIcon concept="cart" size={IconSize.md} color="textMuted" accessible={false} />
          </View>
        )}

        {/* Body */}
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
          <View style={styles.rowPriceRow}>
            <Text style={styles.rowPrice}>
              {bidCount > 0 && item.currentBidGbp != null
                ? formatFromFiat(item.currentBidGbp, 'GBP')
                : formatFromFiat(item.priceGbp, 'GBP')}
            </Text>
            {bidCount > 0 ? (
              <Text style={styles.rowBidMeta} numberOfLines={1}>
                {ti('row.bidCount', { count: bidCount })}
              </Text>
            ) : null}
          </View>
          <View style={styles.rowMetaRow}>
            {/* Status badge */}
            <View style={styles.statusBadge}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={[styles.statusText, { color: statusColor }]}>{ti(statusConfig.labelKey)}</Text>
            </View>
            {/* Lifecycle context — eBay shows "Updated: %s" on drafts and
                time-left on live auctions. */}
            {updatedLabel ? (
              <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
                {updatedLabel}
              </Text>
            ) : endsInLabel ? (
              <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
                {endsInLabel}
              </Text>
            ) : null}
            {/* Live promotion — quiet text chip, opens management. */}
            {promotion ? (
              <Pressable
                onPress={onManagePromotions}
                hitSlop={HitSlop.around(IconSize.sm)}
                accessibilityRole="button"
                accessibilityLabel={`Promotion ${promotion.status}, ${promotion.dailyBudgetGbp} pounds per day — manage promotions`}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color:
                        promotion.status === 'active'
                          ? colors.brand
                          : promotion.status === 'exhausted'
                            ? colors.dangerText
                            : colors.warningText }]}
                  numberOfLines={1}
                >
                  {promotion.status === 'active'
                    ? ti('row.promoActive')
                    : promotion.status === 'exhausted'
                      ? ti('row.promoExhausted')
                      : promotion.status === 'ended'
                        ? ti('row.promoEnded')
                        : ti('row.promoPaused')}
                  {` · ${formatFromFiat(promotion.dailyBudgetGbp, 'GBP')}/day`}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {/* Real engagement signals — watchers (wishlist adds), collection
              saves, pending offers. All emitted by the list endpoint;
              nothing here is fabricated. */}
          {hasMetrics ? (
            <View style={styles.metricsRow}>
              {watchers > 0 ? (
                <Metric icon="eye-outline" value={watchers} label={ti('a11y.watchers', { count: watchers })} colors={colors} styles={styles} />
              ) : null}
              {saves > 0 ? (
                <Metric icon="bookmark-outline" value={saves} label={ti('a11y.saves', { count: saves })} colors={colors} styles={styles} />
              ) : null}
              {pendingOffers > 0 ? (
                <Metric icon="pricetag-outline" value={pendingOffers} label={ti('a11y.pendingOffers', { count: pendingOffers })} colors={colors} styles={styles} accent={colors.brand} />
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Overflow — eBay row grammar keeps verbs in a sheet, not a strip
            of four icon buttons. */}
        {isPendingAction ? (
          <ActivityIndicator size="small" color={colors.textMuted} style={styles.rowSpinner} />
        ) : (
          <Pressable
            onPress={onOverflow}
            style={inventorySharedStyles.iconActionBtn}
            hitSlop={HitSlop.around(IconSize.sm)}
            accessibilityRole="button"
            accessibilityLabel={ti('a11y.rowActions', { title: item.title })}
          >
            <AppIcon concept="more" size={IconSize.sm} color="textSecondary" accessible={false} />
          </Pressable>
        )}
      </AnimatedPressable>
    </View>
  );
}

function Metric({
  icon,
  value,
  label,
  accent,
  colors,
  styles }: {
  icon: NonNullable<AppIconProps['name']>;
  value: number;
  label: string;
  accent?: string;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}) {
  return (
    <View style={styles.metricItem} accessibilityLabel={label} accessible>
      <AppIcon name={icon} size={IconSize.micro} color={accent ?? 'textMuted'} accessible={false} />
      <Text style={[styles.metricText, accent ? { color: accent } : null]}>{value}</Text>
    </View>
  );
}
