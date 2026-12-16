import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { resolveStatusAccent, type StatusAccent } from '../../theme/statusAccents';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import {
  NotificationRowBase,
  NotificationStatusIcon,
  createRowTextStyles,
  type NotificationInlineAction } from './NotificationRowBase';
import {
  Space,
  FontFamily } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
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
// Layout (2026-12-07 pass): state glyph leads (financial events carry no
// object media by contract) → title → tabular amount → payload status when
// one exists → time; the quiet verb sits in the row's trailing slot.
// ---------------------------------------------------------------------------

export interface FinancialNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  isUnread?: boolean;
  onPress: () => void;
  actionLabel?: string;
  onActionPress?: () => void;
  /** Structured inline verbs (route-contract actions[]) — replaces the
   *  single actionLabel affordance when present. */
  inlineActions?: NotificationInlineAction[];
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface FinancialVisual {
  icon: IoniconsGlyphName;
  accentKey: StatusAccent;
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
      return { icon: 'withdraw', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_refunded':
      // Same refund family, distinct stroke — undo arrow rather than the
      // return arc, so the two refund rows don't collide in a mixed list.
      return { icon: 'withdraw', accentKey: 'warningText', typeLabel: label('refund') };
    case 'order_verification_refund_initiated':
      // Refund in flight, not settled — the circled undo reads "reversing".
// Capital leaving, then the same mark in the settled accent: one noun for the refund
// path rather than three pictures of an arrow going backwards.
      return { icon: 'withdraw', accentKey: 'warningText', typeLabel: label('refundInitiated') };
    case 'payment_failed':
      return { icon: 'card-outline', accentKey: 'dangerText', typeLabel: label('paymentFailed') };
    case 'coown_buyout_accepted':
      // Ownership transferred — a key changing hands.
      return { icon: 'key-outline', accentKey: 'successText', typeLabel: label('buyoutAccepted') };
    case 'coown_verification_demanded':
      return { icon: 'protection', accentKey: 'warningText', typeLabel: label('verification') };
    case 'coown_verification_responded':
      return { icon: 'protection', accentKey: 'successText', typeLabel: label('verificationResponded') };
    case 'coown_price_alert_triggered':
      return { icon: 'alarm-outline', accentKey: 'warningText', typeLabel: label('priceAlert') };
    case 'coown_drip_receipt':
      // DRIP reinvestment loop — a repeat cycle.
      return { icon: 'withdraw', accentKey: 'successText', typeLabel: label('dripReceipt') };
    // Co-own order lifecycle — pooled-order fill states. Filled/partial are
    // money-moved outcomes; cancelled/expired/rejected are the failure side.
    case 'coown_order_filled':
      return { icon: 'checkmark-done-outline', accentKey: 'successText', typeLabel: label('orderFilled') };
    case 'coown_order_partially_filled':
      // Part of the pool filled — the stacked-sheets mark reads "partial".
      return { icon: 'box', accentKey: 'successText', typeLabel: label('orderPartiallyFilled') };
    case 'coown_order_cancelled':
      return { icon: 'close-circle-outline', accentKey: 'warningText', typeLabel: label('orderCancelled') };
    case 'coown_order_expired':
      return { icon: 'time-outline', accentKey: 'warningText', typeLabel: label('orderExpired') };
    case 'coown_order_rejected':
      return { icon: 'ban-outline', accentKey: 'dangerText', typeLabel: label('orderRejected') };
    // Co-own syndicate lifecycle — the member pool funded, executed its
    // pooled buy, or dissolved with refunds.
    case 'coown_syndicate_funded':
      // The pool reached its target — people-circle reads "community pooled".
      return { icon: 'deposit', accentKey: 'successText', typeLabel: label('syndicateFunded') };
    case 'coown_syndicate_executed':
      // Pooled capital merged into the buy: the house exchange mark, the same one an
//      // offer counter uses, rather than a source-control glyph standing in for a transaction.
      return { icon: 'trade', accentKey: 'successText', typeLabel: label('syndicateExecuted') };
    case 'coown_syndicate_dissolved':
      return { icon: 'unlink-outline', accentKey: 'warningText', typeLabel: label('syndicateDissolved') };
    // Co-own buyout lifecycle — offer opened to holders (action), then
    // expired or settled.
    case 'coown_buyout_opened':
      // An offer is on the table — the price tag is the "offer" metaphor.
      return { icon: 'offer', accentKey: 'warningText', typeLabel: label('buyoutOpened') };
    case 'coown_buyout_expired':
      return { icon: 'hourglass-outline', accentKey: 'warningText', typeLabel: label('buyoutExpired') };
    case 'coown_buyout_settled':
      // Deal done, asset transferred — the diamond is the settled-value mark.
      return { icon: 'auction', accentKey: 'successText', typeLabel: label('buyoutSettled') };
    default:
      return { icon: 'wallet-outline', accentKey: 'successText', typeLabel: label('transaction') };
  }
}

export function FinancialNotificationRow({
  event,
  time,
  aggregatedCount,
  isUnread = !event.readAt,
  onPress,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction }: FinancialNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { currencySymbol } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const visual = useMemo(() => resolveFinancialVisual(event.eventType, t), [event.eventType, t]);
  const accentColor = resolveStatusAccent(colors, visual.accentKey);

  // Structured amount from the payload — never from prose text.
  const amount = readPayloadNumber(event.payload, 'amountGbp') ?? readPayloadNumber(event.payload, 'amount');
  const currency = readPayloadString(event.payload, 'currency') ?? currencySymbol;
  // Fail-closed status: the row states a status only when the payload
  // carries one. The old `?? 'processed'` default asserted a state no
  // backend row evidenced, and the `${typeLabel} · ${status}` body restated
  // the title directly above it — the duplicate-heading tell.
  const status = readPayloadString(event.payload, 'status');

  const amountText = amount != null ? `${currency}${amount.toFixed(2)}` : null;
  // The amount is the visual anchor of a financial notification — render it
  // as a dedicated tabular-figures element rather than burying it in prose.

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.actorRef?.displayName ? `${event.actorRef.displayName}. ` : ''}${visual.typeLabel}${amountText ? ` of ${amountText}` : ''}${status ? `. ${status}` : ''}. ${time}`;

  // Financial events are entity-less by contract (wallet extractors carry no
  // object media), so the state glyph leads — colour carries the outcome via
  // the accentKey contract, and the amount anchors the row.
  const leading = (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  return (
    <NotificationRowBase
      event={event}
      isUnread={isUnread}
      time={time}
      aggregatedCount={aggregatedCount}
      onPress={onPress}
      actionLabel={actionLabel}
      onActionPress={onActionPress}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {event.title || visual.typeLabel}
      </Text>
      {amountText ? (
        // The amount is the row's visual anchor — it reflows instead of
        // ellipsising at large OS text; the row grows with the value.
        <Text style={styles.amount} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
          {amountText}
        </Text>
      ) : null}
      {status ? (
        <Text style={styles.body} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {status}
        </Text>
      ) : null}
    </NotificationRowBase>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Title/body grammar is owned by the row family (`createRowTextStyles`);
    // only the amount — the row's visual anchor — is role-specific.
    ...createRowTextStyles(colors),
    amount: {
      fontSize: TypographyV2.bodyCopy.size + 2,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xxs } });
}
