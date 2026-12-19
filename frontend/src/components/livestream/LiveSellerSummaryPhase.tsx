/**
 * LiveSellerSummaryPhase — post-stream summary for the seller: real
 * viewer count, lots sold and total sales collected while live. Every
 * metric is nullable — a null stat means the backend never reported it
 * and the row is omitted rather than rendered as a fabricated zero.
 *
 * Two paths through one composition:
 * - Just-ended: the hook's ephemeral numbers (the `live.session.ended`
 *   event / locally accumulated stats). The screen upgrades this with the
 *   persisted record (migration 412) when the end-route read lands — the
 *   record adds the tracked peak and the lots-shown/clips lines.
 * - Re-opened (`identity`): a past show re-opened from the seller's show
 *   history. The header carries the show's identity (title + when it
 *   ended) and the body leads with the ledger — no repeat of the
 *   'Stream ended' state label, which the seller does not need restated.
 *
 * Fail-closed (AGENTS §37.5): the peak line renders only when the backend
 * evidenced a peak (null = never tracked, no line); the clips line only
 * when clips were requested and at least one is ready — a just-ended show
 * whose clips are still rendering shows no line rather than "0/3".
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
import { formatShortDate } from '../../utils/dateFormat';
import { useSellerStyles } from './liveSellerStyles';

interface LiveSellerSummaryPhaseProps {
  /** Viewer count at end — null when the backend never reported one. When
   *  `peakViewers` is evidenced, the peak line replaces this one (one
   *  viewer line, the stronger fact). */
  viewerCount: number | null;
  /** Lots sold — derived from real lot aggregates; null only when no lot
   *  data was ever observed. */
  lotsSold: number | null;
  /** Total sales in minor units — same provenance as lotsSold. */
  totalSalesMinor: number | null;
  /** Peak tracked viewers from the persisted record — rendered only when
   *  the backend evidenced one (fail-closed: null renders no peak line). */
  peakViewers?: number | null;
  /** Lots shown from the persisted record — null renders no line. */
  lotsShown?: number | null;
  /** Clip egress readiness from the persisted record — the line renders
   *  only when clips were requested and at least one is ready. */
  clips?: { requested: number; ended: number } | null;
  /** Show identity for the re-opened path — header carries the title +
   *  end date; the body omits the 'Stream ended' state label. */
  identity?: { title: string; endedAt: string | null } | null;
  onDone: () => void;
  onBack: () => void;
}

export function LiveSellerSummaryPhase({
  viewerCount,
  lotsSold,
  totalSalesMinor,
  peakViewers = null,
  lotsShown = null,
  clips = null,
  identity = null,
  onDone,
  onBack }: LiveSellerSummaryPhaseProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const styles = useSellerStyles();
  const { t } = useAppTranslation('liveSeller');

  // One viewer line — the tracked peak when it is evidenced, else the
  // end-time count. Never both: the end-time count beside the peak is a
  // label-everything restatement of the same fact.
  const viewerLine = peakViewers != null
    ? { label: t('summary.peakViewers'), value: String(peakViewers) }
    : viewerCount != null
      ? { label: t('summary.viewers'), value: String(viewerCount) }
      : null;

  const clipsLine = clips != null && clips.requested > 0 && clips.ended > 0
    ? { label: t('summary.clipsReady'), value: `${clips.ended}/${clips.requested}` }
    : null;

  return (
    <FlagshipScreen
      testID="live-seller-summary"
      header={
        <FlagshipHeader
          title={identity ? identity.title : t('summary.title')}
          subtitle={identity?.endedAt ? formatShortDate(identity.endedAt) : undefined}
          onBack={onBack}
        />
      }
      scrollEnabled={false}
      contentStyle={styles.flushContent}
    >
      <View style={styles.summaryWrap}>
        <AppIcon name="check" variant="filled" size={IconSize.display} color="successText" accessible={false} />
        {identity ? null : (
          <Text style={[styles.summaryTitle, { color: colors.textPrimary }]} accessibilityRole="header">
            {t('summary.title')}
          </Text>
        )}
        <View style={styles.summaryStats}>
          {viewerLine ? (
            <FlagshipMetricLine
              label={viewerLine.label}
              value={viewerLine.value}
              separated
            />
          ) : null}
          {lotsShown != null ? (
            <FlagshipMetricLine
              label={t('summary.lotsShown')}
              value={String(lotsShown)}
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
          {clipsLine ? (
            <FlagshipMetricLine
              label={clipsLine.label}
              value={clipsLine.value}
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