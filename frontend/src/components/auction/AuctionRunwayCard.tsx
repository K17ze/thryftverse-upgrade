import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { Elevation, HitSlop, LetterSpacing, Radius, Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { resolveAuctionBidCountText } from '../../utils/auctionCopyResolution';
import { resolveAuctionCardMediaProps } from './auctionCardMedia';
import type { AuctionCoverMedia } from '../../services/marketApi';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AuctionStateBadge } from './AuctionStateBadge';
import { AuctionCountdown } from './AuctionCountdown';
import { AuctionValueLockup } from './AuctionValueLockup';

interface Props {
  title: string;
  imageUrl: string | null;
  brand?: string | null;
  /** Lot category — the focal-crop fallback when the cover projection
   *  carries no authored focal point (same treatment as the grid card). */
  category?: string | null;
  /** Cover-media derivative projection — blurhash/LQIP placeholder and
   *  rendition ladder of the media row that owns `imageUrl`. Null/absent
   *  renders the plain image exactly as before. */
  coverMedia?: AuctionCoverMedia | null;
  /** 1ZE primary text e.g. "24.60 1ZE" */
  primaryText: string;
  /** Local currency e.g. "£123.00" */
  equivalentText?: string | null;
  /** Value state controls prefix */
  valueState?: 'current' | 'starting' | 'final';
  bidCount: number;
  countdownText: string;
  urgent?: boolean;
  state: 'live' | 'upcoming' | 'ended';
  viewerState?: 'leading' | 'outbid' | 'watching' | 'not_participating' | 'won' | 'lost' | 'seller';
  onPress: () => void;
  onWatch?: () => void;
  isWatching?: boolean;
  /** Override the computed card width */
  cardWidth?: number;
  /** Override the image height */
  imageHeight?: number;
  /** When true, metadata renders below the image (clean overlay) */
  metadataBelow?: boolean;
  /** Personal action label shown when viewerState is relevant */
  personalActionLabel?: string | null;
  onPersonalAction?: () => void;
}

function AuctionRunwayCardBase({
  title,
  imageUrl,
  brand,
  category,
  coverMedia,
  primaryText,
  equivalentText,
  valueState = 'current',
  bidCount,
  countdownText,
  urgent,
  state,
  viewerState,
  onPress,
  onWatch,
  isWatching,
  cardWidth: cardWidthOverride,
  imageHeight: imageHeightOverride,
  metadataBelow = false,
  personalActionLabel,
  onPersonalAction }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const cardWidth = cardWidthOverride ?? width * 0.85;
  const imageHeight = imageHeightOverride ?? 380;

  // Personal state label — only one, no duplication
  const personalLabel = viewerState === 'outbid' ? 'Outbid'
    : viewerState === 'leading' ? 'Leading'
    : viewerState === 'won' ? 'Won'
    : viewerState === 'lost' ? 'Lost'
    : null;

  // Screen readers must hear the same truth the marker shows — an outbid or
  // won state that is visual-only is a hidden transaction state.
  const cardA11yLabel = `${title}, ${state}${personalLabel ? `, ${personalLabel}` : ''}, ${primaryText}, ${countdownText}`;

  if (metadataBelow) {
    return (
      <AnimatedPressable
        style={[styles.card, styles.cardMetadataBelow, { width: cardWidth }]}
        scaleValue={0.98}
        activeOpacity={0.95}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={cardA11yLabel}
      >
        {/* Clean image — only state badge + watch */}
        <View style={[styles.imageWrapBelow, { height: imageHeight }]}>
          <CachedImage
            uri={imageUrl ?? ''}
            style={styles.image}
            containerStyle={styles.imageContainer}
            contentFit="cover"
            {...resolveAuctionCardMediaProps(coverMedia, category)}
            downscaleWidth={cardWidth}
          />
          {/* Subtle top gradient only for badge legibility */}
          <LinearGradient
            colors={[colors.overlay, 'transparent']}
            locations={[0, 0.35]}
            style={styles.topGradient}
          />
          <View style={styles.topRow}>
            <AuctionStateBadge state={state} compact />
            {onWatch && (
              <AnimatedPressable
                style={styles.watchBtn}
                scaleValue={0.97}
                onPress={onWatch}
                hitSlop={HitSlop.around(IconSize.sm)}
                accessibilityRole="button"
                accessibilityLabel={isWatching ? 'Stop watching' : 'Watch this auction'}
              >
                <AppIcon
                  decorative
                  name="eye"
                  focused={isWatching}
                  size={IconSize.sm}
                  color={isWatching ? colors.brand : colors.textInverse}
                />
              </AnimatedPressable>
            )}
          </View>
        </View>

        {/* Metadata below image — on page surface */}
        <View style={styles.belowBody}>
          {brand && <Text style={styles.belowBrand} numberOfLines={1}>{brand}</Text>}
          {/* Value leads; the lot name is subordinate context. */}
          <AuctionValueLockup
            primaryText={primaryText}
            equivalentText={equivalentText}
            state={valueState}
            scale="featured"
          />
          <Text style={styles.belowTitle} numberOfLines={2}>{title}</Text>
          <View style={styles.belowMetaRow}>
            <AuctionCountdown text={countdownText} urgent={urgent} compact />
            {bidCount > 0 && (
              <Text style={styles.belowBidCount}>{resolveAuctionBidCountText(bidCount)}</Text>
            )}
          </View>
          {/* Personal action — single, no duplication */}
          {personalActionLabel && onPersonalAction && (
            <AnimatedPressable
              style={styles.personalActionBtn}
              scaleValue={0.97}
              onPress={onPersonalAction}
              hitSlop={{ top: 8, bottom: 8 }}
              accessibilityRole="button"
              accessibilityLabel={personalActionLabel}
            >
              <Text style={styles.personalActionText}>{personalActionLabel}</Text>
            </AnimatedPressable>
          )}
        </View>
      </AnimatedPressable>
    );
  }

  // Overlay variant — for horizontal rail usage
  return (
    <AnimatedPressable
      style={[styles.card, { width: cardWidth }]}
      scaleValue={0.98}
      activeOpacity={0.95}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={cardA11yLabel}
    >
      <View style={[styles.imageWrap, { height: imageHeight }]}>
        <CachedImage
          uri={imageUrl ?? ''}
          style={styles.image}
          containerStyle={styles.imageContainer}
          contentFit="cover"
          {...resolveAuctionCardMediaProps(coverMedia, category)}
          downscaleWidth={cardWidth}
        />
        {/* Bottom gradient — deeper for text legibility */}
        <LinearGradient
          colors={['transparent', colors.overlay, colors.shadow]}
          locations={[0.35, 0.65, 1]}
          style={styles.gradient}
        />

        <View style={styles.topRow}>
          <AuctionStateBadge state={state} compact />
          {onWatch && (
            <AnimatedPressable
              style={styles.watchBtn}
              scaleValue={0.97}
              onPress={onWatch}
              hitSlop={HitSlop.around(IconSize.sm)}
              accessibilityRole="button"
              accessibilityLabel={isWatching ? 'Stop watching' : 'Watch this auction'}
            >
              <AppIcon
                decorative
                name="eye"
                focused={isWatching}
                size={IconSize.sm}
                color={isWatching ? colors.brand : colors.textInverse}
              />
            </AnimatedPressable>
          )}
        </View>

        <View style={styles.bottomContent}>
          {brand && <Text style={styles.brand} numberOfLines={1}>{brand}</Text>}
          {/* Value leads over the media scrim too. */}
          <AuctionValueLockup
            primaryText={primaryText}
            equivalentText={equivalentText}
            state={valueState}
            scale="featured"
            tone="onMedia"
          />
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          <View style={styles.metaRow}>
            <AuctionCountdown text={countdownText} urgent={urgent} compact onMedia />
            {bidCount > 0 && (
              <Text style={styles.bidCount}>{resolveAuctionBidCountText(bidCount)}</Text>
            )}
          </View>
        </View>
      </View>
    </AnimatedPressable>
  );
}

