/**
 * CoOwnDistributionCalendar — upcoming + recent distribution dates in a
 * compact vertical timeline (§01 §4 Distributions).
 *
 * Flat on canvas, no card chrome. Date on the left, amount on the right,
 * status badge inline. Scheduled entries project the user's personal
 * payout from `userUnits × perUnitGbp`; settled entries show the actual
 * per-unit amount that was paid.
 *
 * Anti-AI: one stroke grammar (hairline separators), one type scale,
 * tabular numerals for all money, neutral palette with status colour
 * used only where it carries information.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { formatBusinessDate } from '../../utils/dateFormat';
import { formatFiatAmount } from '../../utils/currency';

export interface CoOwnDistributionCalendarEntry {
  id: string;
  /** ISO date — the primary timeline date (payable or announcement). */
  date: string;
  perUnitGbp: number;
  totalPoolGbp: number;
  /** The canonical ledger statuses the calendar can state. `reinvest_failed`
   *  and `retained_cash` are terminal dead-lettered rows: the cash was declared
   *  but never paid as a distribution (a failed reinvestment leg, or a skipped
   *  leg retained as cash). They join the union so the badge says the true word
   *  instead of folding into 'pending', which implied payment was forthcoming. */
  status: 'scheduled' | 'pending' | 'settled' | 'reversed' | 'reinvest_failed' | 'retained_cash';
  /** ISO record date — ownership snapshot for eligibility. Rendered only
   * when the backend supplies it (CoOwnDistribution.recordDate). */
  recordDate?: string | null;
  /** ISO ex-date — first date new buyers are no longer entitled to this
   * distribution. Rendered only when supplied (CoOwnDistribution.exDate). */
  exDate?: string | null;
  /** ISO payable date — actual or projected payment date. Rendered only
   * when supplied (CoOwnDistribution.projectedPayableDate / settledAt). */
  payableDate?: string | null;
}

export interface CoOwnDistributionCalendarProps {
  entries: CoOwnDistributionCalendarEntry[];
  /** User's unit count for projecting personal payout. */
  userUnits?: number;
  /** Max entries to show (default 6). */
  maxEntries?: number;
}

type StatusKey = CoOwnDistributionCalendarEntry['status'];

/* The two terminal statuses carry the canonical words the distribution vocabulary
 * already ships (distributions.statuses.reinvestFailed / retainedCash — the same
 * words the ledger rows and the ownership chip render through the catalogue keys).
 * Tones mirror the ledger's own palette: a failed reinvestment leg is painted as a
 * failure (dangerText), a retained-cash skip is a neutral terminal fact
 * (textSecondary) — money owed but not credited, neither celebrated nor late. */
const STATUS_CONFIG: Record<StatusKey, { label: string; tone: 'muted' | 'warning' | 'success' | 'danger' }> = {
  scheduled: { label: 'Scheduled', tone: 'muted' },
  pending: { label: 'Pending', tone: 'warning' },
  settled: { label: 'Settled', tone: 'success' },
  reversed: { label: 'Reversed', tone: 'danger' },
  reinvest_failed: { label: 'Reinvest failed', tone: 'danger' },
  retained_cash: { label: 'Retained as cash', tone: 'muted' },
};

/* Distribution money — what a holder is paid, and what the pool paid out — is written by
 * `utils/currency.ts`'s `formatFiatAmount`, the one place in this app that takes a currency's symbol,
 * locale and decimals from `CURRENCIES`. The local formatter this component used before put the pound
 * sign in a template literal in front of a number format with the locale named directly in it, so it could
 * not produce the shape sterling actually uses for money that is going back: a reversed distribution read
 * as `£-42.00`. Depop's
 * shipped formatter handles exactly that case deliberately - `com.depop.ymf.a` reads
 * `decimalFormat.getNegativePrefix()` and sets it to `getMinusSign() + currency.getSymbol()` with an empty
 * negative suffix (evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6) - and the
 * `reversed` status in this very component's own status table is money going back. The dates on this
 * surface stay civil calendar dates, exactly as the note below says; only the money moved. */
function formatDistributionMoney(value: number): string {
  return formatFiatAmount(value, 'GBP');
}

// Business-date contract: distribution record/ex/payable dates (and the
// row's primary `date`) are civil calendar dates, not instants — the
// backend sends UTC-midnight ISO values and "15 September" must render as
// 15 September on every device timezone. formatBusinessDate renders the
// UTC calendar date; a device-local toLocaleDateString here would show the
// previous day for users behind UTC.
function formatDate(iso: string): string {
  const formatted = formatBusinessDate(iso, 'en-GB');
  return formatted || iso;
}

