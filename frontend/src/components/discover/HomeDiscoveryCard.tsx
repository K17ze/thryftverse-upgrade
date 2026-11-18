/** Media-led commerce tile. Likes and collection saves are separate actions. */
import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { DiscoveryMediaPager } from './DiscoveryMediaPager';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  type TextStyle } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { SharedTransitionView } from '../SharedTransitionView';
import { DoubleTapHeart } from '../DoubleTapHeart';
import { MediaPreview as CanonicalMediaPreview } from '../MediaPreview';
import { useStore } from '../../store/useStore';
import { useHaptic } from '../../hooks/useHaptic';
import { useProductSave } from '../../hooks/useProductSave';
import { SaveToCollectionModal } from '../ui/SaveToCollectionModal';
import { recordPromotionClick } from '../../services/promotionsApi';
import { Space, FontFamily, GlyphShadow, Radius } from '../../theme/designTokens';
import { IconHitTarget } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FormatPriceFn = (...args: any[]) => string;

interface HomeDiscoveryCardProps {
  item: HomeDiscoveryItemVM;
  tileWidth: number;
  formatPrice: FormatPriceFn;
  onPress: (routeId: string | undefined, initialMediaUri?: string) => void;
  onLongPress: (item: HomeDiscoveryItemVM) => void;
  /** Viewability-driven playback: only the most-visible video plays. */
  shouldPlay?: boolean;
}

