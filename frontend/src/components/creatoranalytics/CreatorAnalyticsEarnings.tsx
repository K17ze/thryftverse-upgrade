import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FlagshipMetricLine } from '../flagship';
import { AnimatedPressable } from '../AnimatedPressable';
import type { EarningsSummary } from '../../services/creatorAnalyticsApi';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import { createCreatorAnalyticsStyles } from './creatorAnalyticsStyles';
import { entryTypeLabel, formatMoney, releaseDateLabel } from './creatorAnalyticsFormat';
import { CURRENCIES, DEFAULT_CURRENCY_CODE } from '../../constants/currencies';

// ── Earnings — flat ledger, not a dashboard card ────────────────────
export function CreatorAnalyticsEarnings({
  earnings,
  isPayoutLoading,
  isOffline,
  payoutError,
  onPayout }: {
  earnings: EarningsSummary | null;
  isPayoutLoading: boolean;
  isOffline: boolean;
  payoutError: string | null;
  onPayout: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createCreatorAnalyticsStyles(colors), [colors]);
  // The ledger's own currency is authoritative — formatting minor units
  // with the user's display currency would print the wrong symbol when
  // they differ (earnings are not converted).
  const ledgerCurrency =
    earnings && earnings.currency in CURRENCIES
      ? (earnings.currency as SupportedCurrencyCode)
      : DEFAULT_CURRENCY_CODE;
  if (!earnings) return null;
  return (
    <View style={styles.earningsSection}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        Earnings
      </Text>

      {/* Available balance — the dominant figure */}
      <FlagshipMetricLine
        label="Available"
        value={formatMoney(earnings.available.amountMinor, ledgerCurrency)}
        emphasis
        separated
      />
      {/* Commission still in its holding period. The date is the ledger's
          earliest available_at, so the seller sees when money actually moves
          to Available instead of an undated figure that never changes. Only
          shown while there is pending money to release. */}
      <FlagshipMetricLine
        label="Estimated"
        subLabel={
          earnings.estimated.amountMinor > 0
            ? releaseDateLabel(earnings.estimated.nextReleaseAt) ?? undefined
            : undefined
        }
        value={formatMoney(earnings.estimated.amountMinor, ledgerCurrency)}
        separated
      />
      {/* Held — money parked in an in-flight bank payout. Without this line
          Available silently drops to zero after a payout request. */}
      {earnings.held.amountMinor > 0 && (
        <FlagshipMetricLine
          label="Processing"
          value={formatMoney(earnings.held.amountMinor, ledgerCurrency)}
          separated
        />
      )}
      {/* What has actually reached the seller: a wallet credit, or a bank
          payout the rail confirmed. It appears only when the ledger holds paid
          entries — before the first payout there is no paid history to state,
          and '£0.00' would be a figure the seller could mistake for a record.
          Each payout is individually visible in Recent below. */}
      {earnings.paid.entryCount > 0 && (
        <FlagshipMetricLine
          label="Paid"
          value={formatMoney(earnings.paid.amountMinor, ledgerCurrency)}
          separated
        />
      )}
      {/* Commission a refund took back. Every figure above already nets it —
          this line is the reason a balance fell, stated instead of left for
          the seller to work out. It appears only when the ledger has actually
          reversed money; nothing reversed renders nothing. The individual
          reversals are each visible in Recent below. */}
      {earnings.refundsClawedBack.entryCount > 0 && (
        <FlagshipMetricLine
          label="Refunds"
          value={formatMoney(earnings.refundsClawedBack.amountMinor, ledgerCurrency)}
          danger
          separated
        />
      )}

      {/* Payout action — only if there's available balance */}
      {earnings.available.amountMinor > 0 && (
        <>
          <AnimatedPressable
            onPress={onPayout}
            style={[styles.payoutButton, { backgroundColor: colors.brand }]}
            hapticFeedback="light"
            scaleValue={0.97}
            disabled={isPayoutLoading || isOffline}
            accessibilityRole="button"
            accessibilityLabel="Request payout"
            accessibilityState={{ disabled: isPayoutLoading || isOffline }}
          >
            <Text style={styles.payoutButtonText}>
              {isPayoutLoading ? 'Processing…' : 'Request payout'}
            </Text>
          </AnimatedPressable>
          {payoutError ? (
            <Text style={[styles.payoutErrorText, { color: colors.dangerText }]}>
              {payoutError}
            </Text>
          ) : null}
        </>
      )}

      {/* Recent entries — last 5 */}
      {earnings.recentEntries.length > 0 && (
        <View style={styles.earningsEntries}>
          <Text style={[styles.entriesLabel, { color: colors.textMuted }]}>
            Recent
          </Text>
          {earnings.recentEntries.slice(0, 5).map((entry) => (
            <View
              key={entry.id}
              style={[styles.entryRow, { borderBottomColor: colors.border }]}
            >
              <View style={styles.entryInfo}>
                <Text style={[styles.entryType, { color: colors.textPrimary }]}>
                  {entryTypeLabel(entry.entryType)}
                  {(entry.status === 'held' || entry.status === 'reversed' || entry.status === 'pending') && (
                    <Text style={{ color: colors.textMuted }}>
                      {entry.status === 'held' ? ' · Processing' : entry.status === 'pending' ? ' · Pending' : ' · Reversed'}
                    </Text>
                  )}
                </Text>
                {entry.description && (
                  <Text style={[styles.entryDesc, { color: colors.textMuted }]} numberOfLines={1}>
                    {entry.description}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.entryAmount,
                  { color: entry.amountMinor < 0 ? colors.dangerText : colors.textPrimary },
                ]}
              >
                {formatMoney(entry.amountMinor, ledgerCurrency)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
