/**
 * AssetDetailIdentity — compact collectible-first identity for the
 * Co-Own asset detail screen.
 *
 * Sits directly below the media stage on clean canvas. The first
 * viewport must reach the chart, so the identity block is compressed
 * to four rows:
 *   1. Asset title — dominant, via the family="co_own" identity
 *      primitive (structural consistency across commerce surfaces).
 *   2. One-unit price — priceList bold tabular-nums, with a truthful
 *      basis label and a 24h delta pill inline.
 *   3. A single compact context line — condition · units,
 *      middot-separated.
 *   4. Issuer trust row — compact, tappable.
 *
 * Market state (open/closed/paused) and live availability live in the
 * dock and overview sections — they are not repeated here. No Co-Own
 * family badge (redundant inside Co-Own). No card surface — flat on
 * canvas with a hairline separator.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { CommerceDetailIdentity, CommerceDetailSellerRow } from '../../commerce/detail';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, Radius, FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { formatCoOwnGbp, formatRatePercent, percentNumberToRatio } from '../../../utils/currency';
import type { MarketCoOwnAsset } from '../../../services/marketApi';
import type { SellerTrustSummary } from '../../../platform/product';
import type { AssetLifecycleState } from './types';
import { formatFullCount } from '../../../utils/numberFormat';
import { readerLocale } from '../../../utils/readerLocale';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface AssetDetailIdentityProps {
  asset: MarketCoOwnAsset;
  isVeryCompact: boolean;
  dominantPriceValue: number;
  dominantPriceLabel: string;
  dominantPriceTimestamp: string | null | undefined;
  movePct24h: number | null;
  isInitialOffering: boolean;
  allocatedPct: number;
  availableUnits: number;
  reconciliationActive: boolean;
  dataStale: boolean;
  dataStaleAgeLabel: string | null | undefined;
  lifecycleState: AssetLifecycleState;
  bestBidGbp: number | null;
  bestAskGbp: number | null;
  issuerUsername: string;
  issuerTrust: SellerTrustSummary | null | undefined;
  currentUserId?: string;
  onPressIssuer: () => void;
}

export function AssetDetailIdentity({
  asset,
  isVeryCompact,
  dominantPriceValue,
  movePct24h,
  isInitialOffering,
  issuerUsername,
  issuerTrust,
  onPressIssuer,
}: AssetDetailIdentityProps) {
  const { colors } = useAppTheme();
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

  // ── Price basis (U09 + U11) ──
  // The identity header must not silently present a reference price as
  // the latest trade. Derive the basis directly from the asset snapshot
  // so the label is always truthful, regardless of what the orchestrator
  // passes as dominantPriceLabel. When a settled last execution exists,
  // label it "Last trade" with its timestamp; otherwise label the unit
  // price as "Reference" (or "Offering" during primary offering).
  const marketSnapshot = asset.marketSnapshot ?? null;
  const lastExecutionPriceGbp = marketSnapshot?.lastExecutionPriceGbp ?? null;
  const hasSettledTrade = lastExecutionPriceGbp != null;
  const priceBasis: string = isInitialOffering
    ? 'Offering'
    : hasSettledTrade
      ? 'Last trade'
      : 'Reference';
  const lastTradeTimestamp = hasSettledTrade && !isInitialOffering && marketSnapshot?.lastExecutionAt
    ? new Date(marketSnapshot.lastExecutionAt).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' })
    : null;

  // ── Compact context line ──
  // Collapse category/condition and total unit count into one
  // middot-separated line. Market state and live availability live in
  // the dock / overview — not repeated here. The issuer is shown in its
  // own compact trust row below, so it is not duplicated in this line.
  const contextLabel = asset.conditionGrade ?? asset.legalVehicleName ?? null;
  const showUnits = asset.totalUnits > 0;
  const unitsLabel = `${formatFullCount(asset.totalUnits)} units`;
  const hasContextLine = !!contextLabel || showUnits;

  // ── 24h move — three states (audit F13) ──
  // Sign-aware formatting: a move whose displayed magnitude rounds to
  // "0.0" is UNCHANGED in both directions — exact zero must never render
  // positive, and a tiny negative must not print "-0.0%" styled/announced
  // as down. Non-finite values (NaN / ±Infinity) render no pill at all —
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

      {/* Dominant one-unit price — priceList bold tabular-nums with a
          truthful basis label and 24h delta pill inline. No shrink caps
          or font-multiplier clamps (audit F12): at 200% text the exact
          price wraps and the basis + pill reflow below it — the most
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
          {priceBasis === 'Last trade' && lastTradeTimestamp
            ? `${priceBasis} · ${lastTradeTimestamp}`
            : priceBasis}
        </Text>
        {movePctFinite && !isInitialOffering && (
          <View style={[
            styles.movePill,
            { backgroundColor:
                moveDirection === 'up' ? colors.coownUpSubtle
                : moveDirection === 'down' ? colors.coownDownSubtle
                : colors.surfaceAlt },
          ]}
            accessibilityLabel={`24 hour change ${
              moveDirection === 'up' ? `up ${displayedMovePct} percent`
              : moveDirection === 'down' ? `down ${displayedMovePct} percent`
              : 'unchanged at 0.0 percent'}`}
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
              styles.movePillText,
              { color: moveColor },
            ]}>
              {movePctText}
            </Text>
          </View>
        )}
      </View>

      {/* Compact context line — condition · units. One row replaces the
          former eyebrow context line, allocation progress block, and
          availability/market-state row. */}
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

      {/* Issuer trust row — compact, tappable. The issuer lives here
          (not in the context line) so verification and rating stay
          visible without consuming the former multi-line block. */}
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
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
    // The price may yield row width so the basis label and move pill can
    // reflow below it — the value wraps, never shrinks (audit F12).
    flexShrink: 1,
  },
  priceUnit: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    flexShrink: 1,
  },
  movePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.xs + 1,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
  },
  movePillText: {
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
  issuerWrap: {
    marginTop: Space.xs,
  },
});
