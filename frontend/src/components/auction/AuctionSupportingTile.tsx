import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AspectRatio, Radius, Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { resolveAuctionCardMediaProps } from './auctionCardMedia';
import type { AuctionCoverMedia } from '../../services/marketApi';
import { AuctionValueLockup } from './AuctionValueLockup';

interface Props {
  title: string;
  imageUrl: string | null;
  /** Brand name shown above the title for card hierarchy completeness */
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
  timeText: string;
  state: 'live' | 'upcoming' | 'ended';
  viewerState?: 'leading' | 'outbid' | 'watching' | 'not_participating' | 'won' | 'lost' | 'seller';
  onPress: () => void;
  /** Card width override */
  cardWidth?: number;
}

function AuctionSupportingTileBase({
  title,
  imageUrl,
  brand,
  category,
  coverMedia,
  primaryText,
  equivalentText,
  valueState = 'current',
  timeText,
  state,
  viewerState,
  onPress,
  cardWidth }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <AnimatedPressable
      style={[styles.card, cardWidth ? { width: cardWidth } : null]}
      scaleValue={0.97}
      activeOpacity={0.95}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${brand ? brand + ', ' : ''}${title}, ${primaryText}, ${timeText}`}
    >
      <View style={styles.imageWrap}>
        <CachedImage
          uri={imageUrl ?? ''}
          style={styles.image}
          containerStyle={styles.imageContainer}
          contentFit="cover"
          {...resolveAuctionCardMediaProps(coverMedia, category)}
          downscaleWidth={cardWidth}
        />
        {/* Single live dot only */}
        {state === 'live' && (
          <View style={styles.liveDot} />
        )}
        {/* Outbid marker — single, compact */}
        {viewerState === 'outbid' && (
          <View style={styles.outbidDot} />
        )}
      </View>
      <View style={styles.body}>
        {brand && <Text style={styles.brand} numberOfLines={1}>{brand}</Text>}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <AuctionValueLockup
          primaryText={primaryText}
          equivalentText={equivalentText}
          state={valueState}
          scale="supporting"
        />
        <Text style={styles.time} numberOfLines={1}>{timeText}</Text>
      </View>
    </AnimatedPressable>
  );
}

const AuctionSupportingTile = React.memo(AuctionSupportingTileBase);
AuctionSupportingTile.displayName = 'AuctionSupportingTile';
export { AuctionSupportingTile };

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: 'transparent' },
  imageWrap: {
    position: 'relative',
    // Portrait crop — the app's published media grammar (every non-square media
    // pair in the reference packages is taller than wide). This tile used to
    // draw AspectRatio.landscape: the only wider-than-tall media on the
    // surface, sitting beside a portrait featured card and portrait grid cards.
    aspectRatio: AspectRatio.portrait,
    borderRadius: Radius.lg,
    overflow: 'hidden' },
  imageContainer: {
    borderRadius: Radius.lg,
    overflow: 'hidden' },
  image: {
    width: '100%',
    height: '100%' },
  liveDot: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    backgroundColor: colors.danger },
  outbidDot: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    backgroundColor: colors.danger },
  body: {
    paddingTop: Space.xs,
    gap: Space.xxs },
  brand: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
 },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textPrimary,
    lineHeight: TypographyV2.meta.lineHeight },
  time: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] } });
