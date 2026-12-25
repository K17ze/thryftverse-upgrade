/**
 * ProductCard — stable, image-first marketplace card.
 * Geometry is reserved before media loads to prevent masonry reflow.
 */
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Text, Pressable, ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated from 'react-native-reanimated';
import { useAppTheme } from '../theme/ThemeContext';
import { AppIcon } from './common/AppIcon';
import { Motion } from '../theme/motionTokens';
import { AnimatedPressable } from './AnimatedPressable';
import { CachedImage } from './CachedImage';
import { SharedTransitionView } from './SharedTransitionView';
import { AnimatedHeart } from './AnimatedHeart';
import { ImageEmptyGraphic } from './ImageEmptyGraphic';
import { useStore } from '../store/useStore';
import { useProductSave } from '../hooks/useProductSave';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useSignupWall } from '../hooks/useSignupWall';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import type { Listing } from '../domain';
import { isVideoUri, getCategoryFocalPoint, FACE_FOCAL_POINT, getListingCoverUri, findListingCoverMedia, findListingMediaRecord } from '../utils/media';
import { StaggeredItem } from './StaggeredGridEntrance';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useFillMomentSequence } from '../hooks/useFillMomentSequence';
import { showWishlistChangeOutcome } from '../platform/product/wishlistFeedback';
import { describeListingCardPostage } from '../platform/product/listingPurchaseTerms';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO, resolveListingMediaAspectRatio, resolveServerListingMediaAspectRatio } from '../utils/listingMediaGeometry';
import { useMediaAspectRatio } from '../utils/measuredMediaRatio';
import { useRenderTrace } from '../performance/renderTrace';
import { SustainabilityBadge } from './product/SustainabilityBadge';
import type { DiscoveryListingSummary } from '../contracts/DiscoveryListingSummary';
import { AvatarSize, Control, FontFamily, HitSlop, LetterSpacing, Radius, Space } from '../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';
import { synthesizeListingIdentity } from '../services/listingMapper';
import { recordPromotionClick } from '../services/promotionsApi';
import { discoveryGallery } from '../presentation/discoveryGallery';
import { DiscoveryMediaPager } from './discover/DiscoveryMediaPager';
import { IconHitTarget, IconSize } from '../theme/iconTokens';
import {
  TILE_PRICE_PLACEMENT,
  createOnMediaPriceStyles,
  ON_MEDIA_PRICE_SCRIM,
  type PricePlacement,
} from './commerce/priceSlot';
import { COMMERCE_GRID_GEOMETRY } from './commerce/tileGridGeometry';

/** Shared text-shadow offset for glyph legibility on media surfaces.
 *  Extracted so all on-media glyphs use the same offset geometry. */
const GLYPH_TEXT_SHADOW_OFFSET = { width: 0, height: 1 } as const;
// A URI is only usable when it is a non-blank string. Backend rows can surface
// `''`, `null`, or whitespace-only strings; treat all of these as "no media"
// so the premium placeholder renders instead of a broken image.
function isUsableUri(uri: unknown): uri is string {
  return typeof uri === 'string' && uri.trim().length > 0;
}

interface ProductCardProps {
  item: Listing;
  onPress: () => void;
  index?: number;
  showSaveButton?: boolean;
  visualOnly?: boolean;
  /** Width divided by height. Use API media metadata when available. */
  mediaAspectRatio?: number;
  /** Enable staggered entrance animation (default true) */
  enableEntranceAnimation?: boolean;
  onPressSeller?: () => void;
  onMessageSeller?: () => void;
  /**
   * Image resolution policy: target display width in pixels for CDN
   * downscaling. Pass the pixel width of the card so grid thumbnails
   * do not download full-resolution images.
   * (LIST_RENDERING_POLICY.md §5.1 / audit §Caching/prefetch)
   */
  downscaleWidth?: number;
  /**
   * TestID for Maestro/automation semantic selectors. When provided,
   * passes through to the underlying Pressable so Maestro flows can
   * tapOn by id instead of brittle coordinate taps (P0.6).
   */
  testID?: string;
}

