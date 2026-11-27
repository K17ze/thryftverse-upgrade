import React from 'react';
import { View, StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { ButtonGeometry, Control, ExchangeLayout, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { SkeletonBlock as FlagshipSkeletonBlock } from '../flagship/skeleton/SkeletonPrimitives';

// ── Shared shimmer-free skeleton primitives ──
// Deterministic, layout-matching placeholders. No random values.
// Resemble the final layout shape so the loading → populated transition is smooth.
//
// These compositions delegate to the flagship `SkeletonBlock` primitive
// (UX-polish audit P1-2 convergence) with `shimmer={false}` — the co-own
// surfaces deliberately ship static placeholders (see the file header),
// and the shared primitive keeps `colors.surfaceAlt` geometry identical.
// The local default radius stays `Radius.md` to preserve each composition's
// measured look.

function SkeletonBlock({ width, height, radius = Radius.md, style }: { width: number | string; height: number; radius?: number; style?: ViewStyle }) {
  return <FlagshipSkeletonBlock width={width} height={height} radius={radius} shimmer={false} style={style} />;
}

// ── Hub skeletons ──

export function CoOwnHubSkeleton() {
  const { width } = useWindowDimensions();
  const highlightWidth = Math.round(Math.min(width * 0.86, 380));
  const highlightHeight = Math.round(Math.min(260, Math.max(228, width * 0.63)));

  return (
    <View style={styles.hubSkeleton}>
      <View style={styles.hubHeadingSkeleton}>
        <SkeletonBlock width={120} height={11} radius={Radius.sm} />
        <SkeletonBlock width={70} height={11} radius={Radius.sm} />
      </View>
      <View style={styles.hubHighlightRow}>
        <SkeletonBlock width={highlightWidth} height={highlightHeight} radius={Radius.xl} />
        <SkeletonBlock width={Math.max(16, width - highlightWidth - Space.xl)} height={highlightHeight} radius={Radius.xl} />
      </View>
      <View style={styles.hubIndicatorSkeleton}>
        <SkeletonBlock width={34} height={10} radius={Radius.sm} />
      </View>
      <SkeletonBlock width={width - Space.xl} height={42} radius={Radius.md} />
      <View style={styles.hubTabsSkeleton}>
        {[0, 1, 2, 3].map((index) => <SkeletonBlock key={index} width={64} height={14} radius={Radius.sm} />)}
      </View>
      <View style={styles.hubSectionHeadingSkeleton}>
        <View style={styles.columnGap}>
          <SkeletonBlock width={90} height={10} radius={Radius.sm} />
          <SkeletonBlock width={110} height={24} radius={Radius.sm} />
        </View>
        <SkeletonBlock width={42} height={14} radius={Radius.sm} />
      </View>
      <View style={styles.hubPositionRow}>
        <SkeletonBlock width={280} height={168} radius={Radius.xl} />
        <SkeletonBlock width={Math.max(24, width - 308)} height={168} radius={Radius.xl} />
      </View>
    </View>
  );
}

// ── Asset detail skeleton ──

export function CoOwnAssetDetailSkeleton() {
  const { colors } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const isCompact = width < 390;
  const heroFraction = width < 340 ? 0.48 : isCompact ? 0.5 : 0.56;
  const heroHeight = Math.min(height * heroFraction, width * 1.35);

  return (
    <View style={[styles.detailSkeleton, { backgroundColor: colors.background }]}>
      {/* Media stage — unobstructed hero */}
      <SkeletonBlock width={width} height={heroHeight} radius={Radius.none} />
      {/* Collectible-first identity — flat canvas, no card.
          Matches AssetDetailScreen collectibleIdentity:
          eyebrow + title group, issuer row, price, availability. */}
      <View style={styles.detailIdentity}>
        <SkeletonBlock width={82} height={11} radius={Radius.sm} />
        <SkeletonBlock width="82%" height={24} radius={Radius.sm} />
      </View>
      <View style={styles.detailIssuer}>
        <SkeletonBlock width={28} height={28} radius={Radius.full} />
        <View style={styles.detailIssuerCopy}>
          <SkeletonBlock width="52%" height={14} radius={Radius.sm} />
          <SkeletonBlock width="38%" height={11} radius={Radius.sm} />
        </View>
        <SkeletonBlock width={20} height={20} radius={Radius.sm} />
      </View>
      <View style={styles.detailPriceRow}>
        <SkeletonBlock width="46%" height={28} radius={Radius.sm} />
        <SkeletonBlock width={48} height={11} radius={Radius.sm} />
      </View>
      <View style={styles.detailAvailabilityRow}>
        <SkeletonBlock width={120} height={14} radius={Radius.sm} />
        <SkeletonBlock width={90} height={14} radius={Radius.sm} />
      </View>
      <View style={[styles.detailHairline, { backgroundColor: colors.borderSubtle }]} />
      {/* Viewport 2 — story + trust placeholders */}
      <View style={styles.detailStory}>
        <SkeletonBlock width="90%" height={14} radius={Radius.sm} />
        <SkeletonBlock width="64%" height={14} radius={Radius.sm} />
        <SkeletonBlock width={120} height={11} radius={Radius.sm} />
      </View>
    </View>
  );
}

// ── Portfolio skeleton ──

export function CoOwnPortfolioSkeleton() {
  const { width } = useWindowDimensions();
  const isCompact = width < 360;
  const cardWidth = isCompact ? width - Space.xl : (width - Space.xxl) / 2;
  const cardHeight = isCompact ? cardWidth * 0.7 : cardWidth * 1.3;

  return (
    <View style={styles.wrap}>
      <SkeletonBlock width={width - Space.xl} height={100} radius={Radius.lg} />
      <View style={styles.sectionGap} />
      {isCompact ? (
        <View style={styles.columnGap}>
          <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          <View style={styles.rowGap} />
          <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
        </View>
      ) : (
        <>
          <View style={styles.row}>
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          </View>
          <View style={styles.rowGap} />
          <View style={styles.row}>
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          </View>
        </>
      )}
    </View>
  );
}

// ── Activity / ledger skeleton ──

export function CoOwnActivitySkeleton() {
  return (
    <View style={styles.wrap}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.activityRow}>
          <SkeletonBlock width={56} height={56} radius={Radius.md} />
          <View style={styles.activityBody}>
            <SkeletonBlock width="70%" height={16} />
            <View style={styles.itemGap} />
            <SkeletonBlock width="45%" height={14} />
          </View>
        </View>
      ))}
    </View>
  );
}

