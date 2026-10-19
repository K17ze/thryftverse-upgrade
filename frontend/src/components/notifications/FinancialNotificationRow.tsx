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
// FinancialNotificationRow — payout / refund events
// ---------------------------------------------------------------------------
// Covers: payout_processed, refund_completed, order_refunded (financial role).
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
  accentKey: 'successText' | 'warningText';
  typeLabel: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

function resolveFinancialVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): FinancialVisual {
  const label = (key: string) => String(t(`rows.financial.${key}`));
  switch (eventType) {
    case 'payout_processed':
      return { icon: 'cash-outline', accentKey: 'successText', typeLabel: label('payout') };
    case 'refund_completed':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_refunded':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_verification_refund_initiated':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', typeLabel: label('refundInitiated') };
    case 'payment_failed':
      return { icon: 'card-outline', accentKey: 'warningText', typeLabel: label('paymentFailed') };
    case 'coown_verification_demanded':
      return { icon: 'shield-half-outline', accentKey: 'warningText', typeLabel: label('verification') };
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
