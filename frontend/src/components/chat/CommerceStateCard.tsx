import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { OrderStatusStepper, OrderStepperStage } from '../orders/OrderStatusStepper';
import { formatShortDateTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { IconSize } from '../../theme/iconTokens';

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
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  stage?: OrderStepperStage;
  /** Server-supplied detail a request card must show (a proposed dispatch date). */
  detail?: string;
  /** Footer action label — prompt states get a verb, not "View details". */
  ctaLabel?: string;
}

/**
 * What each announced commerce state says.
 *
 * Two things are deliberately not in this table.
 *
 * A status chip beside the title. "Payment confirmed" wearing a "PAID" chip,
 * "Order cancelled" wearing "CANCELLED": the same fact printed twice, in a
 * coloured fill that does no work, in English only. The title states the state
 * and `iconColor` carries its tone.
 *
 * A "Next:" line. This card arrives as a chat message — a point-in-time
 * announcement of one event, not the order's present state (the backend emits
 * `order_placed` for every status: backend/api/src/lib/orderChatCards.ts). A
 * present-tense "what happens next" printed under a past announcement is a state
 * this surface has not observed, and it duplicated the forward path the order
 * surfaces already derive from the real order row (`resolveReceiptNextSteps`) —
 * which this card already links to. The one detail that IS evidenced, the date a
 * seller proposed in an extension request, stays, worded by its existing key.
 *
 * No case in this table states a status in its own words either: every title and
 * body comes from a translation key, and a cancelled or refunded order draws no
 * progress ladder, because it is not still in progress.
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
        icon: 'receipt-outline',
        iconColor: colors.brand,
        stage: 'placed',
      };
    case 'payment_confirmed':
      return {
        title: t('orders.paymentConfirmed'),
        subtitle: t('orders.paymentConfirmedBody'),
        icon: 'checkmark-circle-outline',
        iconColor: colors.successText,
        stage: 'paid',
      };
    case 'order_shipped':
      return {
        title: t('orders.shipped'),
        subtitle: t('orders.shippedBody'),
        icon: 'car-outline',
        iconColor: colors.brand,
        stage: 'shipped',
      };
    case 'order_in_transit':
      return {
        title: t('orders.inTransit'),
        subtitle: t('orders.inTransitBody'),
        icon: 'airplane-outline',
        iconColor: colors.brand,
        stage: 'in_transit',
      };
    case 'order_delivered':
      return {
        title: t('orders.delivered'),
        subtitle: t('orders.deliveredBody'),
        icon: 'checkmark-done-circle-outline',
        iconColor: colors.successText,
        stage: 'delivered',
      };
    case 'label_created':
      return {
        title: t('orders.labelCreated'),
        subtitle: t('orders.labelCreatedBody'),
        icon: 'pricetag-outline',
        iconColor: colors.brand,
        stage: 'paid',
      };
    case 'delivery_confirm_prompt':
      return {
        title: t('orders.confirmReceipt'),
        subtitle: t('orders.confirmReceiptBody'),
        icon: 'cube-outline',
        iconColor: colors.warningText,
        stage: 'delivered',
        ctaLabel: t('orders.confirmReceiptCta'),
      };
    case 'feedback_prompt':
      return {
        title: t('orders.leaveFeedback'),
        subtitle: t('orders.leaveFeedbackBody'),
        icon: 'star-outline',
        iconColor: colors.warningText,
        stage: 'delivered',
        ctaLabel: t('orders.leaveFeedbackCta'),
      };
    case 'extension_requested':
      return {
        title: t('orders.extensionRequested'),
        subtitle: extensionDays != null
          ? t('orders.extensionRequestedBody', { count: extensionDays })
          : t('orders.extensionRequestedBodyGeneric'),
        icon: 'time-outline',
        iconColor: colors.brand,
        stage: 'paid',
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
        icon: 'close-circle-outline',
        iconColor: colors.dangerText,
      };
    case 'order_refunded':
      return {
        title: t('orders.refunded'),
        subtitle: t('orders.refundedBody'),
        icon: 'cash-outline',
        iconColor: colors.dangerText,
      };
    case 'order_partially_refunded':
      return {
        title: t('orders.partiallyRefunded'),
        subtitle: refundAmountLabel
          ? t('orders.partiallyRefundedBody', { amount: refundAmountLabel })
          : t('orders.partiallyRefundedBodyGeneric'),
        icon: 'cash-outline',
        iconColor: colors.warningText,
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

  return (
    <AnimatedPressable
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.88}
      scaleValue={0.98}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={`${config.title}. ${config.subtitle}. Order ${displayOrderTag}.${formattedTimestamp ? ` ${formattedTimestamp}.` : ''}`}
    >
      <View style={styles.headerRow}>
        <View style={[styles.iconSquircle, { backgroundColor: colors.surfaceAlt }]}>
          <AppIcon name={config.icon} size="compact" color={config.iconColor} decorative />
        </View>
        <View style={styles.headerBody}>
          {/* The title is the state. No chip beside it repeating the same word in
              capitals, and no coloured fill that only restates the ink colour the
              glyph already carries. */}
          <Text style={styles.title} numberOfLines={1}>{config.title}</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{config.subtitle}</Text>
        </View>
        {formattedTimestamp ? (
          <Text style={styles.timestamp} numberOfLines={1}>
            {formattedTimestamp}
          </Text>
        ) : null}
      </View>

      {/* Item preview row */}
      {(itemTitle || itemImage) && (
        <View style={styles.itemRow}>
          {itemImage ? (
            <CachedImage uri={itemImage} style={styles.itemImage} contentFit="cover" />
          ) : (
            <View style={[styles.itemImage, styles.itemImageFallback]}>
              <AppIcon name="shirt-outline" size="sm" color="textMuted" decorative />
            </View>
          )}
          <View style={styles.itemInfo}>
            {/* No invented title. When the card carries media but no title, the
                item is the image and the order tag below it. */}
            {itemTitle ? <Text style={styles.itemTitle} numberOfLines={1}>{itemTitle}</Text> : null}
            <Text style={styles.orderIdTag}>{displayOrderTag}</Text>
          </View>
        </View>
      )}

      {/* Visual Stepper */}
      {config.stage ? (
        <View style={styles.stepperWrap}>
          {/* Only a state that is still in progress draws a ladder. A cancelled
              or refunded order has no stage to be at, so it carries no config
              `stage` and this block never runs for it. */}
          <OrderStatusStepper currentStage={config.stage} />
        </View>
      ) : null}

      {/* Carrier & Tracking Chip */}
      {(trackingNumber || carrier) && (
        <View style={styles.trackingChip}>
          <AppIcon concept="package" size={IconSize.xs} color="textSecondary" decorative />
          <Text style={styles.trackingText} numberOfLines={1}>
            {carrier ? `${carrier.toUpperCase()}` : t('orders:shipment.trackingNumber')}
            {trackingNumber ? ` · ${trackingNumber}` : ''}
          </Text>
        </View>
      )}

      {/* The one line of substance a request card adds: the date the seller
          actually proposed. Everything else about what happens next belongs to
          the order surfaces, which read it from the order row. */}
      {config.detail ? (
        <Text style={styles.detailText} numberOfLines={1}>{config.detail}</Text>
      ) : null}

      {/* Footer CTA Action */}
      <View style={styles.footerRow}>
        <Text style={styles.viewDetailsText}>{config.ctaLabel ?? t('orders.viewDetails')}</Text>
        <AppIcon concept="forward" variant="filled" size={IconSize.xs} color="brand" decorative />
      </View>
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
      gap: Space.sm + 1,
      width: '100%',
      maxWidth: 340,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    iconSquircle: {
      width: 36,
      height: 36,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    headerBody: {
      flex: 1,
      gap: Space.xxs,
    },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    timestamp: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      flexShrink: 0,
      textAlign: 'right',
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      padding: Space.xsSm,
    },
    itemImage: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.sm + 2,
      flexShrink: 0,
    },
    itemImageFallback: {
      backgroundColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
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
    orderIdTag: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
    stepperWrap: {
      paddingVertical: Space.xs,
    },
    trackingChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm,
      alignSelf: 'flex-start',
    },
    trackingText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
    },
    detailText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: Space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    viewDetailsText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
  });