export const HomeDiscoveryCard = React.memo(function HomeDiscoveryCard({
  item,
  tileWidth,
  formatPrice,
  onPress,
  onLongPress,
  shouldPlay = false }: HomeDiscoveryCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const setWishlisted = useStore((state) => state.setWishlisted);
  const isWishlisted = useStore((state) =>
    item.routeId ? state.isWishlisted(item.routeId) : false
  );
  const haptic = useHaptic();
  const [organizing, setOrganizing] = React.useState(false);
  const organize = React.useCallback(() => setOrganizing(true), []);
  const { saved, pending: savePending, toggle: toggleSaved } = useProductSave(item.routeId, organize);
  React.useEffect(() => { setOrganizing(false); }, [item.routeId]);

  const hasGallery = (item.gallery?.length ?? 0) > 1;
  const sharedTag = !hasGallery && item.media.kind === 'image' && item.routeId
    ? `image-${item.routeId}-0`
    : undefined;

  const mediaHeight = Math.round(tileWidth * item.aspectRatio);

  const handleDoubleTapLike = React.useCallback(() => {
    if (item.routeId && !isWishlisted) {
      // Double-tap adds a like; the bookmark owns collection saves.
      void setWishlisted(item.routeId, true).catch(() => undefined);
      haptic.patterns.like();
    }
  }, [item.routeId, isWishlisted, setWishlisted, haptic]);

  const handleSavePress = (event?: { stopPropagation: () => void }) => {
    event?.stopPropagation();
    void toggleSaved();
  };

  // Paid-placement tap-through — record the click for seller stats, then
  // navigate. Fire-and-forget; analytics never blocks the press.
  const handleTilePress = React.useCallback((initialMediaUri?: string) => {
    if (item.promotionId) recordPromotionClick(item.promotionId);
    if (initialMediaUri === undefined) {
      onPress(item.routeId);
    } else {
      onPress(item.routeId, initialMediaUri);
    }
  }, [item.promotionId, item.routeId, onPress]);

  const formattedPrice = formatPrice(
    item.price.currentMinor / 100,
    item.price.currency,
    { displayMode: 'fiat' },
  );
  const formattedOriginalPrice = item.price.originalMinor
    ? formatPrice(item.price.originalMinor / 100, item.price.currency, {
        displayMode: 'fiat' })
    : null;

  const accessibilityLabel = [
    item.identity.primary,
    formattedPrice,
    item.price.originalMinor ? `was ${formattedOriginalPrice}` : '',
    item.context?.text ?? '',
    item.likes > 10 ? `${item.likes} likes` : '',
    saved ? 'saved' : '',
  ]
    .filter(Boolean)
    .join(', ');

  // Social proof: show likes count only for items with significant
  // engagement (> 10 likes) to avoid noise on low-engagement tiles.
  // 2026 research: subtle social proof below price drives discovery
  // engagement without cluttering the tile.
  const showLikes = item.likes > 10;
  const likesLabel = showLikes
    ? item.likes > 999
      ? `${(item.likes / 1000).toFixed(1)}k likes`
      : `${item.likes} likes`
    : null;

  return (
    <View style={[styles.card, { width: tileWidth }]}>
      <AnimatedPressable
        style={styles.pressable}
        accessible={!hasGallery}
        onPress={() => handleTilePress()}
        onLongPress={() => onLongPress(item)}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityHint="Opens item details. Long press to preview this listing"
      >
        {/* ── Media section ── */}
        <View style={[styles.mediaWrap, { height: mediaHeight }]}>
          <DoubleTapHeart
            isLiked={isWishlisted}
            onLike={handleDoubleTapLike}
          >
            <SharedTransitionView
              style={styles.sharedMedia}
              sharedTransitionTag={sharedTag}
            >
              {item.gallery && item.gallery.length > 1 ? (
                <DiscoveryMediaPager key={`${item.routeId}:${tileWidth}:${item.gallery.map((media) => media.uri).join('|')}`}
                  media={item.gallery} width={tileWidth} height={mediaHeight} title={item.identity.primary} onOpen={handleTilePress}
                  onLongPress={() => onLongPress(item)} />
              ) : item.media.uri ? (
                <CanonicalMediaPreview
                  uri={item.media.uri}
                  mediaKind={item.media.kind}
                  // BlurHash wins when the pipeline produced one; the 20px
                  // LQIP is the placeholder fallback, matching the
                  // ProductDiscoveryTile contract. Video tiles keep their
                  // poster frame as the preview.
                  posterUri={item.media.posterUri ?? (item.media.blurhash ? undefined : item.media.lqip)}
                  blurhash={item.media.blurhash}
                  style={styles.media}
                  shouldPlay={shouldPlay}
                  contentFit="cover"
                  focalPoint={item.media.focalPoint}
                  isVisible
                  showPlayBadge
                  downscaleWidth={Math.round(tileWidth)}
                  derivatives={item.media.derivatives}
                />
              ) : (
                <View style={styles.mediaPlaceholder}>
                  <AppIcon concept="image" size="lg" color="textMuted" decorative />
                  <Text style={styles.mediaPlaceholderText}>Photo unavailable</Text>
                </View>
              )}
            </SharedTransitionView>
          </DoubleTapHeart>

          {/* Bottom scrim + on-image price — DEP-008/011/014: the references
              reserve no permanent text height for money; the price rides the
              media on a bottom gradient (8dp side inset, 10dp off the bottom
              edge — both published Space rungs), with the discount encoded as
              the fixed 12dp price-tag glyph beside the struck-through original
              (DEP-010 `discountPriceTagSmall`). Same grammar the discovery
              tile and the closet mosaic paint. */}
          <LinearGradient
            colors={['transparent', colors.mediaOverlayScrim]}
            locations={[0.5, 1]}
            style={styles.bottomScrim}
            pointerEvents="none"
          />
          <View style={[styles.priceOverlay, hasGallery && styles.priceOverlayClearPager]} pointerEvents="none">
            <View style={styles.priceRowOnMedia}>
              {formattedOriginalPrice ? (
                // The reference's small sale tag — a fixed micro price-tag
                // glyph inline in the price row, beside the struck-through
                // original (DEP-010 `discountPriceTagSmall` / DEP-014
                // `saleIcon` 12×12). Never a corner badge, never a
                // fabricated percentage.
                <AppIcon concept="tag" variant="filled" size="micro" color="danger" decorative />
              ) : null}
              <Text style={styles.priceOnMedia} numberOfLines={1}>
                {formattedPrice}
              </Text>
              {formattedOriginalPrice && (
                <Text style={styles.priceWasOnMedia} numberOfLines={1}>
                  {formattedOriginalPrice}
                </Text>
              )}
            </View>
          </View>

          {/* Save glyph — 48pt transparent hit area (DEP-012/DEP-063), 24pt
              visible icon, no resting plate */}
          <Pressable
            onPress={handleSavePress}
            onLongPress={(event) => { event.stopPropagation(); organize(); }}
            disabled={savePending}
            style={({ pressed }) => [styles.saveButton, { opacity: savePending ? 0.6 : pressed ? 0.7 : 1 }]}
            accessibilityLabel={savePending ? 'Updating Saved' : saved ? 'Remove from Saved' : 'Save item'}
            accessibilityRole="button"
            accessibilityState={{ selected: saved, busy: savePending, disabled: savePending }}
            accessibilityHint="Long press to organize in a collection"
          >
            {savePending ? <ActivityIndicator size="small" color={colors.scrimTextPrimary} /> : (
            <AppIcon
              concept="save"
              focused={saved}
              // DEP-012's measured card glyph is 24dp — `lg` is the scale's
              // 24pt stop; the 48dp pad stays on the wrapping Pressable.
              size="lg"
              color="scrimTextPrimary"
              glyphStyle={styles.saveGlyph}
              decorative
            />
            )}
          </Pressable>

        </View>

        {/* ── Identity below media — the price now rides the media itself
            (DEP-008/011/014), so this block keeps disclosure + identity +
            context only. ── */}
        <View style={styles.meta} accessible={hasGallery} accessibilityRole={hasGallery ? 'button' : undefined}
            accessibilityLabel={hasGallery ? accessibilityLabel : undefined} onAccessibilityTap={() => handleTilePress()}>
            {/* Paid-placement disclosure — server-stamped verbatim. Quiet
                meta label above identity; never synthesised from promoted. */}
            {item.disclosure ? (
              <Text style={styles.disclosureLabel} numberOfLines={1}>
                {item.disclosure}
              </Text>
            ) : null}
            <View style={styles.metaInfoRow}>
              {likesLabel && (
                <View style={styles.likesRow} pointerEvents="none">
                  <AppIcon concept="heart" variant="filled" size="micro" color="textMuted" decorative />
                  <Text style={styles.likesText} numberOfLines={1}>
                    {likesLabel}
                  </Text>
                </View>
              )}
            </View>
            <Text
              style={styles.identity}
              numberOfLines={2}
            >
              {item.identity.primary}
            </Text>
            {item.context && (
              <Text style={styles.contextText} numberOfLines={1}>
                {item.context.text}
              </Text>
            )}
          </View>
      </AnimatedPressable>
      {organizing ? <SaveToCollectionModal
        visible={organizing}
        itemId={item.routeId}
        itemPreview={{ title: item.identity.primary, imageUri: item.media.posterUri || item.media.uri }}
        onClose={() => setOrganizing(false)}
      /> : null}
    </View>
  );
});

