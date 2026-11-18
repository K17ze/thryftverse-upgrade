import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { SharedTransitionView } from '../SharedTransitionView';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, GlyphShadow, HitSlop, Radius, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { GRID_COLS } from '../../hooks/myprofile';
import { findListingMediaRecord, isVideoUri, getCategoryFocalPoint } from '../../utils/media';
import type { Listing } from '../../domain';

export interface ClosetGridItemProps {
  item: Listing;
  index: number;
  cardHeight: number;
  isReorderMode: boolean;
  isFeatured: boolean;
  featuredRank: number;
  priceLabel: string;
  onPress: () => void;
  onTogglePin: () => void;
  onShiftLeft: () => void;
  onShiftRight: () => void;
}

/**
 * Single closet-grid cell — listing media with pinned badge, sold overlay and
 * reorder-mode controls (rank badge, pin toggle, shift arrows). Feed grammar:
 * Radius.xl media corner with an 8pt (`Space.sm`) cell gap, no caption row —
 * the price rides in the accessibility label instead.
 * Extracted from MyProfileScreen's renderListingItem; FlashList tuning stays
 * in ClosetGrid.
 */
export function ClosetGridItem({
  item,
  index,
  cardHeight,
  isReorderMode,
  isFeatured,
  featuredRank,
  priceLabel,
  onPress,
  onTogglePin,
  onShiftLeft,
  onShiftRight }: ClosetGridItemProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const { width: windowWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const colIndex = index % GRID_COLS;

  // Canonical media record for the rendered cover — supplies the pipeline
  // blurhash/LQIP placeholder and authored focal point so the tile never
  // flashes a bare grey rect while the image loads. Matched by delivery
  // URI or its explicit alias. Never substitute another image's metadata.
  const coverUri = item.images?.[0] ?? '';
  const primaryMedia = findListingMediaRecord(item.media, coverUri);
  // A sized image rendition must never replace a playable video source.
  const coverIsVideo = primaryMedia ? primaryMedia.kind === 'video' : isVideoUri(coverUri);
  const renderedUri = coverIsVideo ? (primaryMedia?.poster ?? coverUri) : coverUri;
  // The source record's kind does not describe its poster. Keep a poster on
  // the image path, while preserving video for an opaque original source.
  const renderedMediaKind = coverIsVideo && !primaryMedia?.poster ? 'video' : 'image';

  return (
    <View
      style={{
        // Edge-to-edge mosaic: outer columns touch the screen edge, inner
        // gutters split `Space.sm` evenly so the inter-cell gap is exactly
        // 8pt — the same media grammar the feed ships.
        paddingLeft: colIndex === 0 ? 0 : Space.xs,
        paddingRight: colIndex === GRID_COLS - 1 ? 0 : Space.xs,
        paddingBottom: Space.sm,
      }}
    >
      <AnimatedPressable
        style={styles.gridCard}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={
          tt('listings.manageA11y', { title: item.title, price: priceLabel }) +
          (isFeatured ? `, ${tt('listings.tilePinned')}` : '') +
          (item.isSold ? `, ${tt('listings.sold')}` : '')
        }
      >
        <SharedTransitionView
          style={[styles.gridImageWrap, { height: cardHeight }]}
          sharedTransitionTag={`image-${item.id}-0`}
        >
          <CachedImage
            uri={renderedUri}
            mediaKind={renderedMediaKind}
            style={styles.gridImage}
            containerStyle={{ width: '100%', height: '100%' }}
            contentFit="cover"
            blurhash={primaryMedia?.blurhash ?? undefined}
            previewUri={primaryMedia?.blurhash ? undefined : (primaryMedia?.lqip ?? undefined)}
            // Authored focal point from the media contract wins; the
            // category heuristic is the fallback when the record carries none.
            focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.subcategory || item.category)}
            derivatives={coverIsVideo ? undefined : primaryMedia?.derivatives}
            downscaleWidth={Math.floor(windowWidth / GRID_COLS)}
          />
          {isFeatured ? (
            <View style={styles.pinnedBadge} pointerEvents="none">
              <AppIcon name="pin" variant="filled" size="micro" color="scrimTextPrimary" decorative />
            </View>
          ) : null}
          {item.isSold ? (
            <>
              <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.45)']}
                style={styles.soldFade}
                pointerEvents="none"
              />
              <View style={styles.soldLabelWrap} pointerEvents="none">
                <Text style={styles.soldText}>{tt('listings.sold')}</Text>
              </View>
            </>
          ) : null}

          {/* ── Reorder-mode controls ── */}
          {isReorderMode ? (
            <View style={styles.reorderOverlay} pointerEvents="box-none">
              {/* Rank badge for featured items */}
              {isFeatured ? (
                <View style={styles.rankBadge} pointerEvents="none">
                  <Text
                    style={styles.rankBadgeText}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                  >
                    {featuredRank}
                  </Text>
                </View>
              ) : null}

              {/* Pin/unpin toggle — top-right */}
              <Pressable
                style={styles.reorderPinBtn}
                onPress={onTogglePin}
                accessibilityRole="button"
                accessibilityLabel={isFeatured ? tt('listings.unpin') : tt('listings.pin')}
                hitSlop={HitSlop.around(Control.chrome)}
              >
                <View style={styles.reorderPinVisible}>
                  <AppIcon
                    name="pin"
                    variant={isFeatured ? 'filled' : 'outline'}
                    size="sm"
                    color="scrimTextPrimary"
                    decorative
                  />
                </View>
              </Pressable>

              {/* Shift arrows — bottom-center for featured items */}
              {isFeatured ? (
                <View style={styles.reorderShiftRow} pointerEvents="box-none">
                  <Pressable
                    style={styles.reorderShiftBtn}
                    onPress={onShiftLeft}
                    accessibilityRole="button"
                    accessibilityLabel={tt('listings.shiftLeft')}
                    hitSlop={HitSlop.around(Control.chrome)}
                  >
                    <View style={styles.reorderShiftVisible}>
                      <AppIcon concept="chevron-left" size="sm" color="scrimTextPrimary" decorative />
                    </View>
                  </Pressable>
                  <Pressable
                    style={styles.reorderShiftBtn}
                    onPress={onShiftRight}
                    accessibilityRole="button"
                    accessibilityLabel={tt('listings.shiftRight')}
                    hitSlop={HitSlop.around(Control.chrome)}
                  >
                    <View style={styles.reorderShiftVisible}>
                      <AppIcon concept="chevron-right" size="sm" color="scrimTextPrimary" decorative />
                    </View>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </SharedTransitionView>
      </AnimatedPressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    gridCard: {},
    // Radius.xl media corner — the feed pin grammar (Pinterest `pin_radius`
    // = 16dp), shared by every profile grid tile.
    gridImageWrap: {
      overflow: 'hidden',
      position: 'relative',
      borderRadius: Radius.xl },
    pinnedBadge: {
      position: 'absolute',
      top: Space.xsSm,
      left: Space.xsSm,
      width: Space.mdLg,
      height: Space.mdLg,
      borderRadius: RadiusRoleValue.pillAvatar,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    // ── G4: Reorder-mode overlay controls ──
    reorderOverlay: {
      ...StyleSheet.absoluteFill,
      zIndex: 4 },
    rankBadge: {
      position: 'absolute',
      top: Space.xsSm,
      left: Space.xsSm,
      minWidth: Space.mdLg,
      height: Space.mdLg,
      paddingHorizontal: Space.xsSm,
      borderRadius: RadiusRoleValue.pillAvatar,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    rankBadgeText: {
      // 12pt floor — meta is the smallest published role.
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      fontVariant: ['tabular-nums'] as ['tabular-nums'],
      color: colors.scrimTextPrimary },
    reorderPinBtn: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs },
    reorderPinVisible: {
      width: Control.chrome,
      height: Control.chrome,
      borderRadius: RadiusRoleValue.elevatedPanel,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    reorderShiftRow: {
      position: 'absolute',
      bottom: Space.xsSm,
      left: 0,
      right: 0,
      flexDirection: 'row',
      justifyContent: 'center',
      gap: Space.xs },
    reorderShiftBtn: {},
    reorderShiftVisible: {
      width: Control.chrome,
      height: Control.chrome,
      borderRadius: RadiusRoleValue.elevatedPanel,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    gridImage: {
      width: '100%',
      height: '100%' },
    // Quiet lower-edge sold fade — same grammar as the public shop tile,
    // so sold reads as historical state rather than a disabled scrim.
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
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.scrimTextPrimary,
      ...GlyphShadow.label,
      textShadowColor: colors.shadow } });
}
