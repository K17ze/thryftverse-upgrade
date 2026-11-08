import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space, Typography } from '../../../theme/designTokens';
import {
  TypographyV2,
  numericNumericMetaStyle,
  numericPriceHeroStyle,
  numericPriceListStyle,
} from '../../../theme/typography.v2';

/**
 * Which numeric role the value line takes.
 *
 * - `money`  — a currency amount: `priceList` 20/28/700, tabular.
 * - `metric` — a non-currency fact (date, name, count, percentage): the dense
 *   `numericMeta` 13/16/600 the row has always used for metrics.
 * - `total`  — the dominant number of a breakdown: `priceHero` 28/30/700.
 */
export type CommerceDetailMetricValueRole = 'money' | 'metric' | 'total';

/**
 * The app's own signal that a string is a currency value: every formatter that
 * produces one writes the symbol (or the `1ze` unit) into the string —
 * `formatFromFiat` prefixes `meta.symbol` (`utils/currency.ts:349`) and
 * `formatCoOwnIze` suffixes `IZE_SYMBOL` (`:234`). Reading that back lets a
 * currency row reach the price role without every call site opting in, and a
 * date, a status word, a count or a percentage never matches.
 *
 * The limit is stated rather than hidden: a formatter that emitted an ISO code
 * with no symbol would read as `metric`. Such a caller passes
 * `valueRole="money"` explicitly.
 */
const CURRENCY_VALUE = /[£$€¥₹₩₽₺₪₫₴₦₱฿]|\b1ze\b/;

/** True when `value` carries a currency symbol or the `1ze` unit. */
function isCurrencyValue(value: string | undefined): boolean {
  return value !== undefined && CURRENCY_VALUE.test(value);
}

/**
 * Compact metric row — a label/value pair laid out for tabular numerals.
 *
 * Used for secondary facts (NAV/unit, next distribution, holder count,
 * bid count, shipping speed). Not for the dominant transaction value —
 * that lives in the transaction surface.
 *
 * Per spec 02: missing values use muted copy, not a display-size em
 * dash. Pass `value="Not available"` (or similar) for unavailable
 * facts; pass `muted` to render the value in the muted text colour.
 */
export interface CommerceDetailMetricRowProps {
  label: string;
  value?: string;
  /** When true, the value renders in the muted text colour (used for
   * unavailable facts). */
  muted?: boolean;
  /** Optional explicit value colour override (e.g. financial direction
   * tokens coownUp/coownDown). Takes precedence over `muted`. */
  valueColor?: string;
  /** Which numeric role the value takes. Defaults by what the value is:
   * currency (`priceList` 20/28/700, tabular) unless `emphasis`/`large`
   * select otherwise, and `numericMeta` (13/16/600, tabular) for every
   * non-currency metric. `total` uses `priceHero` (28/30/700). */
  valueRole?: CommerceDetailMetricValueRole;
  /** Optional trailing glyph (e.g. info icon). */
  trailing?: React.ReactNode;
  /** Optional sub-label under the value (e.g. "per unit"). */
  subLabel?: string;
  /** When true, the row reads as a summary total: the value uses
   * `Type.priceList` and the label is emphasized. Per Design.md
   * checkout summary spec: "Type.priceList for line items,
   * Type.priceHero for total, right-aligned, tabular alignment for
   * numbers." Used for the estimated-total row in cost breakdowns. */
  emphasis?: boolean;
  /** When true alongside `emphasis`, the value uses `Type.priceLarge`
   * (28px / TypographyV2.priceHero) instead of `Type.priceList` (20px).
   * Per Design.md: checkout totals are the dominant number and must
   * use the larger price scale. */
  large?: boolean;
  /** When true, a hairline separator is drawn above the row. Used to
   * detach a summary total from the line items above it. */
  separated?: boolean;
}

export function CommerceDetailMetricRow({
  label,
  value,
  muted = false,
  valueColor,
  valueRole,
  trailing,
  subLabel,
  emphasis = false,
  large = false,
  separated = false }: CommerceDetailMetricRowProps) {
  const { colors } = useAppTheme();

  // An explicit role wins; then the legacy `emphasis`/`large` pair, which
  // already meant "this is the summary total"; then what the value actually is.
  const resolvedValueRole: CommerceDetailMetricValueRole =
    valueRole ?? (emphasis ? (large ? 'total' : 'money') : isCurrencyValue(value) ? 'money' : 'metric');
  const valueStyle =
    resolvedValueRole === 'total'
      ? styles.valueTotal
      : resolvedValueRole === 'money'
        ? styles.valueMoney
        : styles.value;

  return (
    <View
      style={[
        styles.row,
        separated && [styles.rowSeparated, { borderTopColor: colors.borderSubtle }],
      ]}
    >
      <Text
        style={[
          styles.label,
          emphasis && styles.labelEmphasis,
          { color: emphasis ? colors.textPrimary : colors.textSecondary },
        ]}
        numberOfLines={2}
      >
        {label}
      </Text>
      <View style={styles.valueCluster}>
        {value ? (
          <Text
            style={[
              valueStyle,
              { color: valueColor ?? (muted ? colors.textMuted : colors.textPrimary) },
            ]}
            numberOfLines={2}
          >
            {value}
          </Text>
        ) : null}
        {subLabel ? (
          <Text style={[styles.subLabel, { color: colors.textMuted }]} numberOfLines={1}>
            {subLabel}
          </Text>
        ) : null}
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm,
    minHeight: Control.row },
  // Hairline detaching a summary total from the line items above it.
  // Per Design.md stroke grammar: separators are hairline.
  rowSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Space.xs,
    paddingTop: Space.smMd },
  label: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    flex: 1,
    flexShrink: 1 },
  labelEmphasis: {
    fontFamily: Typography.family.semibold },
  valueCluster: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    maxWidth: '56%',
    flexShrink: 1,
    justifyContent: 'flex-end' },
  // Non-currency metrics keep `numericMeta` (13/16/600): tabular figures,
  // right-aligned so comparable values keep a stable column.
  value: {
    ...numericNumericMetaStyle,
    flexShrink: 1,
    textAlign: 'right' },
  // Currency values take the price role — eBay's price band is 20/28/w700 with
  // tabular figures (typography.md CO-2, ebay.md CO-3). This is the default for
  // a money value; the old 13/16 line was the "price line too small" defect.
  valueMoney: {
    ...numericPriceListStyle,
    flexShrink: 1,
    textAlign: 'right' },
  // The dominant number of a breakdown: the hero price scale.
  valueTotal: {
    ...numericPriceHeroStyle,
    flexShrink: 1,
    textAlign: 'right' },
  subLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily } });
