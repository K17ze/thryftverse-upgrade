import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { formatShortDateTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';

// ── Types ────────────────────────────────────────────────────────────────────

export type CommerceStateType =
  | 'order_placed'
  | 'payment_confirmed'
  | 'label_created'
  | 'order_shipped'
  | 'order_in_transit'
  | 'order_delivered'
  | 'delivery_confirm_prompt'
  | 'feedback_prompt'
  | 'extension_requested'
  | 'order_cancelled'
  | 'order_refunded'
  | 'order_partially_refunded';

export interface CommerceStateCardProps {
  type: CommerceStateType;
  orderId: string;
  orderShortId?: string;
  itemTitle?: string;
  itemImage?: string | null;
  trackingNumber?: string | null;
  carrier?: string | null;
  /** Dispatch-extension proposal snapshot (extension_requested cards). */
  extensionDays?: number;
  proposedShipBy?: string | null;
  /** Refund amount (GBP) on refund cards — read from card metadata. */
  refundedAmountGbp?: number;
  /** Optional ISO timestamp for when this state event occurred */
  timestamp?: string | null;
  onPress?: () => void;
}

// ── Config ───────────────────────────────────────────────────────────────────

interface StateConfig {
  title: string;
  subtitle: string;
  /** Tone the title carries. Text colour is the only tone channel on this card:
   *  no glyph, no coloured fill — a squircle or a tinted panel restates what the
   *  words already say, in a shape. */
  tone: string;
  /** Server-supplied detail a request card must show (a proposed dispatch date). */
  detail?: string;
  /** Action label for prompt states — a verb, never "View details". Plain
   *  announcements carry none: the card itself is the press target. */
  ctaLabel?: string;
}

/**
 * What each announced commerce state says, and the tone its title carries.
 *
 * The card is one quiet object: a state title, one supporting line, the item it
 * is about, and — only when the backend actually sent one — a tracking line, a
 * proposed date, or an action verb. Four things are deliberately not here.
 *
 * A progress ladder. This card arrives as a chat message — a point-in-time
 * announcement of ONE event, not the order's present state (the backend emits
 * `order_placed` for every status: backend/api/src/lib/orderChatCards.ts). A
 * five-stage Placed/Paid/Shipped/In transit/Delivered ladder crammed into a
 * ~340pt card states a present-tense progress this surface has not observed,
 * and its labels truncate at the card edge. The order surfaces derive the real
 * forward path from the order row (`resolveReceiptNextSteps`) — which this card
 * already links to.
 *
 * An icon. The old header squircle, the fallback shirt tile, the tracking chip's
 * package glyph and the footer chevron were four glyph containers on one card.
 * Tone is carried by the title's text colour alone; the item is carried by its
 * own thumbnail when the backend sent one, and by nothing at all when it didn't
 * (fail-closed — a grey tile with a shirt outline is a scaffold, not a product).
 *
 * A nested panel. The item and the tracking number sat in surfaceAlt boxes on
 * the card's own surface — card-on-card. They sit on the canvas now, separated
 * by whitespace.
 *
 * A footer. "View details →" under a card that is itself an AnimatedPressable
 * restated the card's own pressability. Prompt states keep their verb as one
 * quiet brand line; announcements keep nothing.
 *
 * No case states a status in its own words either: every title and body comes
 * from a translation key, and a cancelled or refunded order draws no ladder,
 * because it is not still in progress.
 */
function getStateConfig(
  type: CommerceStateType,
  colors: ThemeColors,
  t: (key: string, params?: Record<string, unknown>) => string,
  extensionDays?: number,
  proposedShipBy?: string | null,
  refundAmountLabel?: string | null
): StateConfig {
  switch (type) {
    case 'order_placed':
      return {
        title: t('orders.placed'),
        subtitle: t('orders.placedBody'),
        tone: colors.textPrimary,
      };
    case 'payment_confirmed':
      return {
        title: t('orders.paymentConfirmed'),
        subtitle: t('orders.paymentConfirmedBody'),
        tone: colors.successText,
      };
    case 'order_shipped':
      return {
        title: t('orders.shipped'),
        subtitle: t('orders.shippedBody'),
        tone: colors.textPrimary,
      };
    case 'order_in_transit':
      return {
        title: t('orders.inTransit'),
        subtitle: t('orders.inTransitBody'),
        tone: colors.textPrimary,
      };
    case 'order_delivered':
      return {
        title: t('orders.delivered'),
        subtitle: t('orders.deliveredBody'),
        tone: colors.successText,
      };
    case 'label_created':
      return {
        title: t('orders.labelCreated'),
        subtitle: t('orders.labelCreatedBody'),
        tone: colors.textPrimary,
      };
    case 'delivery_confirm_prompt':
      return {
        title: t('orders.confirmReceipt'),
        subtitle: t('orders.confirmReceiptBody'),
        tone: colors.textPrimary,
        ctaLabel: t('orders.confirmReceiptCta'),
      };
    case 'feedback_prompt':
      return {
        title: t('orders.leaveFeedback'),
        subtitle: t('orders.leaveFeedbackBody'),
        tone: colors.textPrimary,
        ctaLabel: t('orders.leaveFeedbackCta'),
      };
    case 'extension_requested':
      return {
        title: t('orders.extensionRequested'),
        subtitle: extensionDays != null
          ? t('orders.extensionRequestedBody', { count: extensionDays })
          : t('orders.extensionRequestedBodyGeneric'),
        tone: colors.textPrimary,
        // The proposed date is a value the seller sent, not a prediction this
        // card makes.
        detail: proposedShipBy
          ? t('orders.extensionNewDeadline', { date: formatShortDateTime(proposedShipBy) })
          : undefined,
        ctaLabel: t('orders.reviewRequestCta'),
      };
    case 'order_cancelled':
      return {
        title: t('orders.cancelled'),
        subtitle: t('orders.cancelledBody'),
        tone: colors.dangerText,
      };
    case 'order_refunded':
      return {
        title: t('orders.refunded'),
        subtitle: t('orders.refundedBody'),
        tone: colors.dangerText,
      };
    case 'order_partially_refunded':
      return {
        title: t('orders.partiallyRefunded'),
        subtitle: refundAmountLabel
          ? t('orders.partiallyRefundedBody', { amount: refundAmountLabel })
          : t('orders.partiallyRefundedBodyGeneric'),
        tone: colors.dangerText,
      };
  }
}

// ── Component ────────────────────────────────────────────────────────────────

export function CommerceStateCard({
  type,
  orderId,
  orderShortId,
  itemTitle,
  itemImage,
  trackingNumber,
  carrier,
  extensionDays,
  proposedShipBy,
  refundedAmountGbp,
  timestamp,
  onPress,
}: CommerceStateCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const { formatFromFiat } = useFormattedPrice();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const refundAmountLabel = refundedAmountGbp != null
    ? formatFromFiat(refundedAmountGbp, 'GBP', { displayMode: 'fiat' })
    : null;
  const config = useMemo(
    () => getStateConfig(type, colors, t, extensionDays, proposedShipBy, refundAmountLabel),
    [type, colors, t, extensionDays, proposedShipBy, refundAmountLabel]
  );

  const formattedTimestamp = useMemo(() => {
    if (!timestamp) return null;
    const formatted = formatShortDateTime(timestamp);
    return formatted || null;
  }, [timestamp]);

  const displayOrderTag = orderShortId ? `#${orderShortId}` : `#${orderId.slice(0, 8).toUpperCase()}`;

  // The action line renders only when it says what the title does not already
  // say. When the CTA key repeats the title verbatim — "Confirm receipt" as
  // both the delivery_confirm_prompt state and its action — the title carries
  // the verb and the card prints the phrase once, on screen and in the label
  // alike. A restated heading is the same sentence twice, not an action.
  const actionLine =
    config.ctaLabel && config.ctaLabel !== config.title ? config.ctaLabel : null;

  // The card is one pressable object, so its label carries what it shows: the
  // state, its body, the item, the order it belongs to, and — on a prompt — the
  // action. The tracking string stays out: a screen reader reading a
  // 13-character alphanumeric mid-sentence helps no one, and the order screen
  // this card opens carries it with a copy affordance.
  const accessibilityLabel = [
    config.title,
    config.subtitle,
    itemTitle,
    `Order ${displayOrderTag}`,
    config.detail,
    formattedTimestamp,
    actionLine ?? undefined,
  ]
    .filter((part): part is string => Boolean(part))
    .join('. ');

  return (
    <AnimatedPressable
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.88}
      scaleValue={0.98}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.titleBlock}>
        <View style={styles.titleRow}>
          {/* The title is the state. Its tone is its colour and nothing else —
              no squircle, no chip, no fill restating the same fact in a shape. */}
          <Text style={[styles.title, { color: config.tone }]} numberOfLines={1}>
            {config.title}
          </Text>
          {formattedTimestamp ? (
            <Text style={styles.timestamp} numberOfLines={1}>
              {formattedTimestamp}
            </Text>
          ) : null}
        </View>
        {/* One supporting line. Two rendered lines at most, so a long sentence
            wraps instead of truncating mid-word at the card edge. */}
        <Text style={styles.body} numberOfLines={2}>{config.subtitle}</Text>
      </View>

      {/* The item, on the canvas. Whitespace separates it from the announcement;
          no surfaceAlt panel wraps it. No image means no tile — the order tag
          stands alone rather than borrowing a placeholder glyph. */}
      {(itemTitle || itemImage) && (
        <View style={styles.itemRow}>
          {itemImage ? (
            <CachedImage uri={itemImage} style={styles.itemImage} contentFit="cover" />
          ) : null}
          <View style={styles.itemInfo}>
            {/* No invented title. When the card carries media but no title, the
                item is the image and the order tag below it. */}
            {itemTitle ? (
              <Text style={styles.itemTitle} numberOfLines={1}>{itemTitle}</Text>
            ) : null}
            <Text style={styles.orderTag}>{displayOrderTag}</Text>
          </View>
        </View>
      )}

      {/* Carrier and tracking as one quiet line — no chip container, no glyph. */}
      {(trackingNumber || carrier) && (
        <Text style={styles.metaLine} numberOfLines={1}>
          {carrier ? carrier : t('orders:shipment.trackingNumber')}
          {trackingNumber ? ` · ${trackingNumber}` : ''}
        </Text>
      )}

      {/* The one line of substance a request card adds: the date the seller
          actually proposed. Everything else about what happens next belongs to
          the order surfaces, which read it from the order row. */}
      {config.detail ? (
        <Text style={styles.metaLine} numberOfLines={1}>{config.detail}</Text>
      ) : null}

      {/* Prompt states keep their verb as one quiet brand line. No hairline, no
          chevron: the whole card is already the press target. A verb the title
          already states is not restated here — the delivery_confirm_prompt CTA
          key is the title's own phrase, so its title carries the action. */}
      {actionLine ? (
        <Text style={styles.ctaText}>{actionLine}</Text>
      ) : null}
    </AnimatedPressable>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surface,
      padding: Space.md,
      gap: Space.sm,
      width: '100%',
      maxWidth: 340,
    },
    // The title and its body are one couple; everything below is a sibling
    // separated by the container's rhythm.
    titleBlock: {
      gap: Space.xxs,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.sm,
    },
    title: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
    },
    timestamp: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      flexShrink: 0,
    },
    body: {
      fontSize: TypographyV2.metaCopy.size,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.metaCopy.lineHeight,
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    itemImage: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.sm + 2,
      flexShrink: 0,
    },
    itemInfo: {
      flex: 1,
      gap: Space.xxs,
    },
    itemTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    orderTag: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
    // One quiet line for the tracking pair and the proposed date alike: same
    // size, weight and ink as the item's order tag. No chip, no glyph.
    metaLine: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
    },
    ctaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
  });
