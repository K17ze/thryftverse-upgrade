import React, { useCallback, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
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
  const { show } = useToast();
  const [pending, setPending] = useState<'accept' | 'refund' | null>(null);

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
          action === 'accept' ? 'Accepted — dispatch can release' : 'Refund requested',
          'success'
        );
      } catch (err) {
        const parsed = parseApiError(err, 'Could not record your decision');
        // 409 closes the window under us — say so instead of offering a retry
        // that can never succeed.
        show(
          parsed.code === 'VERIFICATION_NO_WINDOW'
            ? 'The decision window has closed — the refund is automatic.'
            : parsed.message,
          'error'
        );
      } finally {
        setPending(null);
      }
    },
    [onChanged, orderId, pending, show]
  );

  const confirm = useCallback(
    (action: 'accept' | 'refund') => {
      if (action === 'accept') {
        Alert.alert(
          'Accept this item?',
          'Dispatch releases and the refund option closes.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Accept', onPress: () => void run('accept') },
          ]
        );
        return;
      }
      Alert.alert(
        'Request a refund?',
        'The item is rejected and the refund path opens. This cannot be undone.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Request refund', style: 'destructive', onPress: () => void run('refund') },
        ]
      );
    },
    [run]
  );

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
        <View style={styles.actions}>
          <AnimatedPressable
            onPress={() => confirm('refund')}
            disabled={pending !== null}
            accessibilityRole="button"
            accessibilityLabel="Request a refund for this item"
            style={[styles.secondaryButton, { borderColor: colors.border }]}
          >
            <Text style={[styles.secondaryLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {pending === 'refund' ? 'Requesting…' : 'Request refund'}
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => confirm('accept')}
            disabled={pending !== null}
            accessibilityRole="button"
            accessibilityLabel="Accept this item and release dispatch"
            style={[styles.primaryButton, { backgroundColor: colors.brand }]}
          >
            <Text style={[styles.primaryLabel, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {pending === 'accept' ? 'Accepting…' : 'Accept item'}
            </Text>
          </AnimatedPressable>
        </View>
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