function statusColor(colors: ReturnType<typeof useAppTheme>['colors'], tone: 'muted' | 'warning' | 'success' | 'danger'): string {
  switch (tone) {
    case 'warning':
      return colors.warningText;
    case 'success':
      return colors.successText;
    case 'danger':
      return colors.dangerText;
    default:
      return colors.textMuted;
  }
}

function statusBg(colors: ReturnType<typeof useAppTheme>['colors'], tone: 'muted' | 'warning' | 'success' | 'danger'): string {
  switch (tone) {
    case 'warning':
      return colors.warningSubtle;
    case 'success':
      return colors.successSubtle;
    case 'danger':
      return colors.dangerSubtle;
    default:
      return colors.surfaceAlt;
  }
}

export function CoOwnDistributionCalendar({
  entries,
  userUnits,
  maxEntries = 6,
}: CoOwnDistributionCalendarProps) {
  const { colors } = useAppTheme();
  const visible = entries.slice(0, maxEntries);

  if (visible.length === 0) {
    return (
      <View style={styles.root}>
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>
          No distributions scheduled.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {visible.map((entry, i) => {
        const cfg = STATUS_CONFIG[entry.status];
        const sColor = statusColor(colors, cfg.tone);
        const sBg = statusBg(colors, cfg.tone);
        const isLast = i === visible.length - 1;

        // Personal payout projection — only meaningful when the user holds units.
        const showProjection = entry.status === 'scheduled' && userUnits != null && userUnits > 0;
        const projectedGbp = showProjection ? entry.perUnitGbp * userUnits : null;

        // Settled entries disclose the actual per-unit amount paid.
        const showActualPerUnit = entry.status === 'settled';

        // Record / ex / payable disclosures — each rendered only when the
        // payload carries it; never fabricated.
        const dateDetailParts = [
          entry.recordDate ? `Record date ${formatDate(entry.recordDate)}` : null,
          entry.exDate ? `Ex date ${formatDate(entry.exDate)}` : null,
          entry.payableDate ? `Payable ${formatDate(entry.payableDate)}` : null,
        ].filter((part): part is string => part != null);

        const a11yParts = [
          formatDate(entry.date),
          `${formatDistributionMoney(entry.perUnitGbp)} per unit`,
          `pool ${formatDistributionMoney(entry.totalPoolGbp)}`,
          cfg.label,
          projectedGbp != null ? `you ${formatDistributionMoney(projectedGbp)}` : '',
          ...dateDetailParts,
        ].filter(Boolean);

        return (
          <View
            key={entry.id}
            style={[styles.row, !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
            accessibilityLabel={a11yParts.join(', ')}
            accessibilityRole="text"
          >
            <View style={styles.dateCol}>
              <Text style={[styles.dateText, { color: colors.textPrimary }]} numberOfLines={1}>
                {formatDate(entry.date)}
              </Text>
              <View style={[styles.badge, { backgroundColor: sBg }]}>
                <Text style={[styles.badgeText, { color: sColor }]} numberOfLines={1}>
                  {cfg.label}
                </Text>
              </View>
              {dateDetailParts.map((part) => (
                <Text
                  key={part}
                  style={[styles.dateMeta, { color: colors.textMuted }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                >
                  {part}
                </Text>
              ))}
            </View>

            <View style={styles.amountCol}>
              <Text style={[styles.perUnit, { color: colors.textPrimary }]} numberOfLines={1}>
                {formatDistributionMoney(entry.perUnitGbp)}
                <Text style={[styles.perUnitSuffix, { color: colors.textMuted }]}> /unit</Text>
              </Text>
              {showProjection && projectedGbp != null && (
                <Text style={[styles.projection, { color: colors.coownUp }]} numberOfLines={1}>
                  You: ~{formatDistributionMoney(projectedGbp)}
                </Text>
              )}
              {showActualPerUnit && (
                <Text style={[styles.projection, { color: colors.textMuted }]} numberOfLines={1}>
                  Pool {formatDistributionMoney(entry.totalPoolGbp)}
                </Text>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: Space.sm,
  },
  emptyText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    paddingVertical: Space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
  },
  dateCol: {
    flex: 1,
    gap: Space.xs,
  },
  dateText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
  },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  dateMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: Space.xs,
  },
  perUnit: {
    fontSize: TypographyV2.numericMeta.size,
    lineHeight: TypographyV2.numericMeta.lineHeight,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    letterSpacing: TypographyV2.numericMeta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  perUnitSuffix: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  projection: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
});

export default CoOwnDistributionCalendar;
