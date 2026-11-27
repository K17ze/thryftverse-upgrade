import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { CommerceDetailIdentity, CommerceDetailSellerRow } from '../../commerce/detail';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { formatCoOwnGbp, formatRatePercent, percentNumberToRatio } from '../../../utils/currency';
import type { MarketCoOwnAsset } from '../../../services/marketApi';
import type { SellerTrustSummary } from '../../../platform/product';
import { formatFullCount } from '../../../utils/numberFormat';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface AssetDetailIdentityProps {
  asset: MarketCoOwnAsset;
  isVeryCompact: boolean;
  dominantPriceValue: number;
  dominantPriceLabel: string;
  dominantPriceTimestamp: string | null | undefined;
  movePct24h: number | null;
  isInitialOffering: boolean;
}

export function AssetDetailIdentity({
  asset,
  isVeryCompact,
  dominantPriceValue,
  dominantPriceLabel,
  dominantPriceTimestamp,
  movePct24h,
  isInitialOffering,
}: AssetDetailIdentityProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const contextLabel = asset.conditionGrade ?? asset.legalVehicleName ?? null;
  const showUnits = asset.totalUnits > 0;
  const unitsLabel = t('detail.identity.units', {
    count: asset.totalUnits,
    formatted: formatFullCount(asset.totalUnits),
  });
  const hasContextLine = !!contextLabel || showUnits;

  // ── 24h move — three states (audit F13) ──
  // Sign-aware formatting: a move whose displayed magnitude rounds to
  // "0.0" is UNCHANGED in both directions — exact zero must never render
  // positive, and a tiny negative must not print "-0.0%" styled/announced
  // as down. Non-finite values (NaN / ±Infinity) render no change at all —
  // a fabricated direction would be worse than an absent indicator.
  const movePctFinite = movePct24h != null && Number.isFinite(movePct24h);
  const displayedMovePct = movePctFinite ? Math.abs(movePct24h).toFixed(1) : null;
  const moveDirection: 'up' | 'down' | 'unchanged' =
    !movePctFinite || displayedMovePct === '0.0'
      ? 'unchanged'
      : movePct24h > 0 ? 'up' : 'down';
  const movePctText = movePctFinite
    ? formatRatePercent(percentNumberToRatio(movePct24h), 1, { signed: moveDirection !== 'unchanged' })
    : null;
  const moveColor =
    moveDirection === 'up' ? colors.coownUp
    : moveDirection === 'down' ? colors.coownDown
    : colors.textSecondary;

  return (
    <View style={[styles.identity, { borderBottomColor: colors.borderSubtle }]}>
      <CommerceDetailIdentity
        family="co_own"
        inset="none"
        density={isVeryCompact ? 'compact' : 'standard'}
        title={asset.title}
      />

      {/* Dominant one-unit price — bold tabular figures with a
          truthful basis label and inline 24h change. No shrink caps
          or font-multiplier clamps (audit F12): at 200% text the exact
          price wraps and its metadata reflows below it — the most
          important number is never scaled down to fit. */}
      <View style={styles.priceRow}>
        <Text
          style={[styles.priceValue, { color: colors.textPrimary }]}
          accessibilityRole="text"
        >
          {formatCoOwnGbp(dominantPriceValue)}
        </Text>
        <Text
          style={[styles.priceUnit, { color: colors.textSecondary }]}
        >
          {[dominantPriceLabel, dominantPriceTimestamp].filter(Boolean).join(' · ')}
        </Text>
        {movePctFinite && !isInitialOffering && (
          <View style={styles.moveInline}
            accessibilityLabel={moveDirection === 'up'
              ? t('detail.identity.moveUp', { percent: displayedMovePct })
              : moveDirection === 'down'
                ? t('detail.identity.moveDown', { percent: displayedMovePct })
                : t('detail.identity.moveUnchanged')}
            accessibilityRole="text"
          >
            <AppIcon
              name={moveDirection === 'up' ? 'trending-up' : moveDirection === 'down' ? 'trending-down' : 'remove'}
              variant="filled"
              size="xs"
              color={moveColor}
              decorative
            />
            <Text style={[
              styles.moveText,
              { color: moveColor },
            ]}>
              {movePctText}
            </Text>
          </View>
        )}
      </View>

      {hasContextLine && (
        <Text
          style={[styles.contextLine, { color: colors.textSecondary }]}
        >
          {contextLabel ? (
            <Text style={styles.contextSegment}>{contextLabel}</Text>
          ) : null}
          {contextLabel && showUnits ? ' · ' : null}
          {showUnits ? (
            <Text style={[styles.contextSegment, styles.contextUnits]}>
              {unitsLabel}
            </Text>
          ) : null}
        </Text>
      )}
    </View>
  );
}

interface AssetDetailIssuerProps {
  asset: MarketCoOwnAsset;
  issuerUsername: string;
  issuerTrust: SellerTrustSummary | null | undefined;
  onPressIssuer: () => void;
}

export function AssetDetailIssuer({ asset, issuerUsername, issuerTrust, onPressIssuer }: AssetDetailIssuerProps) {
  // The issuer's role label and verification tier are the surface's own claim about this
  // issuer, so they are stated from the catalogues here; the numbers on the issuer's record
  // go to the row as facts and the row words them.
  const { t: tt } = useAppTranslation('coOwn');
  const issuerTierLine = asset.issuerVerification?.tier === 'seller'
    ? tt('settings:verification.trustedSeller')
    : asset.issuerVerification?.tier === 'id'
      ? tt('settings:verification.idVerified')
      : asset.issuerVerification?.tier === 'email'
        ? tt('verification:steps.emailTitle')
        : undefined;

  return (
    <View style={styles.issuerWrap}>
      <CommerceDetailSellerRow
        roleLabel={tt('detail.issuerTrust')}
        institutional
        variant="compact"
        avatarUri={asset.issuer?.avatar ?? undefined}
        name={issuerUsername}
        verified={asset.issuerVerification?.tier === 'id' || asset.issuerVerification?.tier === 'seller'}
        tierLine={issuerTierLine}
        facts={{
          rating: issuerTrust?.rating,
          reviewCount: issuerTrust?.reviewCount,
          completedSales: issuerTrust?.completedSales,
        }}
        locationLine={issuerTrust?.location ?? asset.issuer?.location ?? undefined}
        accessibilityHint={tt('detail.issuerProfileHint')}
        onPress={onPressIssuer}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  identity: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Space.xs,
    marginTop: Space.xs,
  },
  priceValue: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
    // The price may yield row width so the basis label and 24h change can
    // reflow below it — the value wraps, never shrinks (audit F12).
    flexShrink: 1,
  },
  priceUnit: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    flexShrink: 1,
  },
  moveInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginStart: Space.xs,
  },
  moveText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  contextLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs,
  },
  contextSegment: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  contextUnits: {
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  issuerWrap: { paddingHorizontal: Space.md, paddingTop: Space.sm },
});