function ProductCardBase({
  item,
  onPress,
  index = 0,
  showSaveButton = false,
  visualOnly = false,
  mediaAspectRatio,
  enableEntranceAnimation = true,
  onPressSeller,
  downscaleWidth,
  testID,
  // `onMessageSeller` remains in the interface so existing callers
  // (SearchScreen, PinterestMasonryGrid) keep type-checking, but the
  // chat action is intentionally not rendered on the card — messaging
  // belongs on the product detail page, not the discovery surface.
}: ProductCardProps) {
  const isFav = useStore((state) => state.isWishlisted(item.id));
  const toggleFav = useStore((state) => state.toggleWishlist);
  const { saved: isSaved, pending: savePending, toggle: toggleSaved } = useProductSave(item.id);
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const reducedMotionEnabled = useReducedMotion();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // Declared slot: the full card places money below the media, never on it.
  const pricePlacement: PricePlacement = TILE_PRICE_PLACEMENT.ProductCard;

  const [failedImageUri, setFailedImageUri] = useState<string | null>(null);
  const aspectRatio = mediaAspectRatio ?? resolveListingMediaAspectRatio(item);
  // Filter to only usable URIs so empty-string backend sentinels never reach
  // the image layer or the "multiple media" badge.
  const usableImages = (item.images ?? []).filter(isUsableUri);
  // The full card can render a video source; preserve the listing's first
  // playable media instead of applying the image-only discovery cover rule.
  const primaryImage = usableImages[0] ?? '';
  // Canonical media record for the primary image — supplies the pipeline
  // blurhash/LQIP placeholder and the derivative ladder so the card serves
  // a sized rendition instead of the full-resolution original.
  const primaryMedia = findListingMediaRecord(item.media, primaryImage);
  const primaryIsVideo = primaryMedia ? primaryMedia.kind === 'video' : isVideoUri(primaryImage);
  const hasUsableImage = primaryImage.length > 0;
  const hasVideo = usableImages.some((uri) => {
    const record = findListingMediaRecord(item.media, uri);
    return record ? record.kind === 'video' : isVideoUri(uri);
  });
  const hasMultiple = usableImages.length > 1;
  // FlashList can reuse this card for another listing. A failed request only
  // belongs to that source; it must not suppress the next listing's image.
  const showPlaceholder = !hasUsableImage || failedImageUri === primaryImage;
  const sellerUsername = item.seller?.username ?? item.sellerId ?? null;
  const sellerAvatar = item.seller?.avatar ?? null;
  const sellerVerified = item.seller?.verified === true;

  // Identity synthesis (Phase 5 WP7): brand + title, or clean title,
  // or category-based fallback. Used for the accessibility label so
  // screen readers announce a coherent identity. Never shows
  // "Unknown brand/size" — brandless listings use the clean title.
  const identityLine = React.useMemo(
    () => synthesizeListingIdentity(item),
    [item],
  );

  // Sustainability — only surface A/B grades on the card to avoid visual
  // noise on lower-impact items. The grade is backend-computed from real
  // emissions data; null/undefined means no data (fail-closed per AGENTS.md §11).
  const showSustainabilityChip =
    !item.isSold &&
    (item.sustainabilityGrade === 'A' || item.sustainabilityGrade === 'B');

  const handleToggleFav = async () => {
    if (!requireAuth('save_item')) return;
    // Haptic owned by AnimatedHeart — 'like' pattern on save, light on
    // unsave. Card-level taps here would double-fire.
    try {
      const result = await toggleFav(item.id);
      showWishlistChangeOutcome(show, result);
    } catch {
      show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
    }
  };

  const handleToggleSave = () => {
    if (!requireAuth('save_item')) return;
    void toggleSaved();
  };

  // Paid-placement tap-through: record the click for the seller's stats
  // before navigating. Fire-and-forget — analytics never blocks navigation.
  const handleCardPress = useCallback(() => {
    if (item.promotionId) recordPromotionClick(item.promotionId);
    onPress();
  }, [item.promotionId, onPress]);

  const hasPriceDrop = typeof item.originalPrice === 'number' && item.originalPrice > item.price;
  // Vinted's compare-time price anatomy (B2): the fee-inclusive total rides
  // beside the base price so a buyer can compare landed cost without opening
  // the item. Server-fee-derived only (listingMapper derives it from the
  // same formula checkout owns); a row with no fee states no total. The
  // on-media browse variant keeps its one-money-line ceiling instead — its
  // price sits on the scrim and the PDP carries the total.
  const inclusivePrice =
    !item.isSold &&
    item.status !== 'sold' &&
    typeof item.priceWithProtection === 'number' &&
    item.priceWithProtection > item.price
      ? item.priceWithProtection
      : null;

  const cardContent = (
    <View style={[styles.container, item.isSold && styles.soldContainer]}>
      {/* Image - Full bleed, subtle radius for modern feel */}
      <AnimatedPressable
        onPress={handleCardPress}
        style={styles.imageWrap}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={`${identityLine}, ${formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}${hasPriceDrop ? `, discounted from ${formatFromFiat(item.originalPrice!, 'GBP', { displayMode: 'fiat' })}` : ''}${item.condition ? `, ${item.condition}` : ''}${item.isSold ? ', Sold' : ''}`}
        accessibilityHint="Opens item details"
        testID={testID}
      >
        {showPlaceholder ? (
          // Premium placeholder — matches Thryftverse visual language via
          // ImageEmptyGraphic (gradient + geometric texture + icon ring).
          // Falls back to the 4:5 editorial ratio so the masonry never collapses.
          <ImageEmptyGraphic
            icon="shirt-outline"
            style={[styles.image, { aspectRatio }]}
          />
        ) : (
          <CachedImage
            uri={primaryImage}
            mediaKind={primaryMedia?.kind}
            style={[styles.image, { aspectRatio }]}
            contentFit="cover"
            transition={Motion.transitions.mediaLoad.duration}
            focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)}
            blurhash={primaryMedia?.blurhash ?? undefined}
            previewUri={primaryMedia?.blurhash ? undefined : (primaryMedia?.lqip ?? undefined)}
            derivatives={primaryIsVideo ? undefined : primaryMedia?.derivatives}
            onError={() => setFailedImageUri(primaryImage)}
            downscaleWidth={downscaleWidth}
          />
        )}

        {/* Sold state — gray scrim over the preview + a centered "Sold"
            label. The whole card is additionally dimmed via the container
            opacity (styles.soldContainer) so sold items recede visually
            without hiding the media. The color-coded condition badge
            below also flips to a gray "Sold" pill for at-a-glance status. */}
        {item.isSold ? (
          <>
            <View style={styles.soldOverlay} />
            <Text style={styles.soldLabelCenter}>Sold</Text>
          </>
        ) : null}

        {/* Badge cascade — priority: price drop > sold > condition > sustainability.
            Top-left corner is mutually exclusive: a price reduction is the
            stronger deal signal, so it wins over the eco chip. Both are
            suppressed once the item is sold.
            Wave-34 (item 8): the price drop no longer draws a corner text
            badge at all — the references encode it in the price row itself
            (DEP-010 `discountPriceTagSmall` 12dp / DEP-014 `saleIcon` 12×12
            inline in the row beside the price and the strikethrough original).
            The corner stays with the sustainability chip whenever a drop is
            absent, and the exclusion rule above is unchanged. */}
        {!item.isSold && hasPriceDrop ? null : !item.isSold && showSustainabilityChip && item.sustainabilityGrade ? (
          <View style={styles.sustainabilityChipWrap}>
            <SustainabilityBadge
              score={{
                grade: item.sustainabilityGrade,
                score: 0,
                factors: [],
                co2SavedKg: 0,
                waterSavedL: 0,
                summary: '' }}
              variant="compact"
              onMedia
            />
          </View>
        ) : null}

        {/* Media indicator — upper-right. Video gets a dedicated play
            glyph in a small dark circle; multiple photos keep the
            existing stack icon. Only one indicator ever shows. */}
        {hasVideo ? (
          <View style={styles.videoIndicator}>
            <AppIcon concept="play" variant="filled" size="sm" color="scrimTextPrimary" decorative />
          </View>
        ) : hasMultiple ? (
          <View style={styles.mediaBadge}>
            <AppIcon concept="gallery" variant="filled" size={IconSize.xs} color="scrimTextPrimary" decorative />
          </View>
        ) : null}

        {/* Favorite button — transparent hit targets with text-shadow scrim
            per AGENTS.md: separate hit area from visible shape. No decorative
            circular chrome; the glyph legibility comes from the shadow. */}
        <View style={styles.actionButtonsRow}>
          {showSaveButton ? (
            <AnimatedPressable
              style={styles.actionHitTarget}
              onPress={handleToggleSave}
              hapticFeedback="light"
              hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={isSaved ? 'Remove from saved' : 'Save item'}
              accessibilityHint="Toggles this product in your saved page"
              disabled={savePending}
              accessibilityState={{ selected: isSaved, busy: savePending, disabled: savePending }}
            >
              {savePending ? <ActivityIndicator size="small" color={colors.scrimTextPrimary} /> : <AppIcon
                concept="bookmark"
                variant={isSaved ? 'filled' : 'outline'}
                size="md"
                color={isSaved ? 'brand' : 'scrimTextPrimary'}
                glyphStyle={styles.actionGlyph}
                decorative
              />}
            </AnimatedPressable>
          ) : null}
          <View style={styles.actionHitTarget}>
            <AnimatedHeart
              isActive={isFav}
              onToggle={handleToggleFav}
              // DEP-012's measured card glyph is 24dp — IconSize.lg is the
              // scale's 24pt stop; the wrapping actionHitTarget + the
              // heart's own hitSlop keep the touch pad at the 48dp
              // preferred target.
              size={IconSize.lg}
              activeColor={colors.dangerText}
              inactiveColor={colors.scrimTextPrimary}
            />
          </View>
        </View>
      </AnimatedPressable>

      {/* Info — Product tile metadata budget (audit §02 / PRODUCT_TILE_METADATA_BUDGET):
            media + title/brand (one restrained line) + price + one state marker.
            No stacking of price + old price + discount + likes + size + seller +
            badge + shipping + AI reason + availability. The fixed micro
            price-tag glyph in the price row is the single deal signal
            (DEP-010/014); the original price, likes count,
            and size are available on the PDP, not on every discovery tile.
            Identity synthesis (Phase 5 WP7): brand + title, or clean title,
            or category-based fallback. Never shows "Unknown brand/size". */}
      {!visualOnly && (
        <View style={styles.info}>
          {/* Bump marker (migration 423) — server-stamped from the active
              bump row only; the same quiet meta line the disclosure uses.
              No row ⇒ absent ⇒ nothing renders. */}
          {item.isBumped ? (
            <Text style={styles.disclosureLabel}>Bumped</Text>
          ) : null}
          {/* Paid-placement disclosure — server-stamped only. The label is
              rendered verbatim from `item.disclosure` and never inferred
              from isBumped or any local state; absent → nothing renders. */}
          {item.disclosure ? (
            <Text style={styles.disclosureLabel}>{item.disclosure}</Text>
          ) : null}
          {/* Brand eyebrow — only when brand is present. Brandless listings
              (valid per category policy) show the clean title without a
              misleading "Unknown brand" label. */}
          {item.brand ? (
            <Text style={styles.brandEyebrow} numberOfLines={1}>{item.brand}</Text>
          ) : null}
          <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
          {pricePlacement === 'belowMedia' ? (
          <View style={styles.priceRow}>
            {hasPriceDrop ? (
              // The discount mark is the reference's small sale tag: a fixed
              // micro price-tag glyph inline in the price row, never a corner
              // text badge (DEP-010/DEP-014). The exact former price beside
              // it (struck through, muted) carries the same fact the badge
              // percentage used to — and it is readable at thumbnail size.
              <AppIcon concept="tag" variant="filled" size="micro" color="danger" decorative />
            ) : null}
            <Text style={styles.priceHero}>{formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}</Text>
            {hasPriceDrop ? (
              <Text style={styles.priceWas}>
                {formatFromFiat(item.originalPrice!, 'GBP', { displayMode: 'fiat' })}
              </Text>
            ) : null}
            {inclusivePrice != null ? (
              <Text
                style={styles.priceIncl}
                accessibilityLabel={`${formatFromFiat(inclusivePrice, 'GBP', { displayMode: 'fiat' })} including buyer protection`}
              >
                {formatFromFiat(inclusivePrice, 'GBP', { displayMode: 'fiat' })} incl.
              </Text>
            ) : null}
          </View>
          ) : null}
          {sellerUsername ? (
            <View style={styles.sellerRow}>
              <AnimatedPressable
                style={styles.sellerIdentity}
                onPress={onPressSeller}
                disabled={!onPressSeller}
                accessible={Boolean(onPressSeller)}
                accessibilityRole="button"
                accessibilityLabel={`Open @${sellerUsername}'s profile`}
              >
              {sellerAvatar ? (
                <CachedImage
                  uri={sellerAvatar}
                  style={styles.sellerAvatar}
                  contentFit="cover"
                  focalPoint={FACE_FOCAL_POINT}
                  downscaleWidth={64}
                />
              ) : (
                // Premium compact seller placeholder — keeps alignment and
                // avoids awkward whitespace when avatar is missing.
                <View style={styles.sellerAvatarPlaceholder}>
                  <AppIcon concept="person" variant="filled" size="xs" color="textMuted" decorative />
                </View>
              )}
              <Text style={styles.sellerName} numberOfLines={1}>@{sellerUsername}</Text>
              {sellerVerified ? (
                <AppIcon
                  name="checkmark-circle-outline"
                  size="micro"
                  color="successText"
                  style={styles.sellerVerifiedIcon}
                  accessibilityLabel="Verified seller"
                />
              ) : null}
              </AnimatedPressable>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );

  if (!enableEntranceAnimation || reducedMotionEnabled) {
    return cardContent;
  }

  return (
    <StaggeredItem index={index} animation="fade" staggerMs={40}>
      {cardContent}
    </StaggeredItem>
  );
}

export const ProductCard = React.memo(ProductCardBase);

// ============================================================================
// STYLES
// ============================================================================

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flex: 1 },
  // Sold items recede without hiding the media — a gentle 0.7 opacity
  // across the whole card communicates "no longer available" while the
  // preview stays recognisable.
  soldContainer: {
    opacity: 0.7 },

  // Image - tight editorial feel. No shadow, minimal radius.
  // Art direction (AGENTS.md §15 — media storytelling):
  //  - Media is the primary visual anchor; chrome recedes.
  //  - No decorative border or shadow on the media itself.
  //  - borderRadius 16pt (Radius.xl) — Pinterest's canonical card-media
  //    corner (rounding_400), shared with the discovery tiles.
  //  - backgroundColor is a placeholder tone only (surfaceAlt), never chrome.
  //  - No gradient overlay on the card — price sits BELOW the media in the
  //    info section, not over it. Gradients are used ONLY when text
  //    readability over media requires it (see CommerceMediaStage scrims).
  //  - Focal points preserved via contentFit="cover" + getCategoryFocalPoint.
  //  - Aspect ratios vary per-listing (resolveListingMediaAspectRatio) so
  //    the masonry feed has honest editorial rhythm, not uniform tiles.
  imageWrap: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: COMMERCE_GRID_GEOMETRY.browse.mediaRadius,
    backgroundColor: colors.surfaceAlt },
  image: {
    width: '100%' },

  // Sold — gray scrim over the preview + a centered "Sold" label.
  // Combined with soldContainer opacity, the status is unambiguous but
  // the image remains visible behind the scrim.
  soldOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  soldLabelCenter: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    // Fixed white ink — the scrim is always dark, so a theme text token
    // (black in dark mode) would render invisible.
    color: colors.scrimTextPrimary,
    // Uppercase chrome gets the measured caps band — the one value this
    // system permits all-caps text (2026-11-05 letter-spacing adoption).
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase' },
  // Video indicator — small dark circle with a white play glyph, upper-right.
  // Subtle (24pt) but discoverable; only cards whose media includes a
  // video render it.
  videoIndicator: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  mediaBadge: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    backgroundColor: colors.overlay,
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  actionHitTarget: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  // Text-shadow scrim for glyph legibility on media — per AGENTS.md,
  // visible containment must have meaning. These controls don't need
  // containment; they need legibility. Shadow replaces circular chrome.
  actionGlyph: {
    textShadowColor: colors.shadow,
    textShadowOffset: GLYPH_TEXT_SHADOW_OFFSET,
    textShadowRadius: 4 },
  actionButtonsRow: {
    position: 'absolute',
    bottom: Space.xs,
    right: Space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0 },
  sustainabilityChipWrap: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm },

  // Info - Clean hierarchy with breathing room
  info: {
    paddingTop: Space.sm,
    paddingHorizontal: Space.xs,
    gap: Space.xs },
  // Paid-placement disclosure — quiet text-only label above the title.
  // Server-stamped verbatim; subtle muted ink, no pill, no icon chrome.
  disclosureLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Brand eyebrow — a restrained single-line brand label above the title.
  // Only rendered when brand is present (Phase 5 WP7 identity synthesis).
  // Brandless listings show the clean title without a misleading label.
  brandEyebrow: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing },
  title: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center' },
  // Price elevated to hero — 16pt bold, clearly dominant over 14pt title.
  // This is the Vestiaire/StockX move: price is the visual anchor.
  priceHero: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'] },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Space.xxs },
  sellerIdentity: {
    flex: 1,
    minWidth: 0,
    // The visible shape stays compact (24pt avatar line); the pressable's
    // default hitSlop (12pt each side) carries the target past the 44pt
    // floor. Padding, not minHeight, keeps the line at its 32pt rhythm -
    // the same drawn box, no chrome added.
    paddingVertical: Space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  sellerAvatar: {
    width: AvatarSize.inline,
    height: AvatarSize.inline,
    borderRadius: Radius.full },
  sellerAvatarPlaceholder: {
    width: AvatarSize.inline,
    height: AvatarSize.inline,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center' },
  sellerName: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    flex: 1 },
  sellerVerifiedIcon: {
    flexShrink: 0 },
  // The price-drop corner badge was retired 2026-11-04 (wave-34 item 8):
  // the references encode a drop in the price row — a fixed micro sale tag
  // plus the struck-through original (DEP-010/014) — and this card now does
  // the same, leaving the corner to the sustainability chip.
  priceWas: {
    marginLeft: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'] },
  // The fee-inclusive total (Vinted B2) — quiet meta weight beside the base
  // price, tabular so the two figures align; not muted-out like the struck
  // original, because it is information the buyer compares on, not noise.
  priceIncl: {
    marginLeft: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'] },
  conditionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    // Fixed white ink — condition/price-drop badges always sit on a dark
    // or saturated background, so a theme text token (black in dark mode)
    // would be invisible.
    color: colors.scrimTextPrimary,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    fontVariant: ['tabular-nums'] } });

