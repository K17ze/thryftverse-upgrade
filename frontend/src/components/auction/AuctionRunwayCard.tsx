import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Typography, Elevation, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

/** Shared drop-shadow offset for card/image-wrap elevation on iOS.
 *  Extracted so both card variants use the same shadow geometry. */
const CARD_SHADOW_OFFSET = { width: 0, height: 2 } as const;
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AuctionStateBadge } from './AuctionStateBadge';
import { AuctionCountdown } from './AuctionCountdown';
import { AuctionValueLockup } from './AuctionValueLockup';

interface Props {
  title: string;
  imageUrl: string | null;
  brand?: string | null;
  /** 1ZE primary text e.g. "24.60 1ZE" */
  izeText: string;
  /** Local currency e.g. "£123.00" */
  localText?: string | null;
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
  izeText,
  localText,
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
  const cardA11yLabel = `${title}, ${state}${personalLabel ? `, ${personalLabel}` : ''}, ${izeText}, ${countdownText}`;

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
                scaleValue={0.9}
                onPress={onWatch}
                hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={isWatching ? 'Stop watching' : 'Watch this auction'}
              >
                <AppIcon
                  name={isWatching ? 'eye' : 'eye-outline'}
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
          <Text style={styles.belowTitle} numberOfLines={2}>{title}</Text>
          <AuctionValueLockup
            izeText={izeText}
            localText={localText}
            state={valueState}
            scale="featured"
          />
          <View style={styles.belowMetaRow}>
            <AuctionCountdown text={countdownText} urgent={urgent} compact />
            {bidCount > 0 && (
              <Text style={styles.belowBidCount}>{bidCount} {bidCount === 1 ? 'bid' : 'bids'}</Text>
            )}
          </View>
          {/* Personal action — single, no duplication */}
          {personalActionLabel && onPersonalAction && (
            <AnimatedPressable
              style={styles.personalActionBtn}
              scaleValue={0.95}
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
              scaleValue={0.9}
              onPress={onWatch}
              hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={isWatching ? 'Stop watching' : 'Watch this auction'}
            >
              <AppIcon
                name={isWatching ? 'eye' : 'eye-outline'}
                size={IconSize.sm}
                color={isWatching ? colors.brand : colors.textInverse}
              />
            </AnimatedPressable>
          )}
        </View>

        <View style={styles.bottomContent}>
          {brand && <Text style={styles.brand} numberOfLines={1}>{brand}</Text>}
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          <AuctionValueLockup
            izeText={izeText}
            localText={localText}
            state={valueState}
            scale="featured"
          />
          <View style={styles.metaRow}>
            <AuctionCountdown text={countdownText} urgent={urgent} compact onMedia />
            {bidCount > 0 && (
              <Text style={styles.bidCount}>{bidCount} {bidCount === 1 ? 'bid' : 'bids'}</Text>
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
    ...Platform.select({
      ios: { shadowColor: colors.shadow, shadowOffset: CARD_SHADOW_OFFSET, shadowOpacity: 0.06, shadowRadius: 8 },
      android: { elevation: 1 } }) },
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
    ...Platform.select({
      ios: { shadowColor: colors.shadow, shadowOffset: CARD_SHADOW_OFFSET, shadowOpacity: 0.05, shadowRadius: 6 },
      android: { elevation: 1 } }) },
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
    top: Space.sm + 2,
    left: Space.sm + 2,
    right: Space.sm + 2,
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
    padding: Space.md + 4,
    gap: Space.xs },
  brand: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
    letterSpacing: 0.2 },
  title: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.priceList.size,
    color: colors.textInverse,
    letterSpacing: -0.5,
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
    letterSpacing: 0.2 },
  belowTitle: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.priceList.size,
    color: colors.textPrimary,
    letterSpacing: -0.5,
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
    marginTop: Space.sm + 2,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    alignSelf: 'flex-start' },
  personalActionText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
    letterSpacing: 0.3 } });