// ── Trade skeleton ──

export function CoOwnTradeSkeleton() {
  const { width } = useWindowDimensions();

  return (
    <View style={styles.wrap}>
      <SkeletonBlock width={width - Space.xl} height={100} radius={Radius.lg} />
      <View style={styles.sectionGap} />
      <SkeletonBlock width="100%" height={50} radius={Radius.md} />
      <View style={styles.itemGap} />
      <SkeletonBlock width="100%" height={50} radius={Radius.md} />
      <View style={styles.itemGap} />
      <SkeletonBlock width="100%" height={120} radius={Radius.lg} />
    </View>
  );
}

// ── Create studio skeleton ──

export function CoOwnCreateStudioSkeleton() {
  const { width } = useWindowDimensions();
  const isCompact = width < 360;
  const cardWidth = isCompact ? width - Space.xl : (width - Space.xxl) / 2;
  const cardHeight = isCompact ? cardWidth * 0.7 : cardWidth * 1.2;

  return (
    <View style={styles.wrap}>
      {isCompact ? (
        <View style={styles.columnGap}>
          <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          <View style={styles.rowGap} />
          <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
        </View>
      ) : (
        <>
          <View style={styles.row}>
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          </View>
          <View style={styles.rowGap} />
          <View style={styles.row}>
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
            <SkeletonBlock width={cardWidth} height={cardHeight} radius={Radius.md} />
          </View>
        </>
      )}
    </View>
  );
}

// ── Leaderboard skeleton ──