// ============================================================================
// PRODUCT DISCOVERY TILE — lightweight masonry tile for FlashList v2
// ============================================================================
// A recycling-safe discovery tile: media (with bottom scrim + on-image price,
// DEP-008/011/014) + sold overlay (DEP-009) + optional save control + a quiet
// title line. No seller row, no full badge cascade, no description, no
// shipping info. Photo inspection shares Home's pager; listing/media identity
// keys isolate page state when FlashList recycles a cell. Honours the product
// tile metadata budget (audit §02): media + title + one state marker — the
// price now lives on the media like every reference card.

interface ProductDiscoveryTileProps {
  /** Accepts the mock-data `Listing` or the production `DiscoveryListingSummary`
   *  carried by a `ListingFeedUnit` — both expose the fields the tile reads
   *  (id, images, title, price, condition, isSold, category). */
  item: Listing | DiscoveryListingSummary;
  onPress: (initialMediaUri?: string) => void;
  /** Width divided by height for the media frame. Defaults to the listing's
   *  real media geometry, falling back to the 3:4 portrait standard. */
  aspectRatio?: number;
  /** Target display width in dp for CDN downscaling (optional). */
  downscaleWidth?: number;
  testID?: string;
  /** Whether this item is currently saved. Drives the bookmark glyph state. */
  isSaved?: boolean;
  /** Toggle the saved state. When provided, a bookmark button renders over
   *  the media (top-right) — the quick-save pattern that
   *  turns passive browsing into engagement. */
  onSaveToggle?: () => void;
  /** Long-press on the bookmark button — the "file to board" tier
   *  (opens the collection picker). Tap stays the quick-save toggle. */
  onSaveLongPress?: () => void;
  /** Long-press affordance for feed controls ("Not interested" / "Show less
   *  like this"). Renders no extra chrome — the gesture only. */
  onLongPress?: () => void;
}

