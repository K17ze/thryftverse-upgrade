/**
 * CoOwnWalletBreakdown — the 1ZE settlement balance breakdown.
 *
 * Shows spendable-now hero, settled claim sub-balances (available,
 * reserved, redemption pending, other holds), pending section (deposits,
 * unsettled proceeds), withdrawable, and safeguarding partner.
 *
 * Strict invariant: withdrawable ≤ available ≤ settledCustomerClaim.
 * No sub-balance may ever be negative (audit blocker 1).
 *
 * See docs/coown/flagship-exchange-upgrade/06 §2.1 + 04 §A9.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { haptics } from '../../utils/haptics';
import type { CoOwn1ZeBalance as CanonicalCoOwn1ZeBalance, CoOwnReconciliationState } from '../../data/coOwnModels';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * The 1ZE balance — aligned to the canonical model in coOwnModels.ts.
 * The sequencing/trust fields are optional so the component works both
 * with the full canonical type (when the backend exposes it) and with
 * the narrow 6-bucket version (during migration).
 */
export type CoOwn1ZeBalance = Omit<
  CanonicalCoOwn1ZeBalance,
  'settledCustomerClaim' | 'withdrawable' | 'safeguarded' | 'snapshotSequence' | 'serverTimestamp' | 'reconciliationState'
> & {
  settledCustomerClaim?: number;
  withdrawable?: number;
  safeguarded?: boolean;
  snapshotSequence?: number;
  serverTimestamp?: string;
  reconciliationState?: CoOwnReconciliationState;
};

export interface CoOwnWalletBreakdownProps {
  balance: CoOwn1ZeBalance;
  /** Safeguarding partner name. */
  safeguardingPartner?: string;
  /** Local-fiat indication for spendable now. */
  localFiatLabel?: string;
  localFiatSource?: string;
  /** Number of open buy orders (for the reserved row caption). */
  openBuyOrderCount?: number;
  /** Redemption ETA label. */
  redemptionEta?: string;
  /** Pending deposit ETA label. */
  pendingDepositEta?: string;
  /** Unsettled proceeds settlement label (e.g. "T+1"). */
  unsettledProceedsEta?: string;
  /** When true, the spendable balance is masked (privacy eye — spec 17). */
  balanceHidden?: boolean;
  /** Toggle the privacy eye (spec 17 viewport 1). */
  onTogglePrivacy?: () => void;
}

