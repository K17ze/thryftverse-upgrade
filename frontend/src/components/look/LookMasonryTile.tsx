import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet, Pressable, Text, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Typography, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useRenderTrace } from '../../performance/renderTrace';
import { isLookVideo, isLookCarousel, isLookMultiLayer } from '../../utils/lookTemplates';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { LookApiItem } from '../../services/looksApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface LookMasonryTileProps {
  look: LookApiItem;
  onPress: (lookId: string) => void;
  /** Aspect ratio (width/height) for the tile. Defaults to 4/5. */
  aspectRatio?: number;
  testID?: string;
  /** Visual variant: 'default' shows caption/creator overlay; 'explore' is
   *  Media-only with small media-type badges, no text. */
  variant?: 'default' | 'explore';
  /** Rendered tile width in dp. When provided, the cover is delivered through
   *  the same resolution ladder as the discovery feed (derivative/CDN resize)
   *  instead of pulling a full-resolution original into a ~120-190pt slot. */
  tileWidth?: number;
}

function LookMasonryTileImpl({
  look,
  onPress,
  aspectRatio = 4 / 5,
  testID,
  variant = 'default',
  tileWidth }: LookMasonryTileProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, variant), [colors, variant]);
  useRenderTrace('LookMasonryTile', { lookId: look.id, aspectRatio, variant });
  const { t } = useAppTranslation('looks');

  const creator = look.creator.username ?? t('detail.unknownCreator');
  const caption = look.caption || look.title || '';
  const tileA11yLabel = caption
    ? t('tile.a11yWithCaption', { caption, handle: creator })
    : t('tile.a11yLabel', { handle: `@${creator}`, verified: '' });
  const hasItems = look.tags.length > 0;
  const isVideo = isLookVideo(look);
  const isCarousel = isLookCarousel(look);
  const isMultiLayer = isLookMultiLayer(look);

  const handlePress = useCallback(() => onPress(look.id), [onPress, look.id]);

  // ── Explore variant: media is the label ──────────────
  // No text overlays. Small media-type badges top-right. Pricetag badge
  // bottom-right. Tighter radius for discovery density.
  if (variant === 'explore') {
    return (
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={tileA11yLabel}
        accessibilityHint={t('tile.openHint')}
        style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
        testID={testID}
      >
        <View style={[styles.imageWrap, { aspectRatio }]}>
          <CachedImage
            uri={isVideo ? (look.posterUrl ?? look.mediaUrl) : look.mediaUrl}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            priority="high"
            // Server-truth placeholder + resolution ladder, the same contract
            // the discovery feed ships: blurhash/LQIP on first paint (never a
            // blank or grey slot), the authored crop anchor, and a delivery
            // rendition sized to the tile instead of a full-res original.
            blurhash={look.blurhash ?? undefined}
            previewUri={look.lqip ?? undefined}
            focalPoint={look.focalPoint ?? undefined}
            downscaleWidth={tileWidth}
          />

          {/* Media-type badge — bare glyph top-right with drop-shadow for
              legibility over varying imagery. No chip/pill background —
              Use bare glyphs, not contained badges.
              Video → play icon, Carousel → stacked-layers icon,
              Multi-layer collage → layers icon. Single image → no badge. */}
          {(isVideo || isCarousel || isMultiLayer) && (
            <View style={styles.mediaBadge}>
              <AppIcon
                name={isVideo ? 'play' : isCarousel ? 'copy' : 'layers'}
                size={IconSize.sm}
                color={styles.mediaBadgeIcon.color}
                focused={true}
                opticalCenter={true}
                accessible={false}
              />
            </View>
          )}

          {/* Shoppable marker — bare glyph bottom-right with drop-shadow.
              No chip background — the glyph alone is the signal. */}
          {hasItems && (
            <View style={styles.pricetagBadgeExplore}>
              <AppIcon
                name="pricetag"
                size={IconSize.xs}
                color={styles.pricetagBadgeIcon.color}
                focused={true}
                accessible={false}
              />
            </View>
          )}
        </View>
      </Pressable>
    );
  }

  // ── Default variant: caption/creator overlay on gradient scrim ──────────
  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={tileA11yLabel}
      accessibilityHint={t('tile.openHint')}
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
      testID={testID}
    >
      <View style={[styles.imageWrap, { aspectRatio }]}>
        <CachedImage
          uri={isVideo ? (look.posterUrl ?? look.mediaUrl) : look.mediaUrl}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          priority="normal"
          // Server-truth placeholder + resolution ladder (see explore variant).
          blurhash={look.blurhash ?? undefined}
          previewUri={look.lqip ?? undefined}
          focalPoint={look.focalPoint ?? undefined}
          downscaleWidth={tileWidth}
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.5)']}
          locations={[0.5, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {hasItems && (
          <View style={styles.pricetagBadge}>
            <AppIcon
              name="pricetag"
              size={IconSize.xs}
              color={colors.mediaOverlayText}
              focused={true}
              accessible={false}
              style={{ textShadowColor: colors.mediaOverlayScrim, textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } } as TextStyle}
            />
          </View>
        )}
        {(caption || creator) && (
          <View style={styles.captionWrap}>
            {caption ? (
              <Text style={styles.caption} numberOfLines={2}>{caption}</Text>
            ) : null}
            <Text style={styles.creator} numberOfLines={1}>@{creator}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

export const LookMasonryTile = React.memo(LookMasonryTileImpl);

const createStyles = (colors: ThemeColors, variant: 'default' | 'explore') => {
  const isExplore = variant === 'explore';
  return StyleSheet.create({
    tile: {
      borderRadius: isExplore ? Radius.md : Radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    tilePressed: {
      opacity: 0.9 },
    imageWrap: {
      width: '100%',
      overflow: 'hidden' },

    // ── Default variant styles ──
    pricetagBadge: {
      position: 'absolute',
      top: Space.sm,
      right: Space.sm },
    captionWrap: {
      position: 'absolute',
      left: Space.sm,
      right: Space.sm,
      bottom: Space.sm },
    caption: {
      color: colors.mediaOverlayText,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight },
    creator: {
      color: colors.scrimTextSecondary,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs },

    // ── Explore variant styles ──
    // Media badge: bare glyph, top-right. No chip/pill background —
    // Use bare glyphs with drop-shadow for legibility.
    // textShadow uses colors.mediaOverlayScrim (dark scrim token) for legibility over
    // varying imagery in both themes.
    mediaBadge: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs,
      textShadowColor: colors.mediaOverlayScrim,
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 3 },
    mediaBadgeIcon: {
      color: colors.mediaOverlayText },
    // Pricetag badge for explore: bare glyph, bottom-right.
    pricetagBadgeExplore: {
      position: 'absolute',
      bottom: Space.xs,
      right: Space.xs,
      textShadowColor: colors.mediaOverlayScrim,
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 3 },
    pricetagBadgeIcon: {
      color: colors.mediaOverlayText } });
};
