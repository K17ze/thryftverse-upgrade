import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop, CommerceLayout } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../utils/sellerStanding';
import { IconSize } from '../../theme/iconTokens';

interface SellerInfo {
  id: string;
  username: string | null;
  avatar: string | null;
  /** Seller trust facts (GET /sellers/:id) — rendered only when real. */
  rating?: number | null;
  reviewCount?: number | null;
}

interface Props {
  title: string;
  imageUrl: string;
  seller: SellerInfo;
  priceLabel: string;
  quantity?: number;
  onPressSeller?: () => void;
  onPressMessage?: () => void;
}

function CheckoutItemSummaryBase({
  title,
  imageUrl,
  seller,
  priceLabel,
  quantity,
  onPressSeller,
  onPressMessage }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const sellerName = seller.username ?? (seller.id ? seller.id.slice(0, 8) : t('checkout.itemSummary.sellerFallback'));
  // eBay `mco_impl_item_card_seller_feedback` ("%s positive feedback"):
  // the checkout item card carries the seller's record so the buyer sees
  // who they're paying before committing. The reading itself is the shared
  // one (utils/sellerStanding.ts): omitted entirely when the trust read
  // carries no rating — never rendered as a placeholder.
  const standing = describeSellerStanding(t, {
    rating: seller.rating,
    reviewCount: seller.reviewCount,
  });
  const sellerFeedbackLabel = standing?.phrase ?? null;

  return (
    <View style={styles.container}>
      <CachedImage uri={imageUrl} style={styles.image} contentFit="cover" />

      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{title}</Text>

        <View style={styles.sellerRow}>
          {seller.id && onPressSeller ? (
            <Pressable
              onPress={onPressSeller}
              style={({ pressed }) => pressed && styles.pressedFeedback}
              hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
              accessibilityRole="button"
              accessibilityLabel={t('checkout.itemSummary.viewProfileA11y', { name: sellerName })}
            >
              <Text style={styles.sellerName} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.itemSummary.fromSeller', { seller: sellerName })}</Text>
            </Pressable>
          ) : (
            <Text style={styles.sellerName} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.itemSummary.fromSeller', { seller: sellerName })}</Text>
          )}

          {seller.id && onPressMessage ? (
            <Pressable
              onPress={onPressMessage}
              style={({ pressed }) => pressed && styles.pressedFeedback}
              hitSlop={HitSlop.around(IconSize.sm)}
              accessibilityRole="button"
              accessibilityLabel={t('checkout.itemSummary.messageSellerA11y')}
            >
              <AppIcon name="inbox" size="sm" color="textMuted" decorative />
            </Pressable>
          ) : null}
        </View>

        {sellerFeedbackLabel ? (
          <Text style={styles.sellerMeta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {sellerFeedbackLabel}
          </Text>
        ) : null}

        <Text style={styles.price} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{priceLabel}</Text>
        {typeof quantity === 'number' && quantity > 1 ? (
          <Text style={styles.sellerMeta} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('orders:list.quantity', { count: quantity })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const CheckoutItemSummary = React.memo(CheckoutItemSummaryBase);
CheckoutItemSummary.displayName = 'CheckoutItemSummary';
export { CheckoutItemSummary };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.sm },
  image: {
    // Published role geometry — the skeleton of this row draws the same box
    // (CommerceLayout.checkoutItemMedia*, VNT-039), so populating never
    // reflows the row.
    width: CommerceLayout.checkoutItemMediaWidth,
    height: CommerceLayout.checkoutItemMediaHeight,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  info: {
    flex: 1,
    justifyContent: 'center',
    gap: Space.xs },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  sellerName: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  sellerMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted },
  price: {
    // The review price confirms the item, but it must NOT compete with the
    // authoritative total in the sticky footer. priceList (20pt) sits below
    // priceHero (28pt), so the single dominant figure is the total.
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'],
    letterSpacing: TypographyV2.priceList.letterSpacing,
    color: colors.textPrimary,
    marginTop: Space.xxs },
  pressedFeedback: {
    opacity: 0.6 } });