export function CoOwnWalletBreakdown({
  balance,
  safeguardingPartner,
  localFiatLabel,
  localFiatSource,
  openBuyOrderCount,
  redemptionEta,
  pendingDepositEta,
  unsettledProceedsEta,
  balanceHidden = false,
  onTogglePrivacy,
}: CoOwnWalletBreakdownProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  const settledClaim =
    balance.settledCustomerClaim ??
    (balance.available + balance.reservedForOrders + balance.redemptionInProgress + balance.otherHolds);

  const withdrawable = balance.withdrawable ?? balance.available; // capped to available

  return (
    <View
      style={styles.container}
      accessibilityRole="summary"
      accessibilityLabel={t('money.walletBreakdown.a11ySummary', {
        available: balance.available,
        claim: settledClaim,
        withdrawable,
      })}
    >
      {/* ── Spendable now hero — dominant object (spec 17 viewport 1) ── */}
      <View style={styles.heroCard}>
        <View style={styles.heroHeader}>
          <Text style={[styles.heroLabel, { color: colors.textMuted }]}>{t('money.walletBreakdown.spendableNow')}</Text>
          {onTogglePrivacy && (
            <Pressable
              hitSlop={HitSlop.around(IconSize.compact)}
              onPress={() => { haptics.tap(); onTogglePrivacy(); }}
              accessibilityRole="button"
              accessibilityLabel={balanceHidden ? t('money.walletBreakdown.showBalanceA11y') : t('money.walletBreakdown.hideBalanceA11y')}
              accessibilityHint={t('money.walletBreakdown.toggleBalanceHint')}
              style={styles.eyeToggle}
            >
              <AppIcon
                name={balanceHidden ? 'eyeOff' : 'eye'}
                size="compact"
                color="textSecondary"
                decorative
              />
            </Pressable>
          )}
        </View>
        {balanceHidden ? (
          <Text
            style={[styles.heroMasked, { color: colors.textMuted }]}
            accessibilityLabel={t('money.walletBreakdown.balanceHiddenA11y')}
            accessibilityHint={t('money.walletBreakdown.balanceHiddenHint')}
          >
            ••••••
          </Text>
        ) : (
          <CoOwnNumericText
            value={balance.available}
            unit="1ZE"
            size="display"
            align="left"
          />
        )}
        {localFiatLabel && !balanceHidden && (
          <View style={styles.localFiatRow}>
            <AppIcon concept="payout" size="micro" color="textMuted" decorative />
            <Text style={[styles.localFiatText, { color: colors.textMuted }]} numberOfLines={1} accessibilityLabel={localFiatSource ? t('money.walletBreakdown.localFiatWithSource', { label: localFiatLabel, source: localFiatSource }) : localFiatLabel}>
              {localFiatLabel}
              {localFiatSource ? ` · ${localFiatSource}` : ''}
            </Text>
          </View>
        )}
      </View>

      {/* ── Settled claim section ── */}
      <View style={[styles.sectionCard, { borderTopColor: colors.border }]}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t('money.walletBreakdown.settledClaimSection')}
          </Text>
          {safeguardingPartner && (
            <View style={[styles.safeguardChip, { backgroundColor: colors.brandSubtle }]}>
              <AppIcon concept="lock" size="micro" color="brand" decorative />
              <Text style={[styles.safeguardChipText, { color: colors.brand }]} numberOfLines={1}>
                {t('money.walletBreakdown.safeguardedAt', { partner: safeguardingPartner })}
              </Text>
            </View>
          )}
        </View>

        {settledClaim === 0 ? (
          <Text style={[styles.emptyClaimText, { color: colors.textMuted }]}>
            {t('money.walletBreakdown.emptyClaim')}
          </Text>
        ) : (
          <>
            <BalanceRow
              label={t('money.walletBreakdown.available')}
              value={balance.available}
              caption={t('money.walletBreakdown.spendableCaption')}
              colors={colors}
              emphasis
            />
            {balance.reservedForOrders > 0 && (
              <BalanceRow
                label={t('money.walletBreakdown.reservedForOrders')}
                value={balance.reservedForOrders}
                caption={openBuyOrderCount ? t('money.walletBreakdown.openOrdersCaption', { count: openBuyOrderCount }) : undefined}
                colors={colors}
              />
            )}
            {balance.redemptionInProgress > 0 && (
              <BalanceRow
                label={t('money.walletBreakdown.redemptionPending')}
                value={balance.redemptionInProgress}
                caption={redemptionEta ? t('money.walletBreakdown.redemptionCaption', { eta: redemptionEta }) : undefined}
                colors={colors}
              />
            )}
            {balance.otherHolds > 0 && (
              <BalanceRow
                label={t('money.walletBreakdown.otherHolds')}
                value={balance.otherHolds}
                colors={colors}
              />
            )}
          </>
        )}

        {/* Total settled claim */}
        <View style={[styles.totalRow, { borderColor: colors.border }]}>
          <Text style={[styles.totalLabel, { color: colors.textPrimary }]}>
            {t('money.walletBreakdown.settledCustomerClaim')}
          </Text>
          <CoOwnNumericText
            value={settledClaim}
            unit="1ZE"
            size="price"
            align="right"
          />
        </View>
      </View>

      {/* ── Pending section (not yet settled — separate) ── */}
      {(balance.pendingDeposit > 0 || balance.unsettledSaleProceeds > 0) && (
        <View style={[styles.sectionCard, { borderTopColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t('money.walletBreakdown.pendingSection')}
          </Text>
          <Text style={[styles.pendingNote, { color: colors.textMuted }]}>
            {t('money.walletBreakdown.pendingNote')}
          </Text>
          <BalanceRow
            label={t('money.walletBreakdown.pendingDeposit')}
            value={balance.pendingDeposit}
            caption={pendingDepositEta ? t('money.walletBreakdown.settlingCaption', { eta: pendingDepositEta }) : undefined}
            colors={colors}
          />
          <BalanceRow
            label={t('money.walletBreakdown.unsettledSaleProceeds')}
            value={balance.unsettledSaleProceeds}
            caption={unsettledProceedsEta}
            colors={colors}
          />
        </View>
      )}

      {/* ── Withdrawable ── */}
      <View style={[styles.withdrawableRow, { borderColor: colors.border }]}>
        <View style={styles.withdrawableLeft}>
          <AppIcon name="withdraw" size={IconSize.sm} color="textSecondary" decorative />
          <Text style={[styles.withdrawableLabel, { color: colors.textSecondary }]}>
            {t('money.walletBreakdown.withdrawable')}
          </Text>
        </View>
        <CoOwnNumericText
          value={withdrawable}
          unit="1ZE"
          size="price"
          align="right"
        />
      </View>
    </View>
  );
}

/** A balance row — label on left, value on right, optional caption. */
function BalanceRow({
  label,
  value,
  caption,
  colors,
  emphasis,
}: {
  label: string;
  value: number;
  caption?: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  emphasis?: boolean;
}) {
  const { t } = useAppTranslation('coOwn');

  return (
    <View
      style={styles.balanceRow}
      accessibilityRole="text"
      accessibilityLabel={caption
        ? t('money.walletBreakdown.balanceRowA11yWithCaption', { label, value, caption })
        : t('money.walletBreakdown.balanceRowA11y', { label, value })}
    >
      <View style={styles.balanceLabelCol}>
        <Text
          style={[
            styles.balanceLabel,
            { color: emphasis ? colors.textPrimary : colors.textSecondary },
            emphasis && { fontFamily: TypographyV2.bodyStrong.fontFamily },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {caption && (
          <Text style={[styles.balanceCaption, { color: colors.textMuted }]} numberOfLines={1}>
            {caption}
          </Text>
        )}
      </View>
      <CoOwnNumericText
        value={value}
        unit="1ZE"
        size={emphasis ? 'price' : 'price'}
        align="right"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Space.md,
  },
  heroCard: {
    padding: Space.md,
    gap: Space.xs,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyeToggle: {
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    marginRight: -Space.xs,
  },
  heroMasked: {
    fontSize: TypographyV2.display.size,
    lineHeight: TypographyV2.display.lineHeight,
    fontFamily: TypographyV2.display.fontFamily,
  },
  heroLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  localFiatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
  },
  localFiatText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  sectionCard: {
    paddingTop: Space.md,
    gap: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  safeguardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  safeguardChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  pendingNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontStyle: 'italic',
  },
  emptyClaimText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    paddingVertical: Space.sm,
  },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.xxs,
  },
  balanceLabelCol: {
    flex: 1,
    gap: Space.xxs,
  },
  balanceLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  balanceCaption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
  },
  totalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  withdrawableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
  },
  withdrawableLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  withdrawableLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});

export default CoOwnWalletBreakdown;