export function CoOwnLeaderboardSkeleton() {
  return (
    <View style={styles.wrap}>
      {[0, 1, 2].map((section) => (
        <View key={section} style={styles.leaderboardSection}>
          <SkeletonBlock width="50%" height={20} />
          <View style={styles.itemGap} />
          {[0, 1, 2, 3].map((row) => (
            <View key={row} style={styles.activityRow}>
              <SkeletonBlock width={48} height={48} radius={Radius.md} />
              <View style={styles.activityBody}>
                <SkeletonBlock width="60%" height={14} />
                <View style={styles.itemGap} />
                <SkeletonBlock width="35%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

// ── Value strip skeleton (Market/Fundamental/Cash columns) ──
// Matches CoOwnValueStrip final geometry: 3 columns, height = valueStripRowHeight.

export function CoOwnValueStripSkeleton() {
  const { width } = useWindowDimensions();
  const colWidth = (width - Space.md) / 3;

  return (
    <View style={[styles.wrap, { paddingVertical: Space.sm }]}>
      <View style={styles.row}>
        {[0, 1, 2].map((col) => (
          <View key={col} style={{ width: colWidth, gap: Space.xs }}>
            <SkeletonBlock width="60%" height={11} radius={Radius.sm} />
            <SkeletonBlock width="80%" height={ExchangeLayout.valueStripRowHeight - 16} radius={Radius.sm} />
            <SkeletonBlock width="50%" height={11} radius={Radius.sm} />
          </View>
        ))}
      </View>
    </View>
  );
}

// ── Order book skeleton ──
// Matches CoOwnOrderBook final geometry: 5 levels per side, deterministic row height.

export function CoOwnOrderBookSkeleton({ style }: { style?: ViewStyle }) {
  const rowH = ExchangeLayout.bookRowHeight;
  const levels = ExchangeLayout.bookVisibleLevels;

  return (
    <View style={[styles.wrap, { paddingVertical: Space.sm }, style]}>
      {/* Asks (top, descending) */}
      {[...Array(levels)].map((_, i) => (
        <View key={`ask-${i}`} style={{ height: rowH, flexDirection: 'row', alignItems: 'center', gap: Space.sm }}>
          <SkeletonBlock width={70} height={14} radius={Radius.sm} />
          <View style={{ flex: 1 }} />
          <SkeletonBlock width={60} height={14} radius={Radius.sm} />
        </View>
      ))}
      {/* Spread row */}
      <View style={{ height: rowH, alignItems: 'center', justifyContent: 'center' }}>
        <SkeletonBlock width={120} height={14} radius={Radius.sm} />
      </View>
      {/* Bids (bottom, descending) */}
      {[...Array(levels)].map((_, i) => (
        <View key={`bid-${i}`} style={{ height: rowH, flexDirection: 'row', alignItems: 'center', gap: Space.sm }}>
          <SkeletonBlock width={70} height={14} radius={Radius.sm} />
          <View style={{ flex: 1 }} />
          <SkeletonBlock width={60} height={14} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

// ── Wallet breakdown skeleton ──
// Matches CoOwnWalletBreakdown final geometry: hero + settled claim rows + pending section.

export function CoOwnWalletBreakdownSkeleton() {
  const { width } = useWindowDimensions();

  return (
    <View style={styles.wrap}>
      {/* Hero: spendable now */}
      <SkeletonBlock width={width - Space.xl} height={80} radius={Radius.lg} />
      <View style={styles.sectionGap} />
      {/* Settled claim rows */}
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[styles.activityRow, { paddingVertical: Space.sm }]}>
          <SkeletonBlock width="40%" height={14} radius={Radius.sm} />
          <View style={{ flex: 1 }} />
          <SkeletonBlock width={80} height={16} radius={Radius.sm} />
        </View>
      ))}
      <View style={styles.sectionGap} />
      {/* Pending section */}
      <SkeletonBlock width="30%" height={12} radius={Radius.sm} />
      <View style={styles.itemGap} />
      {[0, 1].map((i) => (
        <View key={i} style={[styles.activityRow, { paddingVertical: Space.sm }]}>
          <SkeletonBlock width="35%" height={14} radius={Radius.sm} />
          <View style={{ flex: 1 }} />
          <SkeletonBlock width={70} height={16} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

// ── Candle chart skeleton ──
// Matches CoOwnCandleChart final geometry: chart hero min height + range chips.

export function CoOwnCandleChartSkeleton() {
  const { width } = useWindowDimensions();

  return (
    <View style={styles.wrap}>
      {/* Chart area */}
      <SkeletonBlock
        width={width - Space.xl}
        height={ExchangeLayout.chartHeroMinHeight}
        radius={Radius.lg}
      />
      <View style={styles.itemGap} />
      {/* Range chips row */}
      <View style={styles.row}>
        {['1D', '1W', '1M', '3M', '1Y', 'ALL'].map((label) => (
          <SkeletonBlock key={label} width={40} height={28} radius={Radius.full} />
        ))}
      </View>
    </View>
  );
}

// ── Issuance list skeleton ──
// Matches CoOwnIssuancesScreen live rows: a details column (title, allocation
// meta, status line) beside a secondary AppButton, inside the screen's padded
// list. Replaces the screen's full-area ActivityIndicator (EBAY-011: the
// skeleton is the same-slot component, not a spinner).

export function CoOwnIssuanceListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <View style={styles.issuanceSkeletonContent}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.issuanceSkeletonRow}>
          <View style={styles.issuanceSkeletonDetails}>
            <SkeletonBlock width="72%" height={TypographyV2.bodyStrong.lineHeight} radius={Radius.sm} />
            <SkeletonBlock width="88%" height={TypographyV2.body.lineHeight} radius={Radius.sm} />
            <SkeletonBlock width="46%" height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          </View>
          <SkeletonBlock width={ButtonGeometry.lg.minHeight * 3} height={ButtonGeometry.lg.minHeight} radius={ButtonGeometry.lg.radius} />
        </View>
      ))}
    </View>
  );
}

// ── Recurring order card skeleton ──
// Matches CoOwnRecurringScreen order cards: a bordered lg-radius card
// (padding md, gap sm) holding a title line, two meta lines and the
// secondary cancel control — replaces the section's loading spinner.

export function CoOwnRecurringOrderSkeleton({ count = 3 }: { count?: number }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.recurringSkeletonList}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={[styles.recurringSkeletonCard, { borderColor: colors.border }]}>
          <SkeletonBlock width="58%" height={TypographyV2.bodyStrong.lineHeight} radius={Radius.sm} />
          <SkeletonBlock width="82%" height={TypographyV2.body.lineHeight} radius={Radius.sm} />
          <SkeletonBlock width="64%" height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          <SkeletonBlock width={ButtonGeometry.sm.minHeight * 4} height={ButtonGeometry.sm.minHeight} radius={ButtonGeometry.sm.radius} />
        </View>
      ))}
    </View>
  );
}

// ── Execution tape skeleton ──
// Matches AssetMarketSection's Trades tape rows: time · price · units on
// hairline-separated rows inside the order-book card — replaces the tape
// view's loading spinner (same-slot component, not a centred indicator).

export function CoOwnExecutionTapeSkeleton({ count = 6 }: { count?: number }) {
  const { colors } = useAppTheme();
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={[styles.tapeSkeletonRow, i > 0 && { borderTopColor: colors.borderSubtle }]}
        >
          <SkeletonBlock width={44} height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          <View style={styles.flexOne}>
            <SkeletonBlock width="55%" height={TypographyV2.captionElevated.lineHeight} radius={Radius.sm} />
          </View>
          <SkeletonBlock width={72} height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

// ── Open orders skeleton ──
// Matches AssetMarketSection's "Your open orders" rows: side dot + side·type
// label, limit price, units, cancel slot — replaces the section's loading
// spinner while the viewer's resting orders fetch is in flight.

export function CoOwnOpenOrdersSkeleton({ count = 3 }: { count?: number }) {
  const { colors } = useAppTheme();
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={[styles.openOrderSkeletonRow, i > 0 && { borderTopColor: colors.borderSubtle }]}
        >
          <View style={styles.openOrderSkeletonLeading}>
            <SkeletonBlock width={6} height={6} radius={Radius.full} />
            <SkeletonBlock width={72} height={TypographyV2.captionElevated.lineHeight} radius={Radius.sm} />
          </View>
          <SkeletonBlock width={56} height={TypographyV2.captionElevated.lineHeight} radius={Radius.sm} />
          <View style={styles.flexOne}>
            <SkeletonBlock width="50%" height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          </View>
          <SkeletonBlock width={48} height={TypographyV2.caption.lineHeight} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

// ── Related assets rail skeleton ──
// Matches RelatedAssetsRail's "More from {issuer}" chips: 140pt column with
// 84pt media, title, price and status lines — replaces the rail's loading
// spinner while related assets fetch.

export function CoOwnRelatedAssetsRailSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.relatedRailSkeleton}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.relatedRailChipSkeleton}>
          <SkeletonBlock
            width="100%"
            height={84}
            radius={Radius.sm}
            style={{ marginBottom: Space.xs }}
          />
          <SkeletonBlock width="78%" height={TypographyV2.caption.lineHeight} radius={Radius.sm} />
          <SkeletonBlock width="52%" height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          <View style={styles.relatedRailStatusSkeleton}>
            <SkeletonBlock width={6} height={6} radius={Radius.full} />
            <SkeletonBlock width={64} height={TypographyV2.caption.lineHeight} radius={Radius.sm} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  issuanceSkeletonContent: {
    padding: Space.lg,
    gap: Space.md,
  },
  issuanceSkeletonRow: {
    paddingVertical: Space.md,
    gap: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  issuanceSkeletonDetails: {
    flex: 1,
    gap: Space.xs,
  },
  recurringSkeletonList: {
    gap: Space.md,
  },
  recurringSkeletonCard: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.lg,
    padding: Space.md,
    gap: Space.sm,
  },
  detailSkeleton: {
    flex: 1,
  },
  detailIdentity: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    paddingBottom: Space.xs,
    gap: Space.xs,
  },
  detailHairline: {
    height: StyleSheet.hairlineWidth,
    marginTop: Space.lg,
  },
  detailIssuer: {
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.md,
  },
  detailIssuerCopy: {
    flex: 1,
    gap: Space.xxs,
  },
  detailPriceRow: {
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    marginTop: Space.md,
  },
  detailAvailabilityRow: {
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    paddingBottom: Space.lg,
  },
  detailStory: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.xs,
  },
  hubSkeleton: {
    paddingTop: Space.sm,
    alignItems: 'center',
    gap: Space.sm,
    overflow: 'hidden',
  },
  hubHeadingSkeleton: {
    width: '100%',
    // The hub's real section header is a row whose action cell takes `Control.row`, and that cell is what
    // sets the row's height — the placeholder reserves the same rung so the header does not move on arrival.
    height: Control.row,
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hubHighlightRow: {
    width: '100%',
    paddingLeft: Space.md,
    flexDirection: 'row',
    gap: Space.smMd,
  },
  hubIndicatorSkeleton: {
    width: '100%',
    // Same pairing as the heading above: the live hub row this stands in for is a `Control.row` row.
    height: Control.row,
    paddingHorizontal: Space.md,
    justifyContent: 'center',
  },
  hubTabsSkeleton: {
    width: '100%',
    minHeight: 50,
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hubSectionHeadingSkeleton: {
    width: '100%',
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  hubPositionRow: {
    width: '100%',
    paddingLeft: Space.md,
    flexDirection: 'row',
    gap: Space.smMd,
  },
  wrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
  },
  row: {
    flexDirection: 'row',
    gap: Space.md,
  },
  rowGap: {
    height: Space.md,
  },
  columnGap: {
    gap: Space.md,
  },
  sectionGap: {
    height: Space.lg,
  },
  itemGap: {
    height: Space.sm,
  },
  contentPad: {
    padding: Space.md,
    gap: Space.md,
  },
  activityRow: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.sm,
  },
  activityBody: {
    flex: 1,
    justifyContent: 'center',
  },
  leaderboardSection: {
    marginBottom: Space.lg,
  },
  flexOne: {
    flex: 1,
  },
  tapeSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    paddingVertical: Space.xsSm,
  },
  openOrderSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    paddingVertical: Space.sm,
  },
  openOrderSkeletonLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    minWidth: 90,
  },
  relatedRailSkeleton: {
    flexDirection: 'row',
    gap: Space.md,
    paddingRight: Space.md,
  },
  relatedRailChipSkeleton: {
    // The rail's own column rung — the same `ExchangeLayout` value `RelatedAssetsRail` draws its chips at.
    width: ExchangeLayout.relatedRailChipWidth,
    gap: Space.xs,
  },
  relatedRailStatusSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
});
