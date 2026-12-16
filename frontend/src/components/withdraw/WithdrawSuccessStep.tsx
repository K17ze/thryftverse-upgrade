import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { FlagshipScreen, FlagshipHeader, FlagshipMetricLine, FlagshipFormSection } from '../flagship';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { WithdrawSuccessData } from './withdrawViewModels';
import { resolvePayoutStatusConfig } from './withdrawViewModels';
import { formatFullDateTime } from '../../utils/dateFormat';

interface Props {
  successData: WithdrawSuccessData;
  /** Header back + "Done" CTA — both return to the previous screen. */
  onClose: () => void;
}

// Success step — honest "requested" confirmation with reference, amount and
// the same status label the withdrawal history uses for the same record
// (resolvePayoutStatusConfig, the one vocabulary the surface has). No arrival
// window is promised, because the product has nothing to measure one with:
// payout_requests carries no ETA, and the timing is decided by the payout
// account's own schedule and the bank's confirmation, neither of which this
// response reports. The notification the backend sends is built on a paid
// payout - the bank confirming - so that is what this screen promises.
export function WithdrawSuccessStep({ successData, onClose }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  const shortRef = successData.reference.slice(0, 12).toUpperCase();
  // The record format rather than the row format: this line names a withdrawal the reader may
  // have to quote back to support weeks later, so it carries the year — the same decision the
  // convert receipt in the same wallet flow makes.
  const formattedDate = formatFullDateTime(successData.createdAt);
  const requestedStatus = resolvePayoutStatusConfig('requested');

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Withdraw Balance"
          onBack={onClose}
          backIcon="arrow-back"
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      stickyFooter={
        <AppButton
          title="Done"
          onPress={onClose}
          variant="primary"
          style={[styles.primaryBtn]}
          titleStyle={styles.primaryText}
          accessibilityLabel="Close withdrawal confirmation"
          accessibilityHint="Returns to the previous screen"
          hapticFeedback="light"
        />
      }
    >
      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingTop: Space.xxl, paddingBottom: Space.xxl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ alignItems: 'center', paddingHorizontal: Space.md }}>
          <View style={styles.successHeaderRow}>
            <AppIcon name="checkmark-circle" size="lg" color="successText" decorative />
            <Text style={[styles.successTitle, { color: colors.textPrimary }]}>
              Withdrawal requested
            </Text>
          </View>
          <Text style={[styles.successSubtitle, { color: colors.textSecondary }]}>
            {formatFromFiat(successData.amountGbp, 'GBP', { displayMode: 'fiat' })} requested — we’ll notify you when your bank confirms it
          </Text>
        </View>

        <View>
          <FlagshipFormSection variant="flat" title="Withdrawal details">
            <FlagshipMetricLine label="Reference" value={shortRef} />
            <FlagshipMetricLine label="Amount" value={formatFromFiat(successData.amountGbp, 'GBP', { displayMode: 'fiat' })} separated />
            {/* The fee the server stated this request was charged — rendered
                only when the response stated one (fail-closed). The confirm
                step makes no fee claim of its own: a client-side fee constant
                on a money confirmation would silently lie the day the server
                starts charging. */}
            {successData.feeGbp !== null && (
              <FlagshipMetricLine
                label="Fee"
                value={formatFromFiat(successData.feeGbp, 'GBP', { displayMode: 'fiat' })}
                separated
              />
            )}
            <FlagshipMetricLine label="Currency" value={successData.payoutCurrency} separated />
            <FlagshipMetricLine label="Requested" value={formattedDate} separated />
            <FlagshipMetricLine label="Status" value={requestedStatus.label} separated />
          </FlagshipFormSection>
        </View>

        <View>
          <View style={styles.flatNote}>
            <AppIcon concept="pending" size="sm" color="textMuted" decorative />
            <Text style={[styles.flatNoteText, { color: colors.textMuted }]}>
              We’ll notify you when your bank confirms the payout. You can track it in your wallet activity.
            </Text>
          </View>
        </View>
      </ScrollView>
    </FlagshipScreen>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { flex: 1 },
  primaryBtn: { backgroundColor: colors.textPrimary, height: Space.xl + Space.xl + 8, borderRadius: Space.lg + 4, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: colors.background, fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, fontVariant: ['tabular-nums'] },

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

  successHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginBottom: Space.md },
  successTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    marginBottom: Space.xs },
  successSubtitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'center',
    marginBottom: Space.xl },
});
