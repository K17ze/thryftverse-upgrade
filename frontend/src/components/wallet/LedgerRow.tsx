import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatRelativeTime } from '../../utils/dateFormat';
import { formatCoOwnIze, type CurrencyDisplayMode } from '../../utils/currency';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import {
  getLedgerKindMeta,
  isSupportedLedgerCurrency,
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
  // and must never reach a major-unit formatter. Sign is explicit: debits
  // render "−£x" — Math.abs() on the value alone would hide the direction.
  const sign = isPositive ? '+' : '−';
  // 1ZE amounts go through the shared currency formatter — reader-locale
  // grouping at the ledger's 3-decimal precision — not a bare toFixed,
  // which writes dot-decimal ungrouped for every reader.
  const amountText = item.asset === '1ZE'
    ? `${sign}${formatCoOwnIze(Math.abs(item.amountDisplay), 3)}`
    : `${sign}${formatFromFiat(Math.abs(item.amountDisplay), isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP', { displayMode: 'fiat' })}`;
  const balanceText = formatLedgerBalance(item, formatFromFiat);

  // Direction-aware icon color: inflows use success, outflows use
  // textSecondary, neutral trades use brand.
  const iconColor = isPositive
    ? colors.successText
    : kindInfo.direction === 'neutral' ? colors.brand : colors.textSecondary;
  const amountColor = isPositive ? colors.successText : colors.textPrimary;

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

function formatLedgerBalance(
  item: WalletLedgerItem,
  formatFiat: (amount: number, currency: SupportedCurrencyCode, options?: { displayMode?: CurrencyDisplayMode }) => string
): string {
  if (!Number.isFinite(item.balanceAfterDisplay)) return '—';
  // Same formatter as the amount column — a negative balance keeps its
  // sign through formatCoOwnIze's own minus handling.
  if (item.asset === '1ZE') return formatCoOwnIze(item.balanceAfterDisplay, 3);
  return formatFiat(
    item.balanceAfterDisplay,
    isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP',
    { displayMode: 'fiat' });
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
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.smPlus,
      gap: Space.smPlus,
      minHeight: Control.row },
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
    // Amounts use priceList with tabular-nums — financial numerics
    amount: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      letterSpacing: TypographyV2.priceList.letterSpacing,
      fontVariant: ['tabular-nums'],
      textAlign: 'right' },
    balance: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
      textAlign: 'right' },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: Space.md,
      paddingTop: Space.lg,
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
      fontVariant: ['tabular-nums'],
      color: colors.textSecondary } });
}
