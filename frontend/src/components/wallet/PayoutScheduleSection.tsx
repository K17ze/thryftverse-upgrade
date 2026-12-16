import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { usePayoutSchedule } from '../../hooks/withdraw';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  formatPayoutNextPayoutDate,
  resolvePayoutMinimumLine,
  resolvePayoutScheduleLabel,
} from './walletViewModels';

interface Props {
  userId: string | undefined;
}

/**
 * PayoutScheduleSection — the seller money surface's answer to the other
 * half of "when do I get paid". The release schedule beside this one says
 * when a sale's proceeds BECOME available; this section says when available
 * proceeds MOVE to the bank: the payout account's own schedule
 * (094_payout_scheduling.sql — on_demand | weekly | biweekly | monthly),
 * the next payout the backend computed for it, and the minimum-balance
 * rule the schedule sweep enforces (a scheduled payout is created only
 * when the available balance reaches the account's minimum).
 *
 * Fail-closed throughout: the section renders nothing until the account
 * read states a schedule — no default frequency, no guessed next date, no
 * minimum figure the server did not state above zero. The switch to
 * on-demand is a settings-grade mutation (S1 — a state change, no
 * celebration): a failed switch keeps the last-good schedule on screen and
 * names the failure inline; the action stays retryable because the write
 * is idempotent.
 */
export function PayoutScheduleSection({ userId }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const { account, isUpdating, updateError, switchToOnDemand } = usePayoutSchedule({ userId });

  // The gate: an account whose read states no schedule (an older backend
  // without the 094 columns, or a failed read) has nothing true for this
  // section to say, and it renders nothing rather than a default.
  const scheduleLabel = account ? resolvePayoutScheduleLabel(account.payoutSchedule) : null;
  if (!account || !scheduleLabel) {
    return null;
  }

  const isOnDemand = account.payoutSchedule === 'on_demand';
  const nextPayoutLabel = formatPayoutNextPayoutDate(account.nextScheduledPayoutAt);
  // The minimum is a sweep rule — it governs scheduled payouts only. The
  // manual withdrawal route enforces no minimum, so the on_demand state
  // states no rule it does not have.
  const minimumLine = isOnDemand
    ? null
    : resolvePayoutMinimumLine(account.payoutMinimumGbp, (amountGbp) =>
        formatFromFiat(amountGbp, 'GBP', { displayMode: 'fiat' }));

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
        {t('wallet.payoutSchedule.title')}
      </Text>

      {/* The state is the object — one line, no card, no chip. */}
      <Text style={[styles.scheduleValue, { color: colors.textPrimary }]}>
        {scheduleLabel}
      </Text>

      {isOnDemand ? (
        <Text style={[styles.metaText, { color: colors.textMuted }]}>
          {t('wallet.payoutSchedule.onDemandHint')}
        </Text>
      ) : (
        <>
          {nextPayoutLabel ? (
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>
              {t('wallet.payoutSchedule.nextPayout', { date: nextPayoutLabel })}
            </Text>
          ) : null}
          {minimumLine ? (
            <Text style={[styles.metaText, { color: colors.textMuted }]}>{minimumLine}</Text>
          ) : null}
        </>
      )}

      {/* The one control, in the family's text-action grammar — no chevron:
          this mutates in place, it does not navigate. */}
      {!isOnDemand ? (
        <Pressable
          style={({ pressed }) => [
            styles.actionRow,
            (pressed || isUpdating) && styles.actionPressed,
          ]}
          onPress={() => void switchToOnDemand()}
          disabled={isUpdating}
          accessibilityRole="button"
          accessibilityLabel={t('wallet.payoutSchedule.switchToOnDemand')}
          accessibilityHint={t('wallet.payoutSchedule.switchToOnDemandHint')}
          accessibilityState={{ disabled: isUpdating, busy: isUpdating }}
        >
          <Text style={[styles.actionText, { color: colors.brand }]}>
            {isUpdating
              ? t('wallet.payoutSchedule.switching')
              : t('wallet.payoutSchedule.switchToOnDemand')}
          </Text>
        </Pressable>
      ) : null}

      {/* The mutation's failure channel — last-good schedule retained above,
          the failure named here, the action still retryable. */}
      {updateError ? (
        <Text style={[styles.errorText, { color: colors.dangerText }]} accessibilityLiveRegion="polite">
          {updateError}
        </Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Sits under the release schedule it completes — the same section
    // cadence the screen's own sections carry.
    section: {
      marginTop: Space.lg },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      marginBottom: Space.sm },
    // The stated schedule — the section's one object, set as the screen's
    // secondary-balances values are (bodyStrong, tabular where numeric).
    scheduleValue: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    metaText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xs },
    // Transparent 44pt target — a text action, not a containment (AGENTS.md
    // §4: visible containment needs meaning; this row's meaning is its label).
    actionRow: {
      alignSelf: 'flex-start',
      minHeight: Control.row,
      justifyContent: 'center',
      paddingVertical: Space.sm,
      marginTop: Space.xs },
    actionPressed: {
      opacity: 0.6 },
    actionText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    errorText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.sm },
  });
}