// ── Styles ────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.background },
    pressable: {
      width: '100%' },
    mediaWrap: {
      position: 'relative',
      // Canonical product-media radius: Radius.xl (16pt) — one tile shape
      // across feed, browse grid and flagship card (Pinterest LEGO grammar).
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    sharedMedia: {
      ...StyleSheet.absoluteFill },
    media: {
      width: '100%',
      height: '100%' },
    mediaPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      overflow: 'hidden' },
    // Category label: 13sp, medium, letter-spaced — quiet but confident.
    mediaPlaceholderText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing } as TextStyle,
    // Save glyph: 48pt transparent hit area (DEP-012/DEP-063 — the
    // references' card favourite sits under a 48dp pad while the glyph
    // stays small), 24pt visible icon, top-right. No resting plate.
    saveButton: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs,
      width: IconHitTarget.preferred,
      height: IconHitTarget.preferred,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
      zIndex: 5 },
    saveGlyph: {
      ...GlyphShadow.glyph,
      textShadowColor: colors.shadow },
    // ── On-media price strip — DEP-008/011/014 grammar shared with
    //    ProductDiscoveryTile: the scrim exists solely to make the on-image
    //    price legible; the below-media block keeps identity only. ──
    // Bottom scrim — DEP-008's bottom-band gradient, interpolated between
    // the legacy card's 60%-of-media band and the modular tile's fixed 40dp
    // band; the stagger's sibling tiles paint the same bottom-half ramp.
    bottomScrim: {
      ...StyleSheet.absoluteFill },
    // On-image price strip — DEP-011's measured inset: 8dp from the media's
    // side edges (Space.sm) and 10dp off the bottom edge (Space.smPlus);
    // both are published Space rungs, so the measured geometry lands on
    // the scale exactly.
    priceOverlay: {
      position: 'absolute',
      left: Space.sm,
      right: Space.sm,
      bottom: Space.smPlus },
    // Gallery tiles reserve the pager counter's corner — the "NN / NN" chip
    // sits bottom-right (~56pt incl. its own insets); the price row wraps
    // inside the narrower measure instead of colliding with it.
    priceOverlayClearPager: {
      right: Space.xxl + Space.sm },
    priceRowOnMedia: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      flexWrap: 'wrap' },
    // Price: the named grid-money role — priceGrid (15/21/600, tabular) —
    // now rendered in fixed on-scrim white over the bottom gradient.
    // DEP-067 notes Depop's price emphasis comes through weight and a
    // pinned row rather than a larger type rung.
    priceOnMedia: {
      fontSize: TypographyV2.priceGrid.size,
      lineHeight: TypographyV2.priceGrid.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.scrimTextPrimary,
      fontVariant: ['tabular-nums'],
      letterSpacing: TypographyV2.priceGrid.letterSpacing,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 } as TextStyle,
    // Struck original — meta rung, secondary on-scrim ink, line-through.
    // The discount itself is encoded by the 12dp price-tag glyph beside it
    // (DEP-010), never as a fabricated percentage badge.
    priceWasOnMedia: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.scrimTextSecondary,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 } as TextStyle,
    // ── Below-media metadata ──
    meta: {
      paddingTop: Space.xsSm,
      paddingHorizontal: Space.xxs },
    // Paid-placement disclosure — quiet text-only label above the identity.
    // Server-stamped verbatim; subtle muted ink, no pill, no icon chrome
    // (same treatment as ProductDiscoveryTile's disclosureLabel).
    disclosureLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing } as TextStyle,
    // Identity: 14sp, medium weight, max 2 lines — the first text element
    // under the media now that the price rides the scrim.
    identity: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing,
      marginTop: Space.xxs } as TextStyle,
    metaInfoRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: Space.sm,
      rowGap: Space.xxs },
    // Context: 12sp, secondary color, max one fact
    contextText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      marginTop: Space.xxs } as TextStyle,
    // Social proof: subtle likes row — 12sp muted with small heart glyph.
    // Only shown when likes > 10 to avoid noise on low-engagement tiles.
    likesRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    likesText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] } as TextStyle,
  });

export default HomeDiscoveryCard;
