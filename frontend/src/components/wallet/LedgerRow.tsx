import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { DENSITY_CONFIGS } from '../../theme/density';
import { TypographyV2, MAX_FONT_SCALE, TABULAR_NUMERAL_FRAGMENT } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatRelativeTime } from '../../utils/dateFormat';
import { formatCoOwnIze, formatDelta } from '../../utils/currency';
import {
  formatLedgerBalanceText,
  getLedgerKindMeta,
  isSupportedLedgerCurrency,
  resolveLedgerAmountTone,
  resolveLedgerSettlement } from './ledgerViewModels';
import type { WalletLedgerItem } from '../../services/walletApi';

// One ledger row — direction icon, label + relative time, signed amount
// with the running balance beneath ("—" when the payload carries no
// settled balance). Pass onPress to make the row inspectable: it becomes
// a button whose label names direction + amount + label — the same
// grammar WalletTransactionHistory announces — and the embedder opens
// WalletLedgerDetailSheet. Exported so the wallet preview renders the
// exact same row grammar as the full list (web LedgerList parity).

export function LedgerRow({ item, onPress }: { item: WalletLedgerItem; onPress?: (item: WalletLedgerItem) => void }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('commerce');

  const kindInfo = getLedgerKindMeta(item.kind);
  // Settlement state of the withdrawal this row belongs to — rendered only
  // when the backend states one (resolveLedgerSettlement is the fail-closed
  // gate: null status, no chip). The chip is flat tinted text, not a pill:
  // the row already carries a status disc, and a second contained surface
  // per row is chrome, not signal.
  const settlement = resolveLedgerSettlement(item.settlementStatus);
  const settlementLabel = settlement
    ? t(`wallet.txDetail.status.${settlement.status}`)
    : null;
  const isPositive = item.amount > 0;
  // amountDisplay is already major-unit for FIAT — `amount` is minor units
  // and must never reach a major-unit formatter. The signed delta goes through
  // the shared grammar (utils/currency formatDelta): sign outside the digits,
  // true minus, zero unsigned — the hand-rolled sign ternary this replaced drew
  // "−£0.00" for a zero row. 1ZE amounts keep the shared currency formatter —
  // reader-locale grouping at the ledger's 3-decimal precision — not a bare
  // toFixed, which writes dot-decimal ungrouped for every reader.
  const amountText = formatDelta(
    item.amountDisplay,
    (magnitude) => item.asset === '1ZE'
      ? formatCoOwnIze(magnitude, 3)
      : formatFromFiat(magnitude, isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP', { displayMode: 'fiat' }),
  );
  const balanceText = formatLedgerBalanceText(item, formatFromFiat);

  // Direction-aware icon color: inflows use success, outflows use
  // textSecondary, neutral trades use brand.
  const iconColor = isPositive
    ? colors.successText
    : kindInfo.direction === 'neutral' ? colors.brand : colors.textSecondary;
  // The amount column takes its tone from the same fail-closed settlement
  // gate as the chip: pending money recedes, failed alarms, canceled goes
  // quiet — only a settled row wears the direction tone (reconciling-ledger
  // grammar; see resolveLedgerAmountTone for the REA grounding).
  const amountColor = colors[resolveLedgerAmountTone(settlement, isPositive ? 'successText' : 'textPrimary')];

  // Same spoken grammar as WalletTransactionHistory's row: the reader
  // hears the direction in words, not just the glyph.
  const directionWord = isPositive ? t('wallet.direction.credit') : t('wallet.direction.debit');
  const timeText = formatRelativeTime(item.createdAt);

  const content = (
    <>
      {/* Direction/category status disc — the shared status-chip grammar
          (tinted disc + contrast glyph), same as notification rows and the
          transaction-history list. */}
      <StatusIconChip icon={kindInfo.icon} accentColor={iconColor} size="sm" />
      <View style={styles.content}>
        <View style={styles.labelRow}>
          <Text style={styles.label} numberOfLines={1} ellipsizeMode="tail">{kindInfo.label}</Text>
          {settlement && settlementLabel ? (
            <Text
              style={[styles.settlementChip, { color: colors[settlement.tone] }]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {settlementLabel}
            </Text>
          ) : null}
        </View>
        <Text style={styles.time}>{timeText}</Text>
      </View>
      <View style={styles.amountColumn}>
        <Text style={[styles.amount, { color: amountColor }]}>{amountText}</Text>
        <Text style={styles.balance}>{balanceText}</Text>
      </View>
    </>
  );

  if (onPress) {
    return (
      <Pressable
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={withSettlement(
          t('wallet.history.rowA11y', {
            label: kindInfo.label,
            direction: directionWord,
            amount: amountText,
            time: timeText }),
          settlementLabel)}
        onPress={() => onPress(item)}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View
      style={styles.row}
      accessibilityRole="text"
      accessibilityLabel={withSettlement(
        `${kindInfo.label}, ${directionWord} ${amountText}, ${t('wallet.txDetail.balanceAfter')} ${balanceText}, ${timeText}`,
        settlementLabel)}
    >
      {content}
    </View>
  );
}

/** The spoken row must carry the settlement state the chip shows — a chip
 *  announced only by colour or glyph is not state (AGENTS.md §18). */
function withSettlement(base: string, settlementLabel: string | null): string {
  return settlementLabel ? `${base}, ${settlementLabel}` : base;
}

/** Sticky month rail — month label left, signed month net right. */
export function LedgerMonthHeader({ title, netText }: { title: string; netText: string }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // A band the reader cannot name is still a band of rows (a row whose clock the
  // app could not read is still money). It gets no invented heading — the net is
  // the only thing there that is actually known.
  if (!title && !netText) return null;
  return (
    <View style={styles.monthHeader}>
      {title ? <Text style={styles.monthTitle}>{title}</Text> : <View />}
      {netText ? (
        <Text
          style={styles.monthNet}
          accessibilityLabel={`Month net ${netText.replace('−', 'minus ')}`}
        >
          {netText}
        </Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  // The money lists' density posture (wave 94): the row geometry comes from
  // the same compact config the Activity list reads, so one ledger has one
  // row grammar. This row read Control.row (48) — a control height, not a
  // dense-value row height — which sat below the Design.md C2 52–64pt band
  // the Activity list's rows already honor; the posture's rowHeight (56)
  // puts both list paths in the band, at one height.
  const compact = DENSITY_CONFIGS.compact;
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: compact.rowVerticalPadding,
      gap: Space.smPlus,
      minHeight: compact.rowHeight },
    content: {
      flex: 1,
      gap: Space.xxs },
    // Label + optional settlement chip share one line: the chip yields to
    // the label's truncation, never the reverse.
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      minWidth: 0 },
    // Flat tinted meta text — the state word is the signal; a container
    // would be a second surface per row (AGENTS.md §4 surface budget).
    settlementChip: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      flexShrink: 0 },
    label: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textPrimary,
      // The settlement chip is fixed; the label yields first.
      flexShrink: 1,
      minWidth: 0 },
    time: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted },
    amountColumn: {
      alignItems: 'flex-end',
      gap: Space.xxs },
    // Amounts use priceList with the shared tabular fragment — financial numerics
    amount: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      letterSpacing: TypographyV2.priceList.letterSpacing,
      ...TABULAR_NUMERAL_FRAGMENT,
      textAlign: 'right' },
    balance: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      ...TABULAR_NUMERAL_FRAGMENT,
      color: colors.textMuted,
      textAlign: 'right' },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: Space.md,
      // The month band opens at the posture's section gap — the same
      // compact tightening the Activity list's day bands take.
      paddingTop: compact.sectionGap,
      paddingBottom: Space.xsSm,
      backgroundColor: colors.background },
    monthTitle: {
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing },
    monthNet: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      ...TABULAR_NUMERAL_FRAGMENT,
      color: colors.textSecondary } });
}
