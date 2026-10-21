import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppButton } from '../ui/AppButton';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

interface Props {
  /** Formatted GBP amount — drives the review CTA accessibility label. */
  amountLabel: string;
  canWithdraw: boolean;
  onReview: () => void;
}

// Sticky form footer — settlement disclosure + the
// "Review withdrawal" primary CTA.
export function WithdrawFormFooter({ amountLabel, canWithdraw, onReview }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <>
      {/* Settlement — what actually happens to this request, and what updates it.
          Payout requests live in a five-state machine (payout_requests.status: requested → processing →
          paid | failed | cancelled, 005_payments_settlement_foundation.sql:145). It moves forward when the
          provider transfer is created (lib/stripePayouts.ts:39 stripe.transfers.create) and when the
          provider reports the bank leg (the webhook routes that accept processing/paid/failed/cancelled),
          and the seller is notified when the bank confirms (index.ts:11049-11057 builds the
          "sent to your bank" notification only for a paid payout). Nothing in the product measures an
          arrival time: payout_requests carries no ETA column, and the schedule that does decide timing
          (094_payout_scheduling.sql: payout_schedule on_demand | weekly | biweekly | monthly, plus
          next_scheduled_payout_at, swept by the payout_schedule_sweep queue) belongs to the payout account
          and is not given to this surface - only the Seller Hub receives it (routes/sellerHub.ts:690).
          Before this change the footer printed "Estimated arrival - 1–3 business days" as a value row, and
          the very next screen in the same flow said no ETA is promised. One of the two had to go, and the
          one with nothing behind it was the promise. The value is a sentence now, so it is not set in
          tabular figures. */}
      <View style={[styles.settlementRow, { borderColor: colors.border }]}>
        <View style={styles.settlementLeft}>
          <Ionicons name="time-outline" size={16} color={colors.textSecondary} />
          <Text style={[styles.settlementLabel, { color: colors.textSecondary }]}>
            Settlement
          </Text>
        </View>
        <Text style={[styles.settlementValue, { color: colors.textPrimary }]}>
          Status updates when your bank confirms
        </Text>
      </View>
      <Text style={styles.settlementNote}>
        The transfer to your bank starts when this request is processed. We don’t show an arrival time for bank transfers.
      </Text>
      <AppButton
        title={`Review withdrawal`}
        onPress={onReview}
        disabled={!canWithdraw}
        variant="primary"
        style={[styles.primaryBtn, !canWithdraw && styles.primaryBtnDisabled]}
        titleStyle={styles.primaryText}
        accessibilityLabel={
          `Review withdrawal of ${amountLabel}`
        }
        accessibilityHint="Proceeds to the confirmation step"
      />
    </>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // Settlement row — the disclosure of what happens next, not an arrival promise
  settlementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm + 2,
    marginBottom: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth },
  settlementLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2 },
  settlementLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  settlementValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  settlementNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: Space.md },
  primaryBtn: { backgroundColor: colors.textPrimary, height: Space.xl + Space.xl + 8, borderRadius: Space.lg + 4, alignItems: 'center', justifyContent: 'center' },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryText: { color: colors.background, fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, fontVariant: ['tabular-nums'] },
});
