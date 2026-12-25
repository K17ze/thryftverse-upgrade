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
import { useToast } from '../../context/ToastContext';
import { useProductSave } from '../../hooks/useProductSave';
import { SaveToCollectionModal } from '../ui/SaveToCollectionModal';
import { useSignupWall } from '../../hooks/useSignupWall';
import { recordPromotionClick } from '../../services/promotionsApi';
import { Control, FontFamily, GlyphShadow, HitSlop, Space } from '../../theme/designTokens';
import { IconHitTarget } from '../../theme/iconTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import type { HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { recordMeasuredMediaRatio, useMeasuredMediaRatio } from '../../utils/measuredMediaRatio';
import {
  TILE_PRICE_PLACEMENT,
  createOnMediaPriceStyles,
  ON_MEDIA_PRICE_SCRIM,
  type PricePlacement,
} from '../commerce/priceSlot';
import { COMMERCE_GRID_GEOMETRY } from '../commerce/tileGridGeometry';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FormatPriceFn = (...args: any[]) => string;

interface HomeDiscoveryCardProps {
  item: HomeDiscoveryItemVM;
  tileWidth: number;
  formatPrice: FormatPriceFn;
  onPress: (routeId: string | undefined, initialMediaUri?: string) => void;
  onLongPress: (item: HomeDiscoveryItemVM) => void;
  onFeedOptions?: (item: HomeDiscoveryItemVM) => void;
  /** Viewability-driven playback for the settled clip. */
  shouldPlay?: boolean;
}

/**
 * Visible shape of the tile's overflow control. The touch target is derived
 * from it (48pt via `HitSlop.around`), not drawn: a 48pt box in this row made
 * every caption 48pt tall and pushed ~20pt of dead space under one-line
 * titles across the entire grid.
 */
const FEED_OPTIONS_VISIBLE_BOX = 28;

