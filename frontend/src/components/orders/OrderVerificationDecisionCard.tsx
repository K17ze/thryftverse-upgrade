import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useToast } from '../../context/ToastContext';
import { parseApiError } from '../../lib/apiClient';
import {
  acceptOrderVerification,
  getOrderVerification,
  requestOrderVerificationRefund,
  type OrderVerificationRecord,
} from '../../services/commerceApi';
import { Radius, Space, Control } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { orderVerificationDecisionAvailability } from './orderVerificationDecision';

interface Props {
  orderId: string;
  /** Verification record from GET /orders/:id/verification (null = none). */
  record: OrderVerificationRecord | null;
  /** Called with the authoritative record after a decision, so the screen can
   *  repaint from the server's answer instead of guessing locally. */
  onChanged?: (next: OrderVerificationRecord | null) => void;
}

/**
 * Buyer decision for a `differs_*` verification verdict.
 *
 * The browser has had these two writes since the parity round; native could
 * only display the pipeline status, so a mobile buyer who was told the item
 * differs from the listing had no way to accept it or ask for the refund
 * inside the server's decision window. The window is authoritative: this
 * component hides the actions as soon as the local clock passes the deadline
 * (silence auto-refunds) and never invents a deadline the server did not send.
 */
function OrderVerificationDecisionCardBase({ orderId, record, onChanged }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  const [pending, setPending] = useState<'accept' | 'refund' | null>(null);
  // A decision the buyer has been asked to confirm, before it is sent.
  const [awaiting, setAwaiting] = useState<'accept' | 'refund' | null>(null);

  const availability = useMemo(
    () => orderVerificationDecisionAvailability(record, Date.now()),
    [record]
  );

  const run = useCallback(
    async (action: 'accept' | 'refund') => {
      if (pending) return;
      setPending(action);
      try {
        const next = action === 'accept'
          ? await acceptOrderVerification(orderId)
          : await requestOrderVerificationRefund(orderId);
        onChanged?.(next);
        show(
          action === 'accept' ? t('verification.toastAccepted') : t('verification.toastRefundRequested'),
          'success'
        );
      } catch (err) {
        const parsed = parseApiError(err, t('verification.decisionError'));
        // 409 closes the window under us — say so instead of offering a retry
        // that can never succeed.
        show(
          parsed.code === 'VERIFICATION_NO_WINDOW'
            ? t('verification.windowClosedToast')
            : parsed.message,
          'error'
        );
      } finally {
        setPending(null);
      }
    },
    [onChanged, orderId, pending, show, t]
  );

  /**
   * The guard against an accidental money decision is kept. It is an in-card
   * confirm step rather than a platform dialog: this card sits inside the
   * order's scroll surface, which cannot host a viewport-spanning sheet, and a
   * decision about an item that differs from its listing reads best next to the
   * verdict it responds to. Same two taps, one surface.
   */
  const beginDecision = useCallback(
    (action: 'accept' | 'refund') => {
      if (pending) return;
      setAwaiting(action);
    },
    [pending]
  );

  const commitDecision = useCallback(
    () => {
      if (!awaiting || pending) return;
      const action = awaiting;
      setAwaiting(null);
      void run(action);
    },
    [awaiting, pending, run]
  );

  const cancelDecision = useCallback(() => setAwaiting(null), []);

  if (!availability.title) return null;

  const isOpen = availability.available;

  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {availability.title}
      </Text>
      {availability.detail ? (
        <Text style={[styles.detail, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {availability.detail}
        </Text>
      ) : null}

      {isOpen ? (
        awaiting ? (
          // Confirmed in place: the consequence is restated in the card's own
          // voice, and the action that sends it stays next to it. The refund
          // arm is the destructive one and is coloured as one.
          <View accessibilityLiveRegion="polite">
            <Text
              style={[styles.confirmCopy, { color: colors.textPrimary, borderColor: colors.borderSubtle }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {awaiting === 'accept' ? t('verification.acceptBody') : t('verification.refundBody')}
            </Text>
            <View style={styles.actions}>
              <AnimatedPressable
                onPress={cancelDecision}
                disabled={pending !== null}
                accessibilityRole="button"
                accessibilityLabel={t('common:buttons.cancel')}
                style={[styles.secondaryButton, { borderColor: colors.border }]}
              >
                <Text style={[styles.secondaryLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('common:buttons.cancel')}
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={commitDecision}
                disabled={pending !== null}
                accessibilityRole="button"
                accessibilityLabel={awaiting === 'accept' ? t('verification.acceptA11y') : t('verification.refundA11y')}
                accessibilityHint={awaiting === 'accept'
                  ? 'Confirms accepting this item as it is'
                  : 'Sends the refund request'}
                style={[
                  styles.primaryButton,
                  { backgroundColor: awaiting === 'accept' ? colors.brand : colors.danger },
                ]}
              >
                {/* scrimTextPrimary: always-light ink, the only value that reads
                    on the fixed dark danger fill in both themes. */}
                <Text
                  style={[styles.primaryLabel, { color: awaiting === 'accept' ? colors.background : colors.scrimTextPrimary }]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                >
                  {awaiting === 'accept' ? t('verification.acceptItem') : t('verification.refundConfirm')}
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        ) : (
          <View style={styles.actions}>
            <AnimatedPressable
              onPress={() => beginDecision('refund')}
              disabled={pending !== null}
              accessibilityRole="button"
              accessibilityLabel={t('verification.refundA11y')}
              style={[styles.secondaryButton, { borderColor: colors.border }]}
            >
              <Text style={[styles.secondaryLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {pending === 'refund' ? t('verification.requesting') : t('verification.refundConfirm')}
              </Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => beginDecision('accept')}
              disabled={pending !== null}
              accessibilityRole="button"
              accessibilityLabel={t('verification.acceptA11y')}
              style={[styles.primaryButton, { backgroundColor: colors.brand }]}
            >
              <Text style={[styles.primaryLabel, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {pending === 'accept' ? t('verification.accepting') : t('verification.acceptItem')}
              </Text>
            </AnimatedPressable>
          </View>
        )
      ) : null}
    </View>
  );
}

const OrderVerificationDecisionCard = React.memo(OrderVerificationDecisionCardBase);
OrderVerificationDecisionCard.displayName = 'OrderVerificationDecisionCard';

/**
 * Self-loading wrapper. The order screen renders it unconditionally: it reads
 * the verification record for the order and draws nothing unless a `differs_*`
 * verdict is awaiting the buyer, so the screen never needs to know whether this
 * order has a verification record at all.
 */
function OrderVerificationDecision({ orderId }: { orderId: string }) {
  const [record, setRecord] = useState<OrderVerificationRecord | null>(null);

  React.useEffect(() => {
    let active = true;
    // getOrderVerification already maps "not a party"/"no record" to null.
    void getOrderVerification(orderId)
      .then((next) => {
        if (active) setRecord(next);
      })
      .catch(() => {
        // Absence or a transient failure leaves the card hidden; the order
        // screen owns its own error surface.
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  return (
    <OrderVerificationDecisionCard orderId={orderId} record={record} onChanged={setRecord} />
  );
}

export { OrderVerificationDecisionCard, OrderVerificationDecision };

const styles = StyleSheet.create({
  section: {
    paddingVertical: Space.sm,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  detail: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
  },
  confirmCopy: {
    // The confirmed state is marked by a hairline and the consequence line —
    // a second surface inside this card would be card-on-card.
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    marginTop: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.sm,
  },
  primaryButton: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
  primaryLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  secondaryButton: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
  secondaryLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
});
