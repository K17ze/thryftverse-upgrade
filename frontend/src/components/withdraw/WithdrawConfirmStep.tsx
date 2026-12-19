import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { FlagshipScreen, FlagshipHeader, FlagshipMetricLine, FlagshipFormSection } from '../flagship';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ChromeGeometry, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { resolveWithdrawReceiveLabel } from './withdrawViewModels';

interface Props {
  /** Formatted GBP withdrawal amount — drives the Amount / You receive
   *  lines and the confirm CTA's accessibility label. */
  amountLabel: string;
  /** Numeric GBP amount — the "You receive" line derives from this and the
   *  stated fee, so a non-zero fee can never render the full-amount claim. */
  amountGbp: number;
  /** The fee stated against this request, when one has been stated. Null /
   *  absent = none stated (the rail charges none today). The day a fee is
   *  introduced, the stated value flows in here and the receive line
   *  renders the net — see resolveWithdrawReceiveLabel. */
  statedFeeGbp?: number | null;
  destinationLabel: string;
  /** "Reference rate as of …" disclosure, or null when not applicable. */
  rateTimestampLabel: string | null;
  isWithdrawing: boolean;
  onConfirm: () => void;
  onBack: () => void;
}

// Confirmation step — full withdrawal summary, destination and the
// irreversible-action note before submission. No fee LINE: the fee is
// stated by the server on the request response and rendered on the receipt
// (WithdrawSuccessStep) — a client-side fee constant here would silently
// lie on a money confirmation the day the server starts charging. The
// "You receive" line is the surface's one receive claim, and it is derived
// from fee state (resolveWithdrawReceiveLabel): with a non-zero stated fee
// it renders the net, so the full-amount claim cannot outlive the fee.
export function WithdrawConfirmStep({
  amountLabel,
  amountGbp,
  statedFeeGbp = null,
  destinationLabel,
  rateTimestampLabel,
  isWithdrawing,
  onConfirm,
  onBack,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Confirm withdrawal"
          onBack={onBack}
          backIcon="arrow-back"
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      stickyFooter={
        <>
          <AppButton
            title={isWithdrawing ? 'Processing...' : 'Confirm withdrawal'}
            onPress={onConfirm}
            disabled={isWithdrawing}
            loading={isWithdrawing}
            variant="primary"
            style={[styles.primaryBtn, isWithdrawing && styles.primaryBtnDisabled]}
            titleStyle={styles.primaryText}
            accessibilityLabel={
              isWithdrawing
                ? 'Processing withdrawal'
                : `Confirm withdrawal of ${amountLabel}`
            }
            accessibilityHint="Submits your withdrawal request"
          />
          <AppButton
            title="Back to edit"
            onPress={onBack}
            variant="secondary"
            style={[styles.secondaryBtn, { marginTop: Space.sm }]}
            accessibilityLabel="Back to edit amount"
            accessibilityHint="Returns to the withdrawal form"
            hapticFeedback="light"
          />
        </>
      }
    >
      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingTop: Space.lg, paddingBottom: ChromeGeometry.scrollBottomInset }}
        showsVerticalScrollIndicator={false}
      >
        <View>
          <FlagshipFormSection variant="flat" title="Withdrawal summary">
            <FlagshipMetricLine label="Amount" value={amountLabel} />
            {/* Derived from fee state, never the raw amount: a stated non-zero
                fee renders the net here, so the full-amount claim is
                structurally impossible once a fee exists. */}
            <FlagshipMetricLine
              label="You receive"
              value={resolveWithdrawReceiveLabel(
                amountLabel,
                amountGbp,
                statedFeeGbp,
                (value) => formatFromFiat(value, 'GBP', { displayMode: 'fiat' }),
              )}
              emphasis
              separated
            />
            <FlagshipMetricLine label="Destination" value={destinationLabel} separated />
            {/* The same settlement line as the form footer - one flow, one account of what happens next.
                This row used to read "Reviewed by our team before it's sent". Nothing in the product works
                that way: payout requests are created for a payout account on that account's own schedule
                (094_payout_scheduling.sql: payout_schedule on_demand | weekly | biweekly | monthly,
                next_scheduled_payout_at), swept by the payout_schedule_sweep queue (lib/queuePriorities.ts:88,
                index.ts:27638 batch-creates the requests), moved to processing by the provider transfer
                (lib/stripePayouts.ts:39) and to paid by the provider's report of the bank leg. The event that
                changes the state is the bank, not a person, so the disclosure names the bank. */}
            <FlagshipMetricLine label="Settlement" value="Status updates when your bank confirms" separated />
          </FlagshipFormSection>
        </View>

        <View>
          <View style={styles.flatNote}>
            <AppIcon concept="lock" variant="filled" size="sm" color="textMuted" decorative />
            <Text style={[styles.flatNoteText, { color: colors.textMuted }]}>
              Withdrawals are processed from completed sale proceeds. This action cannot be undone.
            </Text>
          </View>
          {rateTimestampLabel && (
            <View style={styles.rateTimestampRow}>
              <AppIcon concept="pending" size="micro" color="textMuted" decorative />
              <Text style={[styles.rateTimestampText, { color: colors.textMuted }]}>
                {rateTimestampLabel}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </FlagshipScreen>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { flex: 1 },
  primaryBtn: { backgroundColor: colors.textPrimary, height: Space.xl + Space.xl + 8, borderRadius: Space.lg + 4, alignItems: 'center', justifyContent: 'center' },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryText: { color: colors.background, fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, fontVariant: ['tabular-nums'] },
  secondaryBtn: {
    height: Space.xlXxl,
    borderRadius: Space.lg + 4,
    alignItems: 'center',
    justifyContent: 'center' },

  // ── Flat note — no border, no radius ──
  flatNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    marginTop: Space.md },
  flatNoteText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing },
  rateTimestampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.sm },
  rateTimestampText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
});
