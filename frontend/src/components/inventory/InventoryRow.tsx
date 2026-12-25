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
import { evaluateListingCompleteness } from '../../contracts/listingCategoryPolicy';
import { LISTING_FIELD_LABEL_KEYS } from '../../hooks/sell/listingValidation';
import { formatShortDate, formatShortDateTime, formatRelativeTime, parseServerDate } from '../../utils/dateFormat';
import type { ListingApiItem } from '../../services/listingsApi';
import type { SellerPromotion } from '../../services/promotionsApi';
import { inventorySharedStyles, type InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon, type AppIconProps } from '../../components/common/AppIcon';
import { AppCheckbox } from '../primitives/AppCheckbox';
import { IconSize } from '../../theme/iconTokens';
import { HitSlop } from '../../theme/designTokens';
import {
  getListingStatusTone,
  listingStatusLabelKey,
} from '../../../../packages/domain/listingStatus';
import {
  getListingHoldTone,
  listingHoldLabelKey,
  listingHoldOf,
} from '../../../../packages/domain/listingHold';

// ── Status badge ──
// What a status means, and the word for it, come from the shared listing vocabulary
// (packages/domain/listingStatus.js) — the same answers the Manage surface, the publish-success
// surface and the row's own affordances use, so one listing cannot read differently in two places.
// What a tone looks like here is this surface's own palette: a dot and a word, never colour alone
// (§13). 'deleted' and an unrecognised claim both recede to the muted colour they always had.
const STATUS_ACCENT_BY_TONE: Record<
  ReturnType<typeof getListingStatusTone>,
  'success' | 'muted' | 'warning' | 'brand'
> = {
  active: 'success',
  pending: 'brand',
  warning: 'warning',
  muted: 'muted',
};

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
  const { t: tl } = useAppTranslation('listing');
  const { t: tSell } = useAppTranslation('sell');
  const { currencySymbol, formatFromFiat } = useFormattedPrice();
  // A hold is read from its provenance, never from the status word. An item another buyer has
  // taken into checkout and an item this seller hid are the same `status = 'paused'` row, and they
  // mean opposite things to the person scanning this shelf — one is a sale in progress, the other
  // is the seller's own decision. The word and the tone both come from the shared hold vocabulary,
  // in the same badge the row already uses for every other unavailability. A held row is not offered
  // the Resume verb: the command layer refuses to return a listing to `active` while a checkout is
  // open on it (backend lib/listingCommandService.ts), and a control that can only come back
  // rejected is the dead control §11 forbids.
  const hold = listingHoldOf(item);
  const statusTone = hold ? getListingHoldTone(hold.source) : getListingStatusTone(item.status);
  const statusAccent = STATUS_ACCENT_BY_TONE[statusTone];
  const statusLabel = tl(listingHoldLabelKey(hold?.source) ?? listingStatusLabelKey(item.status));
  const statusColor =
    statusAccent === 'success' ? colors.successText
    : statusAccent === 'muted' ? colors.textMuted
    : statusAccent === 'warning' ? colors.warningText
    : colors.brand;

  // Real engagement signals only (see contract note above).
  const watchers = item.engagement?.wishlistCount ?? 0;
  const saves = item.engagement?.collectionSaveCount ?? 0;
  const pendingOffers = item.engagement?.activeOfferCount ?? 0;
  const bidCount = item.bidCount ?? 0;
  const endsInLabel = useEndsInLabel(item.auctionEndsAt);
  const updatedLabel = item.status === 'draft' && item.updatedAt
    ? ti('row.updated', { date: formatShortDate(item.updatedAt) })
    : null;
  // A queued row's defining fact is WHEN it goes live — the same slot the
  // Reschedule verb moves. Emitted by the owner-listings endpoint, so the
  // row reflects a reschedule without a refetch of anything else.
  const scheduledLabel = item.status === 'scheduled' && item.scheduledAt
    ? ti('row.goesLive', { date: formatShortDateTime(item.scheduledAt) })
    : null;
  // Depop's draft signal: an incomplete draft names exactly what it is
  // missing ("Needs: brand, photos"), computed by the SAME completeness
  // evaluator the Sell composer uses — one source of truth, so the row
  // and the composer can never disagree. A complete draft renders nothing:
  // no invented urgency.
  const draftNeedsLabel = React.useMemo(() => {
    if (item.status !== 'draft') return null;
    const completeness = evaluateListingCompleteness({
      title: item.title,
      description: item.description,
      price: item.priceGbp,
      category: item.category,
      subcategory: item.subcategory,
      brand: item.brand,
      size: item.size,
      condition: item.condition,
      images: item.images,
      shippingMethod: item.shippingMethod,
      shippingPayer: item.shippingPayer,
    });
    if (completeness.missingRequired.length === 0) return null;
    return ti('row.draftNeeds', {
      fields: completeness.missingRequired
        .map((field) => tSell(LISTING_FIELD_LABEL_KEYS[field]))
        .join(', '),
    });
  }, [item, ti, tSell]);
  const hasMetrics = watchers > 0 || saves > 0 || pendingOffers > 0 || bidCount > 0;

  return (
    <View style={[styles.rowWrap, !isLast && { borderBottomColor: colors.border }]}>
      <AnimatedPressable
        style={styles.row}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={400}
        activeOpacity={0.88}
        accessibilityLabel={[
          item.title,
          `${currencySymbol}${item.priceGbp.toFixed(2)}`,
          statusLabel,
          // The go-live instant is announced with the state — a queued
          // row's schedule is the fact a screen reader user asked about.
          scheduledLabel,
        ].filter(Boolean).join(', ')}
        accessibilityRole="button"
        accessibilityHint={selectionMode
          ? ti('a11y.rowToggleSelection')
          : ti('a11y.rowOpenDetails')}
      >
        {/* Selection checkbox — the canonical primitive (24pt box, 8pt radius,
            spring-in check, selection haptic) replaces the hand-rolled one;
            it derives its own 48pt touch target from the box it draws. */}
        {selectionMode ? (
          <AppCheckbox
            checked={isSelected}
            onCheckedChange={onToggleSelect}
            label={isSelected ? ti('a11y.deselectListing') : ti('a11y.selectListing')}
          />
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
              <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
            </View>
            {/* Lifecycle context — eBay shows "Updated: %s" on drafts,
                time-left on live auctions and the go-live instant on
                queued rows. */}
            {scheduledLabel ? (
              <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
                {scheduledLabel}
              </Text>
            ) : updatedLabel ? (
              <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
                {updatedLabel}
              </Text>
            ) : endsInLabel ? (
              <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
                {endsInLabel}
              </Text>
            ) : null}
            {/* Active bump (migration 423) — the seller's own shelf states
                which of their listings is bumped right now, in the same
                quiet text-chip grammar as the live-promotion chip.
                Server-stamped from the wire; no active bump row, no chip. */}
            {item.isBumped ? (
              <Text
                style={[styles.statusText, { color: colors.brand }]}
                numberOfLines={1}
                accessibilityLabel={
                  item.bumpedUntil
                    ? `Bumped until ${formatRelativeTime(item.bumpedUntil)}`
                    : 'Bumped'
                }
              >
                {ti('row.bumped')}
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
          {/* Draft completeness — what the seller still needs to add before
              this draft can go live. Quiet lifecycle context, same grammar
              as the "Updated" line. */}
          {draftNeedsLabel ? (
            <Text style={[styles.statusText, { color: colors.textMuted }]} numberOfLines={1}>
              {draftNeedsLabel}
            </Text>
          ) : null}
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
