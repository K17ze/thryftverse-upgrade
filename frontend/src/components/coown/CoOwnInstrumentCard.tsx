import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FieldGeometry, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';

/** Watch toggle status — drives the icon's pending/failed visual state.
 * Absent means no toggle is in progress. */
export type CoOwnWatchStatus = 'pending' | 'confirmed' | 'failed';

export interface CoOwnInstrumentCardProps {
  imageUri?: string | null;
  title: string;
  categoryLabel: string;
  unitPriceLabel: string;
  /** Backend-reported 24h move, preformatted (e.g. "+2.4%"). Rendered
   * beside the unit price in movement colour — the eBay watching-row
   * glance. Absent when the market reports no 24h move; never fabricated. */
  dayMoveLabel?: string;
  dayMoveDirection?: 'up' | 'down' | 'flat';
  /** ONE lifecycle/liquidity fact — e.g. "65% funded", "Last £85.00",
   * "Bid £85 · Ask £90". This is the only metadata line on the card;
   * less urgent data lives on the detail screen. */
  liquidityLabel?: string;
  allocatedPct?: number;
  statusLabel: string;
  status: 'open' | 'closed' | 'paused';
  isWatched: boolean;
  /** Status of the last watch toggle — 'pending' shows a dimmed icon
   * while the server request is in flight; 'failed' shows a warning tint. */
  watchStatus?: CoOwnWatchStatus;
  focalPoint?: { x: number; y: number };
  onPress: () => void;
  onToggleWatch: () => void;
}

export const CoOwnInstrumentCard = React.memo(function CoOwnInstrumentCard({
  imageUri,
  title,
  categoryLabel,
  unitPriceLabel,
  dayMoveLabel,
  dayMoveDirection,
  liquidityLabel,
  allocatedPct,
  statusLabel,
  status,
  isWatched,
  watchStatus,
  focalPoint,
  onPress,
  onToggleWatch,
}: CoOwnInstrumentCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const statusColor = status === 'open'
    ? colors.successText
    : status === 'paused'
      ? colors.warningText
      : colors.textMuted;

  // Watch icon visual state — pending dims the icon, failed tints it warning.
  const moveColor = dayMoveDirection === 'up'
    ? colors.coownUp
    : dayMoveDirection === 'down'
      ? colors.coownDown
      : colors.textMuted;

  const isPending = watchStatus === 'pending';
  const isFailed = watchStatus === 'failed';
  const watchIconColor = isPending
    ? colors.textMuted
    : isFailed
      ? colors.warningText
      : isWatched
        ? colors.textPrimary
        : colors.textSecondary;

  return (
    <View style={styles.root}>
      <AnimatedPressable
        onPress={onPress}
        style={styles.mediaButton}
        scaleValue={0.985}
        activeOpacity={0.94}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${unitPriceLabel} per unit${dayMoveLabel ? `, ${dayMoveLabel} in 24 hours` : ''}, ${liquidityLabel ?? 'Liquidity unavailable'}, ${statusLabel}`}
        accessibilityHint="Opens this market"
      >
        <CachedImage
          uri={imageUri ?? ''}
          style={styles.image}
          contentFit="cover"
          transition={Motion.transitions.mediaLoad.duration}
          emptyLabel={`${categoryLabel} · ${title}`}
          emptyIcon="diamond-outline"
          focalPoint={focalPoint}
        />
      </AnimatedPressable>
      <View style={styles.identityRow}>
        <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
      <AnimatedPressable
        onPress={onToggleWatch}
        style={styles.watchButton}
        scaleValue={0.97}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityLabel={isWatched ? `Remove ${title} from watchlist` : `Add ${title} to watchlist`}
        accessibilityState={{ selected: isWatched, busy: isPending }}
        hapticFeedback="light"
        disabled={isPending}
      >
        <AppIcon
          name="bookmark"
          focused={isWatched}
          size="standard"
          color={watchIconColor}
          decorative
        />
      </AnimatedPressable>
      </View>
      <AnimatedPressable
        onPress={onPress}
        style={styles.contentButton}
        scaleValue={0.985}
        activeOpacity={0.86}
        accessibilityRole="button"
        accessibilityLabel={`View ${title} market details`}
      >
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={1.25}>{title}</Text>
        <View style={styles.priceRow}>
          <Text style={[styles.price, { color: colors.textPrimary }]}>{unitPriceLabel}</Text>
          {dayMoveLabel ? (
            <View style={styles.moveGroup}>
              <Text style={[styles.moveText, { color: moveColor }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{dayMoveLabel}</Text>
            </View>
          ) : null}
        </View>
        {allocatedPct != null && allocatedPct > 0 && status === 'open' ? (
          <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min(100, Math.max(0, allocatedPct))}%`,
                  backgroundColor: colors.brand,
                },
              ]}
            />
          </View>
        ) : null}
        {liquidityLabel ? (
          <Text style={[styles.liquidity, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{liquidityLabel}</Text>
        ) : null}
      </AnimatedPressable>
    </View>
  );
});

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
  },
  mediaButton: {
    width: '100%',
    aspectRatio: 1.04,
    borderRadius: Radius.md,
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  identityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: Control.hit },
  statusText: { flex: 1, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
  watchButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  contentButton: {
    paddingTop: 0,
    gap: Space.xxs,
    minHeight: 80,
  },
  title: {
    // Two lines of bodyStrong — the type this title is set in, and the numberOfLines={2} that bounds it. 38 was
    // four points short of that.
    minHeight: FieldGeometry.text(2, TypographyV2.bodyStrong),
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Space.xs,
    minWidth: 0,
  },
  price: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  moveGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    flexShrink: 0,
  },
  moveText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  liquidity: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    marginTop: Space.xxs,
  },
  progressTrack: {
    height: 3,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginTop: Space.xs,
  },
  progressFill: {
    height: '100%',
    borderRadius: Radius.full,
  },
});
