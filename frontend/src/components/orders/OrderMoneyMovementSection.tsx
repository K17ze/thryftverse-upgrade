import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { formatShortDate } from '../../utils/dateFormat';
import type { OrderLedgerEntry } from '../../services/commerceApi';
import {
  getOrderLedgerLineLabel,
  resolveOrderLedgerAmountTone,
  selectViewerLedgerEntries,
} from './orderMoneyMovement';

interface Props {
  /** The order's ledger projection (GET /orders/:orderId/ledger). `null` —
   *  a gated or failed read — renders nothing; the screen gates the mount
   *  through orderMoneyMovementVisible and this guard keeps the component
   *  honest if it is ever mounted directly. */
  entries: OrderLedgerEntry[] | null;
  /** The reader whose own legs are itemized (their buyer/seller accounts). */
  viewerId: string | null | undefined;
  /** True while the order still awaits payment ('created') — the one state
   *  where an empty projection restates what the hold notice already says. */
  awaitingPayment: boolean;
}

/**
 * OrderMoneyMovementSection — the order's posted money movement, itemized
 * for the reader (a buyer: their charge and any refund; a seller: the
 * release and any recovery). Flat canvas section in the grammar of the
 * TransactionBreakdown above it — hairline separators owned by the screen,
 * one uppercase meta label, no card, no badges.
 *
 * The amount discipline is the wallet ledger's: an explicit sign (a debit
 * renders "−£x" — Math.abs on the value alone would hide the direction),
 * tabular figures, and the tone from the one gate (resolveOrderLedgerAmountTone
 * → resolveLedgerAmountTone), never from the sign alone. The order legs
 * carry no running balance, so no balance line is rendered — an invented
 * one would be a fabricated figure.
 */
export function OrderMoneyMovementSection({ entries, viewerId, awaitingPayment }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const { t: commerceT } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const themed = useMemo(() => ({
    sectionLabel: { color: colors.textMuted },
    emptyLine: { color: colors.textMuted },
    rowDivider: { backgroundColor: colors.border },
  }), [colors]);

  const rows = useMemo(
    () => (entries ? selectViewerLedgerEntries(entries, viewerId) : []),
    [entries, viewerId],
  );

  // Nothing readable, or nothing of the reader's on an unpaid order: the
  // section is absent (see orderMoneyMovementVisible for the full rule).
  if (!entries) return null;
  if (rows.length === 0 && awaitingPayment) return null;

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionLabel, themed.sectionLabel]}>{t('detail.moneyMovementTitle')}</Text>
      {rows.length === 0 ? (
        // The projection answered with nothing at all. Say exactly that —
        // never a £0.00 total, which would read as a settled zero.
        <Text style={[styles.emptyLine, themed.emptyLine]}>{t('detail.moneyMovementEmpty')}</Text>
      ) : (
        rows.map((entry, index) => (
          <React.Fragment key={entry.id}>
            {/* Hairline between rows — the quiet structure of the
                breakdown above, as its own element (the screen's convention). */}
            {index > 0 ? <View style={[styles.rowDivider, themed.rowDivider]} /> : null}
            <LedgerLine
              entry={entry}
              formatAmount={(amount) => formatFromFiat(amount, 'GBP', { displayMode: 'fiat' })}
              directionWord={
                entry.direction === 'credit'
                  ? commerceT('wallet.direction.credit')
                  : commerceT('wallet.direction.debit')
              }
            />
          </React.Fragment>
        ))
      )}
    </View>
  );
}

function LedgerLine({
  entry,
  formatAmount,
  directionWord,
}: {
  entry: OrderLedgerEntry;
  formatAmount: (amount: number) => string;
  directionWord: string;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const lineThemed = useMemo(() => ({
    label: { color: colors.textPrimary },
    date: { color: colors.textMuted },
  }), [colors]);

  const label = getOrderLedgerLineLabel(entry.lineType);
  const isCredit = entry.direction === 'credit';
  // The sign is explicit: a debit renders "−£x" — the tone alone is never
  // the direction (AGENTS.md §18).
  const amountText = `${isCredit ? '+' : '−'}${formatAmount(Math.abs(entry.amountGbp))}`;
  const amountColor = colors[resolveOrderLedgerAmountTone(entry.direction)];
  // A money row is a record the reader quotes back — the date is part of it.
  // A timestamp the app could not read gets no date line, never an invented
  // one (the wallet ledger's undated-row rule).
  const dateLabel = formatShortDate(entry.createdAt);

  // The spoken grammar is the wallet ledger row's: direction in words, the
  // signed amount as written, then the date.
  const accessibilityLabel = t('detail.moneyMovementRowA11y', {
    label,
    direction: directionWord,
    amount: amountText,
    date: dateLabel,
  });

  return (
    <View
      style={styles.row}
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.rowContent}>
        <Text style={[styles.rowLabel, lineThemed.label]} numberOfLines={1} ellipsizeMode="tail">{label}</Text>
        {dateLabel ? <Text style={[styles.rowDate, lineThemed.date]}>{dateLabel}</Text> : null}
      </View>
      {/* The amount is the row's money — financial ceiling; tabular figures,
          it wraps at large text rather than truncating. */}
      <Text style={[styles.rowAmount, { color: amountColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
        {amountText}
      </Text>
    </View>
  );
}

// Static sheet holds non-colour properties only; every ink arrives through
// the themed proxies above (the screen's own convention).
const styles = StyleSheet.create({
  section: {
    paddingVertical: Space.sm,
  },
  // Same label role as TransactionBreakdown's — one type scale per viewport.
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.sm,
  },
  emptyLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.xsSm,
  },
  // Hairline between rows — its own element, as TransactionBreakdown's
  // divider is; a row must never carry the hairline as its own height.
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.xxs,
  },
  rowContent: {
    flex: 1,
    gap: Space.xxsXs,
  },
  rowLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  rowDate: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  rowAmount: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});