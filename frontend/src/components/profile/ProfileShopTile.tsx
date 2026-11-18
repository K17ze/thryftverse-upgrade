import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { SharedTransitionView } from '../SharedTransitionView';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, GlyphShadow, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SupportedCurrencyCode } from '../../constants/currencies';
import { CurrencyDisplayMode } from '../../utils/currency';
import { findListingMediaRecord, isVideoUri, getCategoryFocalPoint } from '../../utils/media';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingApiItem } from '../../services/listingsApi';

type PriceFormatter = (
  fiatAmount: number,
  sourceCurrency?: SupportedCurrencyCode,
  options?: { displayMode?: CurrencyDisplayMode; fiatFractionDigits?: number }
) => string;

interface ProfileShopTileProps {
  item: ListingApiItem;
  isSold: boolean;
  onPress: () => void;
  formatPrice: PriceFormatter;
  cardWidth: number;
  cardHeight: number;
}

/**
 * Shop tile — feed grammar on the profile grid: a square, media-only cell in
 * the edge-to-edge 3-column mosaic with the shared Radius.xl (16) media
 * corner and an 8pt (`Space.sm`) inter-cell gap. No price or brand caption
 * under the tile — the garment is the label; price lives on the PDP and in
 * the accessibility label so screen-reader users still get it.
 * Sold treatment: quiet lower-edge marker, not an aggressive all-caps stamp —
 * the image stays readable and sold reads as history, not a disabled state.
 * Pinned/featured listings show a small pin glyph in the top-left corner.
 * Video-backed tiles carry a play glyph so motion inventory reads honestly
 * (Depop: "Product has video" / `ic_sold` badge grammar).
 */
const ProfileShopTile = React.memo(function ProfileShopTile({
  item,
  isSold,
  onPress,
  formatPrice,
  cardWidth,
  cardHeight }: ProfileShopTileProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const showSold = isSold || item.status === 'sold';

  // Canonical media record for the rendered cover — supplies the pipeline
  // blurhash/LQIP placeholder, authored focal crop and the derivatives
  // rendition ladder, so tiles never flash a bare grey rect and garments
  // are art-directed rather than centre-cropped (same contract as the
  // owner ClosetGridItem).
  const imageUri = item.images?.[0] ?? item.imageUrl ?? '';
  const hasImage = imageUri.length > 0;
  const primaryMedia = findListingMediaRecord(item.media, imageUri);
  const coverIsVideo = primaryMedia ? primaryMedia.kind === 'video' : isVideoUri(imageUri);
  const coverUri = coverIsVideo ? (primaryMedia?.poster ?? imageUri) : imageUri;
  // A record's kind describes the source URI. A verified video poster is
  // itself an image; when no poster exists, preserve the source kind so an
  // opaque canonical video URL still reaches the video renderer.
  const coverMediaKind = coverIsVideo && !primaryMedia?.poster ? 'video' : 'image';
  const isFeatured = item.featured === true;
  const priceText = formatPrice(item.priceGbp, 'GBP', { displayMode: 'fiat' });
  // Media-only mosaic means the price is not visible — it belongs in the
  // accessibility label instead, alongside the sold/pinned state (Depop
  // tile grammar: "Item N of M · Product is sold · Product has video").
  const a11yLabel = [
    isFeatured
      ? t('tile.openListingPinnedA11y', { title: item.title })
      : t('tile.openListingA11y', { title: item.title }),
    priceText,
    showSold ? t('tile.sold') : null,
    coverIsVideo ? t('tile.hasVideo') : null,
  ].filter(Boolean).join(', ');
  return (
    <AnimatedPressable
      style={[styles.gridCard, { width: cardWidth }]}
      activeOpacity={0.9}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('tile.opensListingHint')}
    >
      <SharedTransitionView
        style={[styles.gridImageWrap, { width: cardWidth, height: cardHeight }]}
        sharedTransitionTag={`image-${item.id}-0`}
      >
        {hasImage ? (
          <CachedImage
            uri={coverUri}
            mediaKind={coverMediaKind}
            style={styles.gridImage}
            containerStyle={{ width: '100%', height: '100%' }}
            contentFit="cover"
            blurhash={primaryMedia?.blurhash ?? undefined}
            previewUri={primaryMedia?.blurhash ? undefined : (primaryMedia?.lqip ?? undefined)}
            focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.subcategory || item.category)}
            derivatives={coverIsVideo ? undefined : primaryMedia?.derivatives}
            downscaleWidth={cardWidth}
          />
        ) : (
          <View style={styles.imagePlaceholder}>
            <AppIcon name="shirt-outline" size="sm" color="textMuted" decorative />
          </View>
        )}
        {/* Pinned/featured indicator — small pin glyph, top-left corner */}
        {isFeatured ? (
          <View style={styles.pinnedBadge} pointerEvents="none">
            <AppIcon name="pin" variant="filled" size="micro" color="scrimTextPrimary" decorative />
          </View>
        ) : null}
        {/* Video glyph — honest media type, bottom-right, no label */}
        {coverIsVideo ? (
          <View style={styles.videoBadge} pointerEvents="none">
            <AppIcon concept="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
          </View>
        ) : null}
        {/* Quiet lower-edge sold marker — real short fade, image stays readable */}
        {showSold ? (
          <>
            <LinearGradient
              colors={['transparent', 'rgba(0,0,0,0.45)']}
              style={styles.soldFade}
              pointerEvents="none"
            />
            <View style={styles.soldLabelWrap}>
              <Text style={styles.soldText}>{t('tile.sold')}</Text>
            </View>
          </>
        ) : null}
      </SharedTransitionView>
    </AnimatedPressable>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // Radius.xl media corner — the feed pin grammar every profile grid tile
  // now shares (Pinterest `pin_radius` = 16dp). The card owns the 8pt row
  // gap so horizontal and vertical spacing read identically.
  gridCard: { marginBottom: Space.sm },
  gridImageWrap: {
    overflow: 'hidden',
    position: 'relative',
    borderRadius: Radius.xl },
  gridImage: { width: '100%', height: '100%' },
  // Restrained placeholder for listings with no image — surfaceAlt fill with a
  // category glyph. Never a broken-image tile; never a grey card shell that
  // competes with real media tiles in the grid (M7).
  imagePlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt },
  // Pinned/featured indicator — small dark pill with pin glyph, top-left.
  // Subtle scrim backing for legibility over any image.
  pinnedBadge: {
    position: 'absolute',
    top: Space.xsSm,
    left: Space.xsSm,
    width: Space.mdLg,
    height: Space.mdLg,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  videoBadge: {
    position: 'absolute',
    right: Space.xsSm,
    bottom: Space.xsSm,
    width: Space.md + Space.xxs,
    height: Space.md + Space.xxs,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  // Real short fade from bottom — no hard translucent rectangle
  soldFade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: Space.xlXxl + Space.xs },
  soldLabelWrap: {
    position: 'absolute',
    bottom: Space.xsSm,
    left: Space.sm },
  soldText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    ...GlyphShadow.label,
    textShadowColor: colors.shadow } });
}

export { ProfileShopTile };
