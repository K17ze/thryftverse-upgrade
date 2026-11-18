import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  etaWindow: string;
  estimatedDeliveryLabel: string | null;
  serviceName: string | null;
}

// Shown to buyers when the order is in transit with an ETA window.
// The ETA disappears when stale (past) so the buyer is never shown a false
// delivery promise. The stale tracking warning covers the overdue case.
export function EtaBanner({ etaWindow, estimatedDeliveryLabel, serviceName }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');

  const themed = useMemo(() => ({
    etaBanner: { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder },
    etaLabel: { color: colors.textMuted },
    etaValue: { color: colors.textPrimary },
    etaService: { color: colors.textSecondary } }), [colors]);

  return (
    <View style={[styles.etaBanner, themed.etaBanner]}>
      {/* In-transit status disc — the shared chip; replaces a 28pt ring-less
          wrap that declared disc geometry but never painted it. */}
      <StatusIconChip icon="car-outline" accentColor={colors.brand} size="sm" />
      <View style={styles.etaContent}>
        <Text style={[styles.etaLabel, themed.etaLabel]}>{t('eta.label')}</Text>
        <Text style={[styles.etaValue, themed.etaValue]}>
          {estimatedDeliveryLabel ? t('eta.byDate', { date: estimatedDeliveryLabel }) : etaWindow}
        </Text>
        {serviceName ? (
          <Text style={[styles.etaService, themed.etaService]}>{serviceName}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  etaBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth },
  etaContent: {
    flex: 1,
    gap: Space.xxs },
  etaLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    opacity: 0.6 },
  etaValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  etaService: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    opacity: 0.5 } });
