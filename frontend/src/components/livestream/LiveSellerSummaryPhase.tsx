/**
 * LiveSellerSummaryPhase — post-stream summary for the seller: real
 * viewer count, lots sold and total sales collected while live. Every
 * metric is nullable — a null stat means the backend never reported it
 * and the row is omitted rather than rendered as a fabricated zero.
 */

import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipMetricLine } from '../flagship';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSellerStyles } from './liveSellerStyles';

interface LiveSellerSummaryPhaseProps {
  /** Peak viewer count from live.session.ended — null when the backend
   *  never reported one. */
  viewerCount: number | null;
  /** Lots sold — derived from real lot aggregates; null only when no lot
   *  data was ever observed. */
  lotsSold: number | null;
  /** Total sales in minor units — same provenance as lotsSold. */
  totalSalesMinor: number | null;
  onDone: () => void;
  onBack: () => void;
}

export function LiveSellerSummaryPhase({
  viewerCount,
  lotsSold,
  totalSalesMinor,
  onDone,
  onBack }: LiveSellerSummaryPhaseProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const styles = useSellerStyles();
  const { t } = useAppTranslation('liveSeller');

  return (
    <FlagshipScreen
      testID="live-seller-summary"
      header={<FlagshipHeader title={t('summary.title')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.flushContent}
    >
      <View style={styles.summaryWrap}>
        <AppIcon name="check" variant="filled" size={IconSize.display} color="successText" accessible={false} />
        <Text style={[styles.summaryTitle, { color: colors.textPrimary }]} accessibilityRole="header">
          {t('summary.title')}
        </Text>
        <View style={styles.summaryStats}>
          {viewerCount != null ? (
            <FlagshipMetricLine
              label={t('summary.viewers')}
              value={String(viewerCount)}
              separated
            />
          ) : null}
          {lotsSold != null ? (
            <FlagshipMetricLine
              label={t('summary.lotsSold')}
              value={String(lotsSold)}
              separated
            />
          ) : null}
          {totalSalesMinor != null ? (
            <FlagshipMetricLine
              label={t('summary.totalSales')}
              value={formatFromFiat(totalSalesMinor / 100, 'GBP') ?? ''}
              separated
            />
          ) : null}
        </View>
        <AnimatedPressable
          onPress={onDone}
          style={[styles.goLiveBtn, { backgroundColor: colors.brand }]}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('summary.done')}
        >
          <Text style={[styles.goLiveBtnText, { color: colors.textInverse }]}>{t('summary.done')}</Text>
        </AnimatedPressable>
      </View>
    </FlagshipScreen>
  );
}