function ProductDiscoveryTileBase({
  item,
  onPress,
  aspectRatio,
  downscaleWidth,
  testID,
  isSaved,
  onSaveToggle,
  onSaveLongPress,
  onLongPress }: ProductDiscoveryTileProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const haptic = useHaptic();
  const tileStyles = React.useMemo(() => createTileStyles(colors), [colors]);
  // Declared slot: discovery places money on the media. The one shared money
  // role owns the scrim/overlay/text blocks — no tile-local duplicates.
  const pricePlacement: PricePlacement = TILE_PRICE_PLACEMENT.ProductDiscoveryTile;
  const priceStyles = React.useMemo(() => createOnMediaPriceStyles(colors), [colors]);
  const gallery = React.useMemo(() => discoveryGallery({ images: item.images, media: item.media }), [item.images, item.media]);
  // The image-only tile and the gallery both show the first published still,
  // even when a video occurs earlier in images[]. Cache geometry against that
  // rendered source, not the listing's recycled cell identity.
  const primaryImage = getListingCoverUri(item.images ?? [], '', item.media ?? []);
  const primaryMedia = findListingCoverMedia(item.media, primaryImage);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const tileWidth = downscaleWidth ?? measuredWidth;
  const hasGallery = gallery.length > 1 && tileWidth > 0;
  useRenderTrace('ProductDiscoveryTile', { itemId: item.id, isSaved, aspectRatio });
  // Geometry truth order: explicit caller reservation → server geometry →
  // session-measured decoded pixels → the honest 3:4 portrait standard. The order
  // itself is owned by `useMediaAspectRatio`: a feed unit, a product tile and a
  // home card all had to answer the same question and each answered it in its own
  // words, which is how a rule drifts. Server-provided dims (top-level fields or
  // the media[] record) are real API truth; when a feed row carries none (e.g. the
  // /recommendations For-You feed does not join listing_images), the measured
  // geometry supplies the real ratio after first decode — the pattern that turns a
  // uniform grid into a true masonry stagger.
  const serverRatio = resolveServerListingMediaAspectRatio(item);
  const { ratio, measurementKey, onLoad: handleMediaLoad } = useMediaAspectRatio({
    owner: 'listing',
    ownerId: item.id,
    mediaId: primaryMedia?.id,
    uri: primaryImage,
    authoritative: aspectRatio ?? serverRatio,
    reservation: DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  });
  // Truthful price: the tile never fabricates £0. A null price (e.g. a
  // search result whose index row carries no price) renders no price line;
  // the accessibility label states the honest state.
  const priceLabel =
    item.price != null && Number.isFinite(item.price)
      ? formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })
      : null;
  // Price drop — same truth rule the full card uses: a genuine numeric
  // originalPrice above the asking price. Encoded on-media as the fixed
  // 12dp price-tag glyph beside the struck-through original (DEP-010/014),
  // never as a corner badge and never as a fabricated percentage.
  const hasPriceDrop =
    item.price != null &&
    typeof item.originalPrice === 'number' &&
    item.originalPrice > item.price;
  const originalPriceLabel =
    hasPriceDrop && typeof item.originalPrice === 'number'
      ? formatFromFiat(item.originalPrice, 'GBP', { displayMode: 'fiat' })
      : null;
  // Use getListingCoverUri to always pick an image (not a video) — ExpoImage
  // cannot render video URIs, and the discovery tile is image-only.
  // Resolve the canonical media record matching the cover URI so the tile
  // renders its pipeline blurhash/LQIP and serves a sized derivative
  // instead of the full-resolution original.
  const showSaveButton = !!onSaveToggle;
  // The one postage fact a card may state, owned by the same module that owns
  // the item page's postage and returns sentences. The row projects
  // `shipping_payer` on every feed, search, browse and promoted query; a
  // seller-covered row is vouched for, so it is stated. A buyer-paid row is
  // silent here because this projection carries no priced service — the amount
  // is a checkout fact, not a card fact. Sold items say nothing either: the
  // promise no longer applies to them.
  const postageCaption = item.isSold
    ? null
    : describeListingCardPostage(
        item.shippingPayer,
        item.shippingCostMinor,
        (gbp) => formatFromFiat(gbp, 'GBP'),
      );
  // Category-sensitive focal point for art-directed crops (AGENTS.md §15:
  // "Do not rely on cover blindly"). Converted to ExpoImage's
  // `contentPosition` format — the same mechanism CachedImage uses.
  const focalPoint = getCategoryFocalPoint(item.category);
  // Browse → PDP shared-element tag — mirrors HomeDiscoveryCard exactly:
  // single-image, non-gallery tiles only (the pager's active page is
  // ambiguous, so it stays untagged). The PDP media stage tags its first
  // image `image-${objectId}-0`; `item.id` is the same listing id at both
  // ends, and the tile's cover URI is the same first image
  // `mediaFromListing` resolves on the detail side.
  const sharedTag =
    !hasGallery && primaryMedia?.kind === 'image' && primaryImage.length > 0
      ? `image-${item.id}-0`
      : undefined;

  // Condition (Very good / Good / …) is not shown on cards — it stays
  // available in the item detail screens. Sold is a full-bleed media
  // overlay (DEP-009), rendered inside the media frame below.

  // Asymmetric save feedback (G6 — TikTok U4 favourite add/cancel grammar,
  // §27.9): the save earns the save punctuation and the fill moment; the
  // un-save is the quiet reversal — light punctuation and a deflate instead
  // of a pop. This press is the save control's single punctuation owner:
  // the commit path (`useSaveToCollectionPicker.handleQuickSave`) fires
  // none, so an affirmation punctuates exactly once. (It is press-time
  // punctuation, not `useProductSave`'s confirmed-outcome punctuation —
  // the tile cannot know the outcome at press.) The fill moment is the
  // shared hook grammar, so a like or a save reads as one system across
  // surfaces.
  const { animatedStyle: saveFillStyle, playFillMoment } = useFillMomentSequence();

  const handleSavePress = useCallback(
    (e: { stopPropagation?: () => void; preventDefault?: () => void }) => {
      // Prevent the press from bubbling to the tile's onPress (which would
      // open the detail page when the user just wanted to save).
      e.stopPropagation?.();
      e.preventDefault?.();
      if (isSaved) haptic.light(); else haptic.patterns.save();
      playFillMoment(!isSaved);
      onSaveToggle?.();
    },
    [haptic, isSaved, onSaveToggle, playFillMoment],
  );

  const handleSaveLongPress = useCallback(
    (e: { stopPropagation?: () => void }) => {
      // Same bubbling guard as the tap — a long-press on the bookmark
      // must not trigger the tile's feed-controls long-press.
      e.stopPropagation?.();
      haptic.selection();
      onSaveLongPress?.();
    },
    [haptic, onSaveLongPress],
  );

  // Paid-placement tap-through — record the click for seller stats, then
  // navigate. Fire-and-forget; analytics never blocks the press.
  const handleTilePress = useCallback((initialMediaUri?: string) => {
    if (item.promotionId) recordPromotionClick(item.promotionId);
    if (initialMediaUri === undefined) onPress();
    else onPress(initialMediaUri);
  }, [item.promotionId, onPress]);

  const itemLabel = [item.isBumped ? 'Bumped' : null, item.disclosure, item.title, priceLabel ?? 'price unavailable',
    hasPriceDrop && originalPriceLabel ? `discounted from ${originalPriceLabel}` : null,
    postageCaption, item.condition, item.isSold ? 'Sold' : null, isSaved ? 'Saved' : null].filter(Boolean).join(', ');

  return (
    <AnimatedPressable
      onPress={() => handleTilePress()}
      onLongPress={onLongPress}
      hapticFeedback="light"
      style={tileStyles.container}
      accessible={!hasGallery}
      accessibilityRole="button"
      accessibilityLabel={itemLabel}
      accessibilityHint={onLongPress ? 'Opens item details. Long-press for feed controls.' : 'Opens item details'}
      testID={testID}
    >
      <View style={[tileStyles.media, { aspectRatio: ratio, backgroundColor: colors.surfaceAlt }]}
        onLayout={downscaleWidth == null ? (event) => setMeasuredWidth(event.nativeEvent.layout.width) : undefined}>
        {hasGallery ? (
          <DiscoveryMediaPager key={JSON.stringify([item.id, tileWidth, gallery.map(photo => photo.uri)])}
            media={gallery} width={tileWidth} height={tileWidth / ratio} title={item.title}
            onOpen={handleTilePress} onLongPress={onLongPress} onCoverLoad={handleMediaLoad} />
        ) : primaryImage ? (
          <SharedTransitionView style={StyleSheet.absoluteFill} sharedTransitionTag={sharedTag}>
          <CachedImage
            key={measurementKey ?? JSON.stringify([primaryMedia?.id ?? null, primaryImage])}
            uri={primaryImage}
            mediaKind={primaryMedia?.kind}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            // Authored focal point from the media contract wins over the
            // category heuristic; fall back when the record carries none.
            focalPoint={primaryMedia?.focalPoint ?? focalPoint}
            blurhash={primaryMedia?.blurhash ?? undefined}
            previewUri={primaryMedia?.blurhash ? undefined : (primaryMedia?.lqip ?? undefined)}
            derivatives={primaryMedia?.derivatives}
            downscaleWidth={downscaleWidth}
            priority="high"
            onLoad={handleMediaLoad}
          />
          </SharedTransitionView>
        ) : (
          // Missing media — a quiet tonal block with a single muted glyph.
          // The full ImageEmptyGraphic treatment (gradient, stripes, icon
          // ring, label pill) reads as chrome at tile scale; Depop's
          // missing-media state is a plain tonal cell, and the media
          // frame + radius already carry the shape.
          <View style={[StyleSheet.absoluteFill, tileStyles.mediaEmpty]}>
            <AppIcon name="shirt-outline" size="compact" color="textMuted" decorative />
          </View>
        )}
        {/* Sold — DEP-009: a full-bleed overlay with a centered label, not a
            corner badge. The media stays recognisable under the scrim; the
            same treatment the closet mosaic and the full card ship. */}
        {item.isSold ? (
          <View style={tileStyles.soldOverlay}>
            <Text style={tileStyles.soldLabel}>Sold</Text>
          </View>
        ) : null}
        {/* Bottom scrim + on-image price — the one declared `onMedia` slot.
            The scrim, inset, row and money text all come from `priceStyles`,
            the single shared money role; the gradient stops come from
            `ON_MEDIA_PRICE_SCRIM`. No tile-local duplicate of this block. */}
        {pricePlacement === 'onMedia' && !item.isSold && priceLabel ? (
          <>
            <LinearGradient
              colors={ON_MEDIA_PRICE_SCRIM.colorsFrom(colors)}
              locations={ON_MEDIA_PRICE_SCRIM.locations}
              style={priceStyles.bottomScrim}
              pointerEvents="none"
            />
            <View style={[priceStyles.priceOverlay, hasGallery && priceStyles.priceOverlayClearPager]} pointerEvents="none">
              <View style={priceStyles.priceRowOnMedia}>
                {hasPriceDrop ? (
                  <AppIcon concept="tag" variant="filled" size="micro" color="danger" decorative />
                ) : null}
                {/* On-media money keeps the rail tile's grammar: the financial
                    ceiling with the one-line constraint held over the scrim. */}
                <Text style={priceStyles.priceOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{priceLabel}</Text>
                {hasPriceDrop && originalPriceLabel ? (
                  <Text style={priceStyles.priceWasOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{originalPriceLabel}</Text>
                ) : null}
              </View>
            </View>
          </>
        ) : null}
        {showSaveButton ? (
          <Pressable
            onPress={handleSavePress}
            onLongPress={onSaveLongPress ? handleSaveLongPress : undefined}
            style={({ pressed }) => [tileStyles.saveHitTarget, pressed && tileStyles.savePressed]}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Remove from saved' : 'Save item'}
            accessibilityHint={onSaveLongPress
              ? 'Toggles this product in your saved items. Long-press to file into a collection.'
              : 'Toggles this product in your saved items'}
            accessibilityState={{ selected: !!isSaved }}
          >
            <Reanimated.View style={saveFillStyle}>
              <AppIcon
                concept="bookmark"
                variant={isSaved ? 'filled' : 'outline'}
                // DEP-012: the references' card favourite is a 24dp glyph —
                // `lg` is the scale's 24pt stop.
                size="lg"
                color={isSaved ? 'brand' : 'scrimTextPrimary'}
                glyphStyle={[tileStyles.saveGlyph, { textShadowColor: colors.shadow }]}
                decorative
              />
            </Reanimated.View>
          </Pressable>
        ) : null}
      </View>
      {/* Metadata hangs off the media's bottom edge. The price moved ONTO
          the media (DEP-008/011/014 — the references reserve no permanent
          text height for money), so what remains below is identity only:
          the paid-placement disclosure when the server stamped one, then
          the title as a quiet single-line label. No eyebrow stack, no
          seller row, no badge cascade — media + on-image price + name is
          the whole budget. */}
      <View style={tileStyles.info} accessible={hasGallery} accessibilityRole={hasGallery ? 'button' : undefined}
        accessibilityLabel={hasGallery ? itemLabel : undefined}
        accessibilityHint={hasGallery ? 'Opens item details' : undefined}
        onAccessibilityTap={() => handleTilePress()}>
        {/* Bump marker (migration 423) — server-stamped from the active
            bump row only; the tile never infers it from any local state. */}
        {item.isBumped ? (
          <Text style={tileStyles.disclosureLabel}>Bumped</Text>
        ) : null}
        {/* Paid-placement disclosure — server-stamped only. Rendered
            verbatim from `item.disclosure`; the tile never infers
            sponsorship from isBumped or any local state. */}
        {item.disclosure ? (
          <Text style={tileStyles.disclosureLabel}>{item.disclosure}</Text>
        ) : null}
        <Text style={tileStyles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{item.title}</Text>
        {/* Postage caption — the inline card caption the references carry
            ("who pays" beside an icon, no money figure). Icon-led for the
            same reason the item page's shipping row is: at tile scale a glyph
            is what separates a fact from a second title. Only a seller-covered
            row renders it, and it states no amount, no service, no date. */}
        {postageCaption ? (
          <View style={tileStyles.postageRow}>
            <AppIcon name="box" size="sm" color="textMuted" decorative />
            <Text style={tileStyles.postageLabel} numberOfLines={1}>{postageCaption}</Text>
          </View>
        ) : null}
      </View>
    </AnimatedPressable>
  );
}

export const ProductDiscoveryTile = React.memo(ProductDiscoveryTileBase);

const createTileStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flex: 1 },
  media: {
    position: 'relative',
    overflow: 'hidden',
    // 16pt media corner from the one named browse-grid geometry contract;
    // matches the non-listing discovery tiles so the stagger shares a corner.
    borderRadius: COMMERCE_GRID_GEOMETRY.browse.mediaRadius },
  // Quiet missing-media state — flat tonal block (surfaceAlt comes from the
  // parent media frame) with a single muted glyph. No gradient, stripes,
  // or icon ring: chrome-free per the tile's restraint budget.
  mediaEmpty: {
    alignItems: 'center',
    justifyContent: 'center' },
  // Money is NOT defined here. Declared `onMedia` tiles consume the single
  // shared role in `commerce/priceSlot.ts` — no local scrim/price duplicates.
  // Sold — DEP-009: a full-bleed overlay with a centered label, never a
  // corner badge. `overlay` is the semantic media scrim; the label rides it
  // in fixed on-scrim white.
  soldOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  soldLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase' },
  // Save button — transparent hit target (DEP-012/DEP-063: the references'
  // card favourite sits under a 48dp pad — IconHitTarget.preferred — while
  // the glyph stays small, DEP-010's per-card-density glyph ladder) with no
  // resting background plate; legibility comes from the glyph shadow, not
  // from decorative circular chrome. Top-right over the media.
  saveHitTarget: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: IconHitTarget.preferred,
    height: IconHitTarget.preferred,
    alignItems: 'center',
    justifyContent: 'center' },
  savePressed: {
    opacity: 0.65 },
  // textShadowColor is set inline from `colors.shadow` — the static style
  // sheet cannot reference theme tokens, so only the geometry lives here.
  saveGlyph: {
    textShadowOffset: GLYPH_TEXT_SHADOW_OFFSET,
    textShadowRadius: 3 },
  info: {
    paddingTop: Space.xsSm,
    paddingHorizontal: Space.xxs,
    gap: Space.xxs },
  // Paid-placement disclosure — quiet text-only label above the title.
  // Server-stamped verbatim; subtle muted ink, no pill, no icon chrome.
  disclosureLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Title — 1 line, caption size, muted. The image is the dominant object;
  // the title is a quiet label, not a competing headline. Editorial pattern:
  // media dominates, text recedes.
  title: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Postage caption — one step quieter than the title it sits under, and
  // icon-led like the item page's delivery row (`box`, IconSize.sm) so the
  // same fact keeps the same glyph across surfaces. No plate, no pill: the
  // glyph and the words carry it, per the tile's chrome budget.
  postageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  postageLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing } });

export default ProductCard;
