import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { SharedTransitionView } from '../SharedTransitionView';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, GlyphShadow, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { GRID_COLS, GRID_GAP } from '../../hooks/myprofile';
import { isVideoUri, getCategoryFocalPoint } from '../../utils/media';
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
 * reorder-mode controls (rank badge, pin toggle, shift arrows). Depop shop
 * grammar (`item_grid_square_product`): square media-only cell, 2pt gutter,
 * no caption row — the price rides in the accessibility label instead.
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
  // URI first, then the first image record (same order ProductDiscoveryTile
  // uses).
  const coverUri = item.images?.[0] ?? '';
  const primaryMedia = (item.media ?? []).find(
    (m) => m.uri === coverUri || m.url === coverUri,
  ) ?? (item.media ?? []).find((m) => m.kind === 'image') ?? null;
  // A sized image rendition must never replace a playable video source.
  const coverIsVideo = isVideoUri(coverUri);

  return (
    <View
      style={{
        // Edge-to-edge mosaic: outer columns touch the screen edge, inner
        // gutters split GRID_GAP evenly so the inter-cell gap is exactly 2pt.
        paddingLeft: colIndex === 0 ? 0 : GRID_GAP / 2,
        paddingRight: colIndex === GRID_COLS - 1 ? 0 : GRID_GAP / 2,
        paddingBottom: GRID_GAP,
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
            uri={coverUri}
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
              <Ionicons name="pin" size={12} color={colors.scrimTextPrimary} aria-hidden={true} />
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
                    maxFontSizeMultiplier={1.3}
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
                hitSlop={HitSlop.around(16)}
              >
                <View style={styles.reorderPinVisible}>
                  <Ionicons
                    name={isFeatured ? 'pin' : 'pin-outline'}
                    size={16}
                    color={colors.scrimTextPrimary}
                    aria-hidden={true}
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
                    hitSlop={{ top: HitSlop.around(16), bottom: HitSlop.around(16), left: 4, right: 4 }}
                  >
                    <View style={styles.reorderShiftVisible}>
                      <Ionicons name="chevron-back" size={16} color={colors.scrimTextPrimary} aria-hidden={true} />
                    </View>
                  </Pressable>
                  <Pressable
                    style={styles.reorderShiftBtn}
                    onPress={onShiftRight}
                    accessibilityRole="button"
                    accessibilityLabel={tt('listings.shiftRight')}
                    hitSlop={HitSlop.around(16)}
                  >
                    <View style={styles.reorderShiftVisible}>
                      <Ionicons name="chevron-forward" size={16} color={colors.scrimTextPrimary} aria-hidden={true} />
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
    // Square corners — the 2pt mosaic butts cells edge-to-edge; a radius
    // would notch the media wall (Depop shop tiles are square).
    gridImageWrap: {
      overflow: 'hidden',
      position: 'relative' },
    pinnedBadge: {
      position: 'absolute',
      top: 6,
      left: 6,
      width: 20,
      height: 20,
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
      top: 6,
      left: 6,
      minWidth: 20,
      height: 20,
      paddingHorizontal: 5,
      borderRadius: RadiusRoleValue.pillAvatar,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    rankBadgeText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: FontFamily.bold,
      fontVariant: ['tabular-nums'] as ['tabular-nums'],
      color: colors.scrimTextPrimary },
    reorderPinBtn: {
      position: 'absolute',
      top: 4,
      right: 4 },
    reorderPinVisible: {
      width: Space.xl - 2,
      height: Space.xl - 2,
      borderRadius: RadiusRoleValue.elevatedPanel,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    reorderShiftRow: {
      position: 'absolute',
      bottom: 6,
      left: 0,
      right: 0,
      flexDirection: 'row',
      justifyContent: 'center',
      gap: Space.xs },
    reorderShiftBtn: {},
    reorderShiftVisible: {
      width: Space.xl - 2,
      height: Space.xl - 2,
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
      height: 44 },
    soldLabelWrap: {
      position: 'absolute',
      bottom: 6,
      left: Space.sm },
    soldText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      letterSpacing: 0.2,
      color: colors.scrimTextPrimary,
      ...GlyphShadow.label,
      textShadowColor: colors.shadow } });
}
