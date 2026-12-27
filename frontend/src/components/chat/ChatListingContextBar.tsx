import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../utils/sellerStanding';
import type { ConversationContext } from '../../domain';

export interface ChatListingContextBarProps {
  context: ConversationContext;
  priceDisplay: string;
  onPress: () => void;
  onPressOrder?: () => void;
}

type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

interface StatusBadge {
  label: string;
  tone: BadgeTone;
}

function deriveStatusBadge(context: ConversationContext): StatusBadge | null {
  if (context.order) {
    const map: Record<string, { label: string; tone: BadgeTone }> = {
      pending: { label: 'Order placed', tone: 'brand' },
      paid: { label: 'Paid', tone: 'brand' },
      shipped: { label: 'Shipped', tone: 'brand' },
      delivered: { label: 'Delivered', tone: 'success' },
      completed: { label: 'Completed', tone: 'success' },
      cancelled: { label: 'Cancelled', tone: 'danger' },
      refunded: { label: 'Refunded', tone: 'danger' },
    };
    return map[context.order.status] ?? null;
  }
  if (context.offer) {
    const map: Record<string, { label: string; tone: BadgeTone }> = {
      pending: { label: 'Offer pending', tone: 'warning' },
      countered: { label: 'Countered', tone: 'warning' },
      accepted: { label: 'Offer accepted', tone: 'success' },
      rejected: { label: 'Offer declined', tone: 'danger' },
      expired: { label: 'Offer expired', tone: 'neutral' },
      withdrawn: { label: 'Offer withdrawn', tone: 'neutral' },
    };
    return map[context.offer.status] ?? null;
  }
  if (context.listing) {
    const map: Record<string, { label: string; tone: BadgeTone }> = {
      sold: { label: 'Sold', tone: 'neutral' },
      paused: { label: 'Paused', tone: 'neutral' },
      deleted: { label: 'Removed', tone: 'neutral' },
    };
    return map[context.listing.status] ?? null;
  }
  return null;
}

function badgeColor(tone: BadgeTone, colors: ReturnType<typeof useAppTheme>['colors']): string {
  switch (tone) {
    case 'brand': return colors.brand;
    case 'success': return colors.successText;
    case 'warning': return colors.warningText;
    case 'danger': return colors.dangerText;
    default: return colors.textMuted;
  }
}

/** Chip fill behind the badge — the `*Subtle` partner of `badgeColor`'s ink,
 *  per the token contract that replaced `${color}NN` hex-alpha. Neutral
 *  tones take `surfaceAlt`, the same quiet disc the thumb fallback uses on
 *  this surface. */
function badgeSubtleColor(tone: BadgeTone, colors: ReturnType<typeof useAppTheme>['colors']): string {
  switch (tone) {
    case 'brand': return colors.brandSubtle;
    case 'success': return colors.successSubtle;
    case 'warning': return colors.warningSubtle;
    case 'danger': return colors.dangerSubtle;
    default: return colors.surfaceAlt;
  }
}