const AuctionRunwayCard = React.memo(AuctionRunwayCardBase);
AuctionRunwayCard.displayName = 'AuctionRunwayCard';
export { AuctionRunwayCard };

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    // Wave-34 item 10 (VNT-012): the card that floats above a same-colour
    // canvas is exactly what Elevation.subtle is for — the hand-written
    // Platform.select (0.06/8 vs 0.05/6, elevations 1) drifted between the
    // published subtle and card rungs. Re-decided onto the named rung.
    ...Elevation.subtle },
  cardMetadataBelow: {
    backgroundColor: 'transparent',
    ...Elevation.none },
  imageWrap: {
    position: 'relative' },
  // Metadata-below variant: image gets its own rounding + restrained shadow
  imageWrapBelow: {
    position: 'relative',
    borderRadius: Radius.lg,
    overflow: 'hidden',
    ...Elevation.subtle },
  imageContainer: {
    borderRadius: Radius.lg,
    overflow: 'hidden' },
  image: {
    width: '100%',
    height: '100%' },
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg },
  gradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0 },
  topRow: {
    position: 'absolute',
    top: Space.smPlus,
    left: Space.smPlus,
    right: Space.smPlus,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  watchBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
  bottomContent: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: Space.mdLg,
    gap: Space.xs },
  brand: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
 },
  title: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.priceList.size,
    color: colors.textInverse,
    lineHeight: TypographyV2.priceList.lineHeight,
    marginBottom: Space.xs },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.xs },
  bidCount: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },

  // ── Metadata-below variant ──
  belowBody: {
    paddingTop: Space.md - 2,
    paddingHorizontal: Space.xxs,
    gap: Space.xs },
  belowBrand: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
 },
  belowTitle: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.priceList.size,
    color: colors.textPrimary,
    lineHeight: TypographyV2.priceList.lineHeight,
    marginBottom: Space.xxs },
  belowMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.xs },
  belowBidCount: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },
  personalActionBtn: {
    marginTop: Space.smPlus,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    alignSelf: 'flex-start' },
  personalActionText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
 } });

