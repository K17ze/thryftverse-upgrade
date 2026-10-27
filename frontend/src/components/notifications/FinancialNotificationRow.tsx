import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import {
  NotificationRowBase,
  NotificationStatusIcon } from './NotificationRowBase';
import {
  Space,
  FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  readPayloadNumber,
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// FinancialNotificationRow — payout / refund / co-own financial events
// ---------------------------------------------------------------------------
// Covers every union member whose registry semanticRole is 'financial':
// payout_processed, refund_completed, order_refunded, payment_failed,
// order_verification_refund_initiated, coown_* (buyout accepted, verification
// demanded/responded, price alert, DRIP receipt). Each type owns a distinct
// icon metaphor; the wallet default is for unregistered financial events only.
// Layout: amount icon → type + amount + status → (no trailing thumbnail)
// ---------------------------------------------------------------------------

export interface FinancialNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  inAttentionSection?: boolean;
  onPress: () => void;
  actionLabel?: string;
  onActionPress?: () => void;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface FinancialVisual {
  icon: IoniconsGlyphName;
  accentKey: 'successText' | 'warningText' | 'dangerText' | 'brand';
  typeLabel: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

/**
 * Per-type icon/accent/label resolution for financial-role events. Exported so
 * the coverage test can audit every financial union member without rendering.
 * The default branch is reached only by event types absent from the union.
 */
export function resolveFinancialVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): FinancialVisual {
  const label = (key: string) => String(t(`rows.financial.${key}`));
  switch (eventType) {
    case 'payout_processed':
      return { icon: 'cash-outline', accentKey: 'successText', typeLabel: label('payout') };
    case 'refund_completed':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_refunded':
      // Same refund family, distinct stroke — undo arrow rather than the
      // return arc, so the two refund rows don't collide in a mixed list.
      return { icon: 'arrow-undo-outline', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_verification_refund_initiated':
      // Refund in flight, not settled — the circled undo reads "reversing".
      return { icon: 'arrow-undo-circle-outline', accentKey: 'warningText', typeLabel: label('refundInitiated') };
    case 'payment_failed':
      return { icon: 'card-outline', accentKey: 'dangerText', typeLabel: label('paymentFailed') };
    case 'coown_buyout_accepted':
      // Ownership transferred — a key changing hands.
      return { icon: 'key-outline', accentKey: 'successText', typeLabel: label('buyoutAccepted') };
    case 'coown_verification_demanded':
      return { icon: 'shield-half-outline', accentKey: 'warningText', typeLabel: label('verification') };
    case 'coown_verification_responded':
      return { icon: 'shield-checkmark-outline', accentKey: 'successText', typeLabel: label('verificationResponded') };
    case 'coown_price_alert_triggered':
      return { icon: 'alarm-outline', accentKey: 'warningText', typeLabel: label('priceAlert') };
    case 'coown_drip_receipt':
      // DRIP reinvestment loop — a repeat cycle.
      return { icon: 'repeat-outline', accentKey: 'successText', typeLabel: label('dripReceipt') };
    default:
      return { icon: 'wallet-outline', accentKey: 'successText', typeLabel: label('transaction') };
  }
}

export function FinancialNotificationRow({
  event,
  time,
  aggregatedCount,
  inAttentionSection = false,
  onPress,
  actionLabel,
  onActionPress,
  accessibilityActions,
  onAccessibilityAction }: FinancialNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { currencySymbol } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const visual = useMemo(() => resolveFinancialVisual(event.eventType, t), [event.eventType, t]);
  const accentColor = colors[visual.accentKey] ?? colors.brand;
  const isUnread = !event.readAt;

  // Structured amount from the payload — never from prose text.
  const amount = readPayloadNumber(event.payload, 'amountGbp') ?? readPayloadNumber(event.payload, 'amount');
  const currency = readPayloadString(event.payload, 'currency') ?? currencySymbol;
  const status = readPayloadString(event.payload, 'status') ?? t('rows.financial.statusProcessed');

  const amountText = amount != null ? `${currency}${amount.toFixed(2)}` : null;
  // The amount is the visual anchor of a financial notification — render it
  // as a dedicated tabular-figures element rather than burying it in prose.
  const description = `${visual.typeLabel} · ${status}`;

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.actorRef?.displayName ? `${event.actorRef.displayName}. ` : ''}${visual.typeLabel}${amountText ? ` of ${amountText}` : ''}. ${status}. ${time}`;

  const leading = (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  return (
    <NotificationRowBase
      event={event}
      time={time}
      aggregatedCount={aggregatedCount}
      inAttentionSection={inAttentionSection}
      onPress={onPress}
      actionLabel={actionLabel}
      onActionPress={onActionPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={1}>
        {event.title || visual.typeLabel}
      </Text>
      {amountText ? (
        <Text style={styles.amount} numberOfLines={1}>
          {amountText}
        </Text>
      ) : null}
      <Text style={styles.body} numberOfLines={2}>
        {description}
      </Text>
    </NotificationRowBase>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      flexShrink: 1 },
    titleUnread: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold },
    amount: {
      fontSize: TypographyV2.bodyCopy.size + 2,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xs / 2 },
    body: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.body.lineHeight } });
}
