import React from 'react';
import { Text, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { InventorySummary } from '../../hooks/inventory/types';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface InventorySummaryRowProps {
  summary: InventorySummary;
  /** Preformatted listed value, e.g. "£1,240.00". */
  valueLabel: string;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}

/** Summary header — flat canvas, hairline separators. */
export function InventorySummaryRow({ summary, valueLabel, colors, styles }: InventorySummaryRowProps) {
  const { t } = useAppTranslation('inventory');
  return (
    <View>
      <View style={styles.summaryRow}>
        <SummaryCell label={t('summary.items')} value={String(summary.total)} colors={colors} styles={styles} />
        <SummaryCell label={t('summary.active')} value={String(summary.active)} colors={colors} styles={styles} accent={colors.successText} />
        <SummaryCell label={t('summary.sold')} value={String(summary.sold)} colors={colors} styles={styles} accent={colors.textMuted} />
        <SummaryCell label={t('summary.paused')} value={String(summary.paused)} colors={colors} styles={styles} accent={colors.warningText} />
        <SummaryCell label={t('summary.value')} value={valueLabel} colors={colors} styles={styles} accent={colors.brand} last />
      </View>
      {/* Truthful partial label: when server totals are unreachable the
          counts above reflect the loaded page window only. */}
      {summary.isPartial ? (
        <Text
          style={[styles.summaryPartialNote, { color: colors.textMuted }]}
          accessibilityLabel={t('summary.partialNote')}
        >
          {t('summary.partialNote')}
        </Text>
      ) : null}
    </View>
  );
}

// ── Summary cell (flat canvas, hairline separators) ──
function SummaryCell({
  label,
  value,
  colors,
  styles,
  accent,
  last }: {
  label: string;
  value: string;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
  accent?: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.summaryCell, !last && { borderRightColor: colors.border }]}>
      <Text style={[styles.summaryValue, { color: accent ?? colors.textPrimary }]}>{value}</Text>
      <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}