export function ChatListingContextBar({
  context,
  priceDisplay,
  onPress,
  onPressOrder,
}: ChatListingContextBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const listing = context.listing;
  if (!listing) return null;

  const badge = deriveStatusBadge(context);
  const badgeClr = badge ? badgeColor(badge.tone, colors) : colors.textMuted;
  const badgeBg = badge ? badgeSubtleColor(badge.tone, colors) : colors.surfaceAlt;

  const handlePress = context.order && onPressOrder ? onPressOrder : onPress;

  // The item this thread is about carries a person. This bar has always stated the item's price
  // and lifecycle and said nothing about who the reader is trading with, however many published
  // reviews that seller has — the half-of-a-trust-signal gap AGENTS.md §36.3 is blunt about
  // (4.8 from 34 buyers is a claim; 4.8 alone is not). The server reads the standing with the
  // identical published-review rule the shared-listing card uses
  // (backend/api/src/lib/listingChatCardFacts.ts), so the two cannot disagree about one seller;
  // the wording is the catalogue's, through the shared reader. eBay's chat surface composes the
  // same way: the conversation payload carries the item card as part of the conversation
  // (MemberConversation.itemCard, ev_60cb0403e2ce020480185d43621b3c9994690aaf6e35109820f7e37a86836125)
  // and the trust line rides on that card (ItemCard, ev_aad2b09010170033689b7826d64314f4bcadb5da4c97c5be75047a4318432127 —
  // 13 fields, buyerProtection among them), while its header carries identity and a transient
  // signal only (TitleBar, ev_8358d1922512131f88124d28d8bc5470c6637385bc16264f811d729f8332ea79 —
  // 12 fields, no reputation field). The claim belongs on the card, which is what this row is.
  const standing = describeSellerStanding(t, {
    rating: listing.sellerRating,
    reviewCount: listing.sellerReviewCount,
  });

  // Repeat-buyer context (Depop parity): the server emits
  // counterparty.priorCompletedOrders only when the viewer sold to this DM
  // counterparty before — render the quiet metadata line strictly from the
  // field, never a fabricated count.
  const priorOrders = context.counterparty?.priorCompletedOrders ?? 0;

  // Buyer-side mirror (Depop chat_previous_purchases_message parity): the
  // server emits counterparty.priorPurchasesFromSeller only when the viewer
  // bought from this DM counterparty before — same privacy rule (viewer-scoped,
  // emitted only when > 0), same fail-closed rendering from the field.
  const priorPurchases = context.counterparty?.priorPurchasesFromSeller ?? 0;

  return (
    <View style={styles.wrap}>
      <AnimatedPressable
        onPress={handlePress}
        activeOpacity={0.7}
        scaleValue={0.985}
        hapticFeedback="light"
        accessibilityRole="button"
        // The row's label is what a screen reader hears for the whole row — the children's own
        // text is not read separately here — so the standing has to be in it or the claim a
        // sighted reader sees is silent for everyone else (§18).
        accessibilityLabel={`${listing.title}, ${priceDisplay}${badge ? `, ${badge.label}` : ''}${
          standing ? `, ${standing.spoken}` : ''
        }`}
        style={styles.row}
      >
        {listing.imageUrl ? (
          <CachedImage
            uri={listing.imageUrl}
            style={styles.thumb}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.thumb, styles.thumbFallback]}>
            <Text style={styles.thumbFallbackText}>
              {listing.title.slice(0, 2).toUpperCase()}
            </Text>
          </View>
        )}
        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={1}>{listing.title}</Text>
          <Text style={styles.price} numberOfLines={1}>{priceDisplay}</Text>
          {standing ? (
            <View style={styles.standingRow}>
              <AppIcon name="star" variant="filled" size="micro" color={colors.warningText} decorative />
              <Text style={styles.standingText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {standing.phrase}
              </Text>
            </View>
          ) : null}
        </View>
        {badge && (
          <View style={[styles.badge, { backgroundColor: badgeBg }]}>
            <View style={[styles.badgeDot, { backgroundColor: badgeClr }]} />
            <Text style={[styles.badgeText, { color: badgeClr }]} numberOfLines={1}>
              {badge.label}
            </Text>
          </View>
        )}
        <AppIcon
          concept="chevron-right"
          size="sm"
          color="textMuted"
          style={styles.chevron}
          decorative
        />
      </AnimatedPressable>
      {priorOrders > 0 ? (
        <View style={styles.repeatRow}>
          <AppIcon name="repeat" size="micro" color={colors.textMuted} decorative />
          <Text style={styles.repeatText} numberOfLines={1}>
            {t('orders.repeatBuyer', { count: priorOrders })}
          </Text>
        </View>
      ) : null}
      {priorPurchases > 0 ? (
        <View style={styles.repeatRow}>
          <AppIcon name="repeat" size="micro" color={colors.textMuted} decorative />
          <Text style={styles.repeatText} numberOfLines={1}>
            {t('orders.repeatSeller', { count: priorPurchases })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: any) => StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minHeight: Control.topBar,
  },
  repeatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: 0,
    paddingBottom: Space.sm,
  },
  repeatText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
  },
  thumb: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  thumbFallback: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  thumbFallbackText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
  },
  info: {
    flex: 1,
    gap: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  price: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
  },
  // Same grammar the shared-listing card in this screen family uses for a standing
  // (MarketplaceChatCard.shareRatingRow / shareRatingText): micro star glyph in the warning
  // tone, the phrase at meta size in the secondary tone. One reading of one fact.
  standingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
  },
  standingText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    maxWidth: 130,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  chevron: {
    marginLeft: -Space.xs,
  },
});