export const HomeDiscoveryCard = React.memo(function HomeDiscoveryCard({
  item,
  tileWidth,
  formatPrice,
  onPress,
  onLongPress,
  onFeedOptions,
  shouldPlay = false }: HomeDiscoveryCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('feed');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // Declared slot: home discovery places money on the media via the one
  // shared role; hide/feed-options/likes/shouldPlay stay owned by this tile.
  const pricePlacement: PricePlacement = TILE_PRICE_PLACEMENT.HomeDiscoveryCard;
  const priceStyles = React.useMemo(() => createOnMediaPriceStyles(colors), [colors]);
  const setWishlisted = useStore((state) => state.setWishlisted);
  const isWishlisted = useStore((state) =>
    item.routeId ? state.isWishlisted(item.routeId) : false
  );
  const { show: showToast } = useToast();
  const { requireAuth } = useSignupWall();
  const [organizing, setOrganizing] = React.useState(false);
  const organize = React.useCallback(() => {
    if (requireAuth('save_item')) setOrganizing(true);
  }, [requireAuth]);
  const { saved, pending: savePending, toggle: toggleSaved } = useProductSave(item.routeId, organize);
  React.useEffect(() => { setOrganizing(false); }, [item.routeId]);

  const hasGallery = (item.gallery?.length ?? 0) > 1;
  const sharedTag = !hasGallery && item.media.kind === 'image' && item.routeId
    ? `image-${item.routeId}-0`
    : undefined;

  const measurementKey = item.media.measurementKey;
  const measuredRatio = useMeasuredMediaRatio(measurementKey);
  /* `mediaHeightRatio` is this view model's height ÷ width reservation; a
     decoded ratio from the shared measurement cache is width ÷ height, which is
     why the two branches divide differently. */
  const mediaHeight = Math.round(measuredRatio == null ? tileWidth * item.mediaHeightRatio : tileWidth / measuredRatio);
  const handleCoverLoad = React.useCallback(({ source }: { source: { width: number; height: number } }) => {
    recordMeasuredMediaRatio(measurementKey, source.width, source.height);
  }, [measurementKey]);

  const handleDoubleTapLike = React.useCallback(() => {
    if (!item.routeId) return;
    // Double-tap toggles the like; the bookmark owns collection saves.
    // The store action is optimistic and intent-journaled, with a
    // superseded guard that keeps rapid taps idempotent. Feedback (haptic +
    // burst) is owned by DoubleTapHeart — no second haptic here. A rejected
    // write gets the same honest failure treatment as this tile's save.
    void setWishlisted(item.routeId, !isWishlisted)
      .catch(() => { showToast(t('looks:social.likeFailed'), 'error'); });
  }, [item.routeId, isWishlisted, setWishlisted, showToast, t]);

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
  // Fee-inclusive total (migration-418 wave) — Vinted's tile grammar: the
  // base price stays the financial ceiling; the "incl. protection" figure
  // rides in the SAME price row as a quiet meta caption. Server-stated
  // figure only (commerce block sum or the list wire's fee derivation);
  // a zero/absent fee renders nothing.
  const formattedInclusivePrice =
    item.price.protectionIncludedMinor != null &&
    item.price.protectionIncludedMinor > item.price.currentMinor
      ? formatPrice(item.price.protectionIncludedMinor / 100, item.price.currency, {
          displayMode: 'fiat',
        })
      : null;

  // Social proof: show likes count only for items with significant
  // engagement (> 10 likes) to avoid noise on low-engagement tiles.
  // 2026 research: subtle social proof below price drives discovery
  // engagement without cluttering the tile.
  const showLikes = item.likes > 10;
  // The label only renders above 10, so the plural is guaranteed — one
  // catalog key with the formatted value, no per-locale plural burden.
  const likesLabel = showLikes
    ? t('likesLabel', {
        value: item.likes > 999 ? `${(item.likes / 1000).toFixed(1)}k` : String(item.likes),
      })
    : null;

  // Bump marker (migration 423) — the VM's 'boosted' badge, rendered for
  // the first time. Server-stamped only: no active bump row ⇒ no marker.
  // The caption line is this card's established placement-label position
  // (the same slot the Sponsored disclosure uses) — an on-media chip would
  // invent a second badge grammar for one word.
  const isBumped = item.badges.includes('boosted');

  const accessibilityLabel = [
    isBumped ? 'Bumped' : '',
    item.disclosure ?? '',
    item.identity.primary,
    formattedPrice,
    item.price.originalMinor ? t('wasPrice', { price: formattedOriginalPrice }) : '',
    formattedInclusivePrice ? t('inclProtection', { price: formattedInclusivePrice }) : '',
    item.context?.text ?? '',
    likesLabel ?? '',
    saved ? t('savedState') : '',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={[styles.card, { width: tileWidth }]}>
      <View style={[styles.mediaWrap, { height: mediaHeight }]}>
        <AnimatedPressable
          style={styles.pressable}
          accessible={!hasGallery}
          onPress={() => handleTilePress()}
          onLongPress={() => onLongPress(item)}
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          accessibilityHint={t('tileOpenHint')}
        >
          <DoubleTapHeart
            isLiked={isWishlisted}
            onLike={handleDoubleTapLike}
          >
            <SharedTransitionView
              style={styles.sharedMedia}
              sharedTransitionTag={sharedTag}
            >
              {item.gallery && item.gallery.length > 1 ? (
                <DiscoveryMediaPager key={JSON.stringify([item.routeId, tileWidth, item.gallery.map((media) => media.uri)])}
                  media={item.gallery} width={tileWidth} height={mediaHeight} title={item.identity.primary} onOpen={handleTilePress}
                  onCoverLoad={measurementKey ? handleCoverLoad : undefined}
                  onLongPress={() => onLongPress(item)} />
              ) : item.media.uri ? (
                <CanonicalMediaPreview
                  key={item.media.measurementKey ?? item.media.uri}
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
                  onLoad={measurementKey ? handleCoverLoad : undefined}
                />
              ) : (
                <View style={styles.mediaPlaceholder}>
                  <AppIcon concept="image" size="lg" color="textMuted" decorative />
                  <Text style={styles.mediaPlaceholderText}>{t('photoUnavailable')}</Text>
                </View>
              )}
            </SharedTransitionView>
          </DoubleTapHeart>

          {/* Bottom scrim + on-image price — the one declared `onMedia` slot.
              Scrim, inset, row and money text all come from `priceStyles`;
              the gradient stops come from `ON_MEDIA_PRICE_SCRIM`. */}
          {pricePlacement === 'onMedia' ? (
          <>
            <LinearGradient
              colors={ON_MEDIA_PRICE_SCRIM.colorsFrom(colors)}
              locations={ON_MEDIA_PRICE_SCRIM.locations}
              style={priceStyles.bottomScrim}
              pointerEvents="none"
            />
            <View style={[priceStyles.priceOverlay, hasGallery && priceStyles.priceOverlayClearPager]} pointerEvents="none">
              <View style={priceStyles.priceRowOnMedia}>
                {formattedOriginalPrice ? (
                  // The reference's small sale tag — a fixed micro price-tag
                  // glyph inline in the price row, beside the struck-through
                  // original (DEP-010 `discountPriceTagSmall` / DEP-014
                  // `saleIcon` 12×12). Never a corner badge, never a
                  // fabricated percentage.
                  <AppIcon concept="tag" variant="filled" size="micro" color="danger" decorative />
                ) : null}
                {/* On-media money keeps HomeRailTile's grammar: the financial
                    ceiling with the one-line constraint held — the media is
                    the anchor and the price is a glance value over the scrim. */}
                <Text style={priceStyles.priceOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {formattedPrice}
                </Text>
                {formattedOriginalPrice && (
                  <Text style={priceStyles.priceWasOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                    {formattedOriginalPrice}
                  </Text>
                )}
                {formattedInclusivePrice ? (
                  <Text
                    style={priceStyles.priceInclOnMedia}
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
                  >
                    {t('inclProtection', { price: formattedInclusivePrice })}
                  </Text>
                ) : null}
              </View>
            </View>
          </>
          ) : null}
        </AnimatedPressable>

        {/* Keep Saved separately focusable from the media's detail action. */}
        <Pressable
          onPress={handleSavePress}
          onLongPress={(event) => { event.stopPropagation(); organize(); }}
          disabled={savePending}
          style={({ pressed }) => [styles.saveButton, { opacity: savePending ? 0.6 : pressed ? 0.7 : 1 }]}
          // The label is the same stable a11y contract ProductCard and
          // FlagshipProductCard ship ('Save item' / 'Remove from saved'); the
          // pending state is announced through accessibilityState.busy above,
          // not by swapping the label for a key no catalogue contains.
          accessibilityLabel={saved ? 'Remove from saved' : 'Save item'}
          accessibilityRole="button"
          accessibilityState={{ selected: saved, busy: savePending, disabled: savePending }}
          accessibilityHint="Long press to organize in a collection"
          accessibilityActions={[{ name: 'organize', label: 'Save to a collection' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'organize' && !savePending) organize();
          }}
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
      <View style={styles.caption}>
        <Pressable
          style={({ pressed }) => [styles.meta, pressed && styles.metaPressed]}
          onPress={() => handleTilePress()}
          onLongPress={() => onLongPress(item)}
          accessible={hasGallery}
          accessibilityElementsHidden={!hasGallery}
          importantForAccessibility={hasGallery ? 'yes' : 'no-hide-descendants'}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
        >
          {isBumped ? (
            <Text style={styles.disclosureLabel} numberOfLines={1}>Bumped</Text>
          ) : null}
          {item.disclosure ? (
            <Text style={styles.disclosureLabel} numberOfLines={1}>{item.disclosure}</Text>
          ) : null}
          <Text style={styles.identity} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{item.identity.primary}</Text>
          {item.context || likesLabel ? (
            <View style={styles.metaInfoRow}>
              {item.context ? <Text style={styles.contextText} numberOfLines={1}>{item.context.text}</Text> : null}
              {likesLabel ? (
                <View style={styles.likesRow}>
                  <AppIcon concept="heart" variant="filled" size="micro" color="textMuted" decorative />
                  <Text style={styles.likesText}>{likesLabel}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </Pressable>
        {onFeedOptions ? (
          <AnimatedPressable
            style={styles.feedOptions}
            hitSlop={HitSlop.around(FEED_OPTIONS_VISIBLE_BOX)}
            accessibilityRole="button"
            accessibilityLabel={t('hide.affordance')}
            accessibilityHint={t('hide.affordanceHint')}
            onPress={() => onFeedOptions(item)}
          >
            <AppIcon decorative name="more" size="md" color="textSecondary" />
          </AnimatedPressable>
        ) : null}
      </View>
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
      ...StyleSheet.absoluteFill },
    mediaWrap: {
      position: 'relative',
      // Canonical product-media radius from the one named browse-grid
      // geometry contract — one tile shape across feed and browse grid.
      borderRadius: COMMERCE_GRID_GEOMETRY.browse.mediaRadius,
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
    // Enhanced for better readability in placeholder states.
    mediaPlaceholderText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing + 0.1 } as TextStyle,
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
    // Money is NOT defined here — declared `onMedia` tiles consume the one
    // shared role in `commerce/priceSlot.ts` (no local scrim/price duplicates).
    // ── Below-media metadata ──
    caption: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    meta: {
      flex: 1,
      paddingTop: Space.xsSm, // Enhanced from xs for better visual separation in dense grids
      paddingBottom: Space.xxs,
    },
    metaPressed: { opacity: 0.72 },
    // The overflow control is a 28pt shape inside the row; its 44pt target is
    // completed by the hitSlop below (AGENTS.md §4 hit-area/visible-shape
    // split). Sizing it 48pt made every caption row 48pt tall and pushed ~20pt
    // of dead space under every one-line title across the whole grid.
    feedOptions: {
      width: FEED_OPTIONS_VISIBLE_BOX,
      height: FEED_OPTIONS_VISIBLE_BOX,
      marginTop: Space.xxs,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Paid-placement disclosure — quiet text-only label above the identity.
    // Server-stamped verbatim; subtle muted ink, no pill, no icon chrome
    // (same treatment as ProductDiscoveryTile's disclosureLabel).
    // Enhanced letter spacing for better readability at small sizes.
    disclosureLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing + 0.15 } as TextStyle,
    // Identity: 14sp, medium weight, max 2 lines — the first text element
    // under the media now that the price rides the scrim.
    // Enhanced for better readability in dense grid contexts with subtle letter spacing adjustment.
    identity: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing + 0.05 } as TextStyle,
    metaInfoRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      marginTop: Space.xxs,
      columnGap: Space.smMd, // Increased from sm for better separation in dense grids
      rowGap: Space.xxs },
    // Context: 12sp, secondary color, max one fact
    // The meta role's own tracking curve — tracking is one em curve keyed to
    // size, never a per-px guess at the call site.
    contextText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing } as TextStyle,
    // Social proof: subtle likes row — 12sp muted with small heart glyph.
    // Only shown when likes > 10 to avoid noise on low-engagement tiles.
    // Enhanced spacing for better visual rhythm in dense grids.
    likesRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm },
    likesText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] } as TextStyle,
  });

export default HomeDiscoveryCard;
