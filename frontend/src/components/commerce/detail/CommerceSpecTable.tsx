import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space } from '../../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';

/**
 * Two-column item-specifics table — the eBay `vi_pages_labels_values_table`
 * grammar decoded from com.ebay.mobile base.apk (oct13-rea):
 *
 *   - One row per fact: label start-aligned in a ~65% column, value
 *     end-aligned in the remaining ~35% (layout_constraintWidth_percent
 *     0.65 / 0.35). Labels are the longer copy in eBay's data model —
 *     "Country/Region of Manufacture" — so the label column owns the
 *     wider track and values wrap inside their own.
 *   - Hairline separators between rows — the table reads as one ruled
 *     list on the flat page canvas, never per-row cards.
 *   - Flat: no surface, no radius — the section header above owns the
 *     grouping; the hairlines own the rows.
 *
 * Truthful UI: callers pass resolved label/value pairs only — a missing
 * fact is an absent row, never a fabricated "—".
 */
export interface CommerceSpecRowProps {
  label: string;
  value: string;
  /** Draw the hairline that rules this row off from the fact above. */
  separated?: boolean;
}

export interface CommerceSpecRowItem extends CommerceSpecRowProps {
  /** Stable identity for the row (evidence key, contract field name). */
  key: string;
}

export interface CommerceSpecTableProps {
  items: CommerceSpecRowItem[];
}

/**
 * A single spec row — exported for one-off facts (e.g. the auction
 * condition row) so they share the table grammar without owning a
 * whole table.
 */
export function CommerceSpecRow({
  label,
  value,
  separated = false,
}: CommerceSpecRowProps) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.row,
        separated && styles.rowSeparated,
        separated && { borderTopColor: colors.borderSubtle },
      ]}
    >
      <Text
        style={[styles.label, { color: colors.textSecondary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {label}
      </Text>
      <Text
        style={[styles.value, { color: colors.textPrimary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {value}
      </Text>
    </View>
  );
}

export function CommerceSpecTable({ items }: CommerceSpecTableProps) {
  if (items.length === 0) return null;
  return (
    <View style={styles.table}>
      {items.map((item, index) => (
        <CommerceSpecRow
          key={item.key}
          label={item.label}
          value={item.value}
          separated={index > 0}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  table: {},
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingVertical: Space.sm - 2,
  },
  // eBay divider_height = 1dp between spec rows.
  rowSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Label column ~65% (eBay constraintWidth_percent 0.65), start-aligned.
  label: {
    flex: 13,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  // Value column ~35% (0.35), end-aligned, wraps inside its own track.
  value: {
    flex: 7,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
