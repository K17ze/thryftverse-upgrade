import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Control, Radius, Space, ThumbSize, RowGeometry } from '../../../theme/designTokens';
import { CachedImage } from '../../CachedImage';
import { getCategoryFocalPoint } from '../../../utils/media';
import type { MarketCoOwnAsset, Syndicate } from '../../../services/marketApi';
import { memberByUserId, pooledGbp, poolProgressPct, sharePctOfPool, targetTotalGbp } from './syndicateDomain';
import { PoolMeter } from './PoolMeter';
import { SyndicateStatusTag } from './SyndicateStatusTag';
import { formatRatePercent } from '../../../utils/currency';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

/** One pool in a list — media thumb, name + state, the funding meter,
 * and the pooled/member facts. The whole row presses through to the
 * pool detail. */
export function SyndicateRow({
  syndicate,
  asset,
  viewerId,
  formatGbp,
  onPress,
}: {
  syndicate: Syndicate;
  asset: MarketCoOwnAsset;
  viewerId: string | null;
  formatGbp: (valueGbp: number) => string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const member = viewerId ? memberByUserId(syndicate, viewerId) : undefined;
  const target = targetTotalGbp(syndicate, asset);
  const pct = poolProgressPct(syndicate, asset);
  const sharePct = member ? sharePctOfPool(member.contributionGbp, syndicate, asset) : null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('pools.viewPoolA11y', { name: syndicate.name })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}
    >
      <CachedImage
        uri={asset.imageUrl ?? ''}
        style={styles.thumb}
        contentFit="cover"
        focalPoint={getCategoryFocalPoint(asset.title)}
        downscaleWidth={96}
        emptyIcon="cube-outline"
      />
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
            {syndicate.name}
          </Text>
          <SyndicateStatusTag
            syndicate={syndicate}
            assetUnitPriceGbp={asset.unitPriceGbp}
            viewerIsMember={member != null}
          />
        </View>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
          {t('pools.row.subtitle', { asset: asset.title, units: syndicate.unitsTarget, price: formatGbp(asset.unitPriceGbp) })}
        </Text>
        <View style={styles.meterWrap}>
          <PoolMeter pct={pct} />
        </View>
        <Text style={[styles.facts, { color: colors.textMuted }]} numberOfLines={1}>
          {t('pools.row.facts', { pooled: formatGbp(pooledGbp(syndicate)), target: formatGbp(target), count: syndicate.members.length, cap: syndicate.memberCap })}
          {sharePct != null ? t('pools.row.yourShare', { pct: formatRatePercent(sharePct / 100, 1) }) : ''}
        </Text>
      </View>
      <AppIcon concept="forward" size="sm" color="textMuted" decorative />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Pool row around a ThumbSize.row thumbnail: 48 + Space.xs x2 = RowGeometry.withMedia. The floor was Control.row (44) under a 56 thumbnail, so the thumbnail decided the height while the floor claimed otherwise.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.xs,
    minHeight: RowGeometry.withMedia,
  },
  thumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  name: {
    flexShrink: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  meterWrap: {
    marginTop: Space.xxsXs,
  },
  facts: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
});
