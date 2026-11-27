/**
 * CoOwnFeeSchedule — the fee stack for a Co-Own asset (§01 §4 Fees).
 *
 * Flat on canvas, no card chrome. One row per fee: label left, rate or
 * fixed amount right, description below in muted text. Hairline
 * separators between rows. Tabular numerals for all numbers.
 *
 * Anti-AI: one stroke grammar (hairlines), one type scale, neutral
 * palette. When no fees are disclosed the surface says so plainly
 * rather than hiding the section.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { formatFeeTableAmount } from './assetFeeDisclosure';

export interface CoOwnFeeScheduleEntry {
  /** e.g. "Management fee". */
  label: string;
  /** The rate in the unit the fee contract states it in: 1.5 means 1.5%, 20 means 20%. That is the unit
   *  coOwn_assets.*_fee_pct stores and the asset API returns (migration 279: "Stored as percentages
   *  (NUMERIC(6,3)) so 1.5% = 1.500"), so a caller holding an asset contract must not multiply it again. */
  ratePct?: number | null;
  /** Fixed amount in GBP. */
  fixedGbp?: number | null;
  /** e.g. "Paid in shares annually". */
  description?: string;
  isRecurring?: boolean;
}

export interface CoOwnFeeScheduleProps {
  fees: CoOwnFeeScheduleEntry[];
  /** Show "No fees disclosed" when empty. */
  isEmpty?: boolean;
}

/* Every number on this surface is written by `components/coown/assetFeeDisclosure.ts`, which is now the
 * one place a Co-Own asset's fees become text. A fixed fee is money, so it goes through
 * `formatFiatAmount`, which reads the symbol, the locale and the decimals out of `CURRENCIES`. A rate is a
 * rate, so it goes through the money module's percent formatter - in the reader's language, at one
 * precision for the whole table.
 *
 * This surface used to do both by hand: a pound sign in a template literal around a number format with the
 * locale named directly in the call, which could only ever produce a positive shape - the symbol always
 * came first, so a negative fee read as `£-150.00`, which is not how sterling writes negative money - and
 * a percentage built with `Number(value.toFixed(2))`, which is dot-decimal and ungrouped whatever language
 * the reader is reading it in, and which drew "2" in one row and "1.37" in the next.
 * Depop's shipped formatter is explicit about that case: `com.depop.ymf.a(BigDecimal, Currency, boolean)`
 * reads `decimalFormat.getNegativePrefix()` and rewrites it as
 * `decimalFormatSymbols.getMinusSign() + currency.getSymbol()` with an empty negative suffix, so a refund
 * reads minus-then-symbol (evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6).
 * `Intl`'s currency style does the same thing, and it is guarded: `formatFiatAmount` falls back to the
 * currency table's own symbol if the runtime cannot produce the format, where the hand-written call had
 * no fallback at all. */

export function CoOwnFeeSchedule({ fees, isEmpty }: CoOwnFeeScheduleProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const showEmpty = isEmpty || fees.length === 0;

  if (showEmpty) {
    return (
      <View style={styles.root}>
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>
          {t('prospectus.fees.noFeesDisclosed')}
        </Text>
        <Text style={[styles.footerText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('prospectus.fees.feesApplyAnyway')}
        </Text>
      </View>
    );
  }

  // One line per fee for the screen reader, in the reader's language. The
  // labels and descriptions are already the prospectus keys the caller built;
  // this only adds the parts the component owns — the amount, and whether the
  // fee repeats.
  const summary = fees
    .map((f) => {
      const amt = formatFeeTableAmount(f);
      const line = [f.label, amt].filter(Boolean).join(' ');
      return f.isRecurring ? `${line}, ${t('prospectus.fees.recurringWord')}` : line;
    })
    .join('; ');

  return (
    <View style={styles.root} accessibilityLabel={t('prospectus.fees.scheduleA11y', { summary })} accessibilityRole="text">
      {fees.map((entry, i) => {
        const amount = formatFeeTableAmount(entry);
        const isLast = i === fees.length - 1;
        return (
          <View
            key={`${entry.label}-${i}`}
            style={[styles.row, !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
          >
            <View style={styles.labelCol}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: colors.textPrimary }]} numberOfLines={1}>
                  {entry.label}
                </Text>
                {entry.isRecurring && (
                  <View style={[styles.recurringBadge, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[styles.recurringText, { color: colors.textMuted }]} numberOfLines={1}>
                      {t('prospectus.fees.recurringBadge')}
                    </Text>
                  </View>
                )}
              </View>
              {entry.description ? (
                <Text style={[styles.description, { color: colors.textMuted }]} numberOfLines={2}>
                  {entry.description}
                </Text>
              ) : null}
            </View>
            {amount != null && (
              <Text style={[styles.amount, { color: colors.textPrimary }]} numberOfLines={1}>
                {amount}
              </Text>
            )}
          </View>
        );
      })}
      {/* Fee honesty footer — fees are owed regardless of outcome. */}
      <Text style={[styles.footerText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {t('prospectus.fees.feesApplyAnyway')}
      </Text>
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
  footerText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    paddingTop: Space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
  },
  labelCol: {
    flex: 1,
    gap: Space.xxs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexWrap: 'wrap',
  },
  label: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  recurringBadge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
  },
  recurringText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  description: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: TypographyV2.caption.fontFamily,
    letterSpacing: TypographyV2.caption.letterSpacing,
  },
  amount: {
    fontSize: TypographyV2.numericMeta.size,
    lineHeight: TypographyV2.numericMeta.lineHeight,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    letterSpacing: TypographyV2.numericMeta.letterSpacing,
    fontVariant: ['tabular-nums'],
    marginTop: Space.xxs,
  },
});

export default CoOwnFeeSchedule;
