/**
 * ClosetMediaGrid — the virtualized media grid for the user's own items
 * (Closet Saved / Wishlist, collection contents).
 *
 * Why this exists as a list that OWNS the scroll
 * ------------------------------------------------------------------------
 * The saved/collection surface is read by scrolling it. Rendering the tiles
 * as Views inside the screen's ScrollView mounts every tile eagerly, so a
 * closet of 300 saved items mounts 300 media views, 300 gradients and 300
 * auction countdowns before the first one leaves the screen (AGENTS.md §16:
 * "Do not render large data sets inside unvirtualized Views"). A
 * VirtualizedList nested inside another vertical ScrollView does not fix
 * that either — it cannot own the scroll, so it cannot recycle.
 *
 * Every reference marketplace app ships this surface the same way: the
 * collection's scroll IS the grid's scroll, and everything above the tiles
 * (tabs, filters, stats, banners) is a header item of that same list. This
 * app already does exactly that on its highest-traffic surface
 * (HomeMasonryFeed + HomeScreen's ListHeaderComponent); this is the same
 * architecture applied to the inventory surface.
 *
 * So the grid takes:
 *  - `listHeader`  — the screen chrome, which scrolls away with the tiles
 *                    exactly as it does today,
 *  - `listEmpty`   — skeleton / empty / load-failed state, inside the list
 *                    so the chrome above it stays reachable (AGENTS.md §14),
 *  - `listFooter`  — surface content that follows the inventory.
 *
 * Grid geometry is FeedLayout's, not local maths: `gridContentInset` plus a
 * per-cell pad of half the gutter resolves to the published 16pt keyline,
 * and `FeedLayout.tileWidth` is the one tile-width formula the app tests
 * (gridColumnsContract). The cell carries the gutter, because FlashList
 * sizes cells from the list's own content box (`windowSize`), not from
 * margins on the tile.
 *
 * Column count stays 3 here by design. FeedLayout's ladder governs the
 * discovery surfaces, where the job is to make unknown items look big; this
 * surface is a user re-scanning items they already saved, where density is
 * the useful property and the tile is purpose-built for 3-column width
 * (AGENTS.md §7). The width maths is still FeedLayout's, so a wider window
 * still gets wider tiles.
 *
 * Preserves all functionality of the unvirtualized mosaic it replaces:
 *  - navigation to ItemDetail (+ shared transition tag)
 *  - save/bookmark toggle, wishlist heart toggle
 *  - sold-state overlay, price-drop signal, honest signal line
 *  - live-auction countdown, long-press → collection picker
 *  - haptics + reduced-motion behaviour, 48pt toggle targets
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Platform,
  Text,
  ActivityIndicator,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Reanimated from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';
import { AppIcon } from '../common/AppIcon';
import { IconHitTarget, IconSize } from '../../theme/iconTokens';
import { Motion } from '../../theme/motionTokens';
import { useStore } from '../../store/useStore';
import { useProductSave } from '../../hooks/useProductSave';
import { useToast } from '../../context/ToastContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { showWishlistChangeOutcome } from '../../platform/product/wishlistFeedback';
import type { Listing } from '../../domain';
import { filterImageUris } from '../../utils/media';
import {
  liveAuctionMsRemaining,
  formatEndsInDuration,
  resolveSavedSignalKind,
} from '../saved/savedItemSignals';
import {
  AspectRatio,
  FeedLayout,
  LetterSpacing,
  PressScale,
  Radius,
  Space,
} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

// AnimatedFlashList crashes on web with Reanimated 4.x (issue #9266).
// Plain FlashList on web; the animated version on native so the header
// border and refresh indicator read scroll position off the UI thread.
const AnimatedFlashList: any = Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList);

const GRID_COLUMNS = 3;
const GRID_GAP = FeedLayout.gridGap;
/** Half the gutter lives in each cell, the rest in the content inset —
 *  together they land on FeedLayout's 16pt keyline. */
const CELL_PAD = GRID_GAP / 2;
const CONTENT_INSET = FeedLayout.gridContentInset;

export interface ClosetMediaGridProps {
  items: Listing[];
  onPressItem: (item: Listing) => void;
  /** Long-press a tile — opens the save-to-collection picker (Saved tab). */
  onItemLongPress?: (item: Listing) => void;
  /** When true, shows a bookmark toggle overlay (Saved tab). */
  showSaveButton?: boolean;
  /** When true, shows a heart toggle overlay (Wishlist tab). */
  showWishlistButton?: boolean;
  /**
   * Screen chrome that must scroll with the inventory (tabs, search, sort,
   * filter chips, banners, identity strip). The grid's own content inset is
   * counter-inset here so authored 16pt keylines stay on 16pt.
   */
  listHeader?: React.ReactNode;
  /** Skeleton / empty / load-failed state, rendered inside the list body. */
  listEmpty?: React.ReactNode;
  /** Content that follows the inventory (e.g. a collection's related row). */
  listFooter?: React.ReactNode;
  /** Animated worklet on native, plain handler on web (issue #9266). */
  scrollHandler?: any;
  refreshControl?: React.ReactNode;
  /** Clearance under the last row so it clears the surface's bottom dock. */
  bottomClearance?: number;
}

export function ClosetMediaGrid({
  items,
  onPressItem,
  onItemLongPress,
  showSaveButton = false,
  showWishlistButton = false,
  listHeader,
  listEmpty,
  listFooter,
  scrollHandler,
  refreshControl,
  bottomClearance = 0 }: ClosetMediaGridProps) {
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Tile geometry from the published grid contract, not local maths.
  const tileW = FeedLayout.tileWidth(SCREEN_W, GRID_COLUMNS);
  const tileH = tileW / AspectRatio.portrait;

  // One renderItem for the whole surface, memoized on values that only
  // change with the surface itself. In a recycled list this is what keeps
  // scrolling to the visible window instead of re-rendering the whole
  // saved set on every parent state change.
  const renderItem = useCallback(
    ({ item }: { item: Listing }) => (
      <View style={styles.cell}>
        <ClosetMediaTile
          item={item}
          tileWidth={tileW}
          tileHeight={tileH}
          onPressItem={onPressItem}
          onLongPressItem={onItemLongPress}
          showSaveButton={showSaveButton}
          showWishlistButton={showWishlistButton}
        />
      </View>
    ),
    [styles, tileW, tileH, onPressItem, onItemLongPress, showSaveButton, showWishlistButton],
  );

  const header = listHeader ? (
    <View style={{ marginHorizontal: -CONTENT_INSET }}>{listHeader}</View>
  ) : null;

  return (
    <AnimatedFlashList
      data={items}
      numColumns={GRID_COLUMNS}
      keyExtractor={(item: Listing) => item.id}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListEmptyComponent={listEmpty ?? null}
      ListFooterComponent={listFooter ?? null}
      contentContainerStyle={{
        paddingHorizontal: CONTENT_INSET,
        paddingTop: Space.xs,
        paddingBottom: bottomClearance,
      }}
      refreshControl={refreshControl}
      onScroll={scrollHandler}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      // The search field lives in the header, so taps and dragging must not
      // dismiss the keyboard before the field has handled them.
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    />
  );
}

// ============================================================================
// ClosetMediaTile — single 3:4 portrait media tile
// ============================================================================
interface TileProps {
  item: Listing;
  tileWidth: number;
  tileHeight: number;
  onPressItem: (item: Listing) => void;
  onLongPressItem?: (item: Listing) => void;
  showSaveButton?: boolean;
  showWishlistButton?: boolean;
}

/**
 * Handlers arrive as stable surface-level callbacks and are bound to the
 * item inside the tile. Inline `() => onPressItem(item)` per cell produced
 * a new prop identity on every render, which defeated memoization exactly
 * where the list recycles tiles.
 */
export const ClosetMediaTile = React.memo(function ClosetMediaTile({
  item,
  tileWidth,
  tileHeight,
  onPressItem,
  onLongPressItem,
  showSaveButton = false,
  showWishlistButton = false }: TileProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();
  const { t: translate } = useAppTranslation('closet');

  const isFav = useStore((state) => state.isWishlisted(item.id));
  const toggleFav = useStore((state) => state.toggleWishlist);
  // Pinterest `pin_unsaved` grammar (OBSERVED via REA) — the undo re-add path.
  const setWishlisted = useStore((state) => state.setWishlisted);
  const { saved: isSaved, pending: savePending, toggle: toggleSaved } = useProductSave(item.id);

  const [imageFailed, setImageFailed] = useState(false);

  const usableImages = filterImageUris(item.images ?? []);
  const primaryImage = usableImages[0] ?? '';
  const hasUsableImage = primaryImage.length > 0;
  const showPlaceholder = !hasUsableImage || imageFailed;

  const hasPriceDrop =
    typeof item.originalPrice === 'number' && item.originalPrice > item.price;
  const isSold = item.isSold === true;

  // One honest signal line — derived only from fields the listing actually
  // carries (live auctionEndsAt, lifecycle status). Never fabricated.
  const signalKind = resolveSavedSignalKind(item, Date.now());
  const auctionMsLeft =
    signalKind === 'endingSoon' ? liveAuctionMsRemaining(item, Date.now()) : null;
  const signalText =
    signalKind === 'endingSoon' && auctionMsLeft !== null
      ? translate('signals.endsIn', { time: formatEndsInDuration(auctionMsLeft) })
      : signalKind === 'reserved'
        ? translate('signals.reserved')
        : signalKind === 'paused'
          ? translate('signals.paused')
          : null;

  const longPressEnabled = onLongPressItem !== undefined;
  const handlePress = useCallback(() => onPressItem(item), [onPressItem, item]);
  const handleLongPress = useCallback(
    () => { onLongPressItem?.(item); },
    [onLongPressItem, item],
  );

  const handleToggleSave = useCallback(
    (e: GestureResponderEvent) => {
      e?.stopPropagation?.();
      void toggleSaved();
    },
    [toggleSaved],
  );

  const handleToggleFav = useCallback(
    async (e: any) => {
      e?.stopPropagation?.();
      haptic.light();
      try {
        const result = await toggleFav(item.id);
        // Pinterest `pin_unsaved` grammar (OBSERVED via REA): the removal
        // direction carries an Undo action — the re-add goes through the
        // explicit set path, and its own honest outcome is what the undo shows.
        showWishlistChangeOutcome(show, result, isFav ? {
          onUndo: () => {
            void setWishlisted(item.id, true)
              .then((undoResult) => { showWishlistChangeOutcome(show, undoResult); })
              .catch(() => {
                show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
              });
          },
        } : undefined);
        if (result.state === 'confirmed' && result.present) haptic.success();
      } catch {
        show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
      }
    },
    [haptic, toggleFav, setWishlisted, isFav, item.id, show],
  );

  return (
    <View style={[styles.tileWrap, { width: tileWidth }]}>
      <AnimatedPressable
        onPress={handlePress}
        onLongPress={longPressEnabled ? handleLongPress : undefined}
        style={styles.tile}
        activeOpacity={0.9}
        scaleValue={PressScale.gentle}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}${item.brand ? `, ${item.brand}` : ''}${isSold ? `, ${translate('signals.sold')}` : ''}${signalText ? `, ${signalText}` : ''}`}
        accessibilityHint={longPressEnabled ? translate('a11y.tileHintLongPress') : translate('a11y.tileHint')}
      >
        {/* Media — 3:4 portrait, full bleed */}
        {showPlaceholder ? (
          <ImageEmptyGraphic
            icon="shirt-outline"
            style={[styles.image, { width: tileWidth, height: tileHeight }]}
          />
        ) : (
          <CachedImage
            uri={primaryImage}
            style={[styles.image, { width: tileWidth, height: tileHeight }]}
            contentFit="cover"
            transition={Motion.transitions.mediaLoad.duration}
            sharedTransitionTag={`image-${item.id}-0`}
            onError={() => setImageFailed(true)}
          />
        )}

        {/* Sold — DEP-009: a full-bleed overlay with a centered label, not a
            corner badge. The media stays recognisable under the scrim. */}
        {isSold ? (
          <View style={styles.soldScrim}>
            <Text style={styles.soldLabel}>{translate('signals.sold')}</Text>
          </View>
        ) : null}

        {/* Save / wishlist toggle — top-right, transparent hit area with
            text-shadow legibility (no circular chrome per AGENTS.md §4) */}
        {(showSaveButton || showWishlistButton) && !isSold ? (
          <View style={styles.toggleRow}>
            {showWishlistButton ? (
              <AnimatedPressable
                onPress={handleToggleFav}
                style={styles.toggleHit}
                activeOpacity={0.7}
                scaleValue={PressScale.icon}
                accessibilityRole="button"
                accessibilityLabel={isFav ? translate('a11y.removeWishlist') : translate('a11y.addWishlist')}
                accessibilityState={{ selected: isFav }}
              >
                <AppIcon
                  name="heart"
                  variant={isFav ? 'filled' : 'outline'}
                  size={IconSize.md - 2}
                  color={isFav ? colors.dangerText : colors.scrimTextPrimary}
                  glyphStyle={styles.toggleGlyph}
                  accessible={false}
                />
              </AnimatedPressable>
            ) : null}
            {showSaveButton ? (
              <AnimatedPressable
                onPress={handleToggleSave}
                style={styles.toggleHit}
                activeOpacity={0.7}
                scaleValue={PressScale.icon}
                accessibilityRole="button"
                accessibilityLabel={isSaved ? translate('a11y.removeSaved') : translate('a11y.addSaved')}
                disabled={savePending}
                accessibilityState={{ selected: isSaved, busy: savePending, disabled: savePending }}
              >
                {savePending ? <ActivityIndicator size="small" color={colors.scrimTextPrimary} /> : <AppIcon
                  name="bookmark"
                  variant={isSaved ? 'filled' : 'outline'}
                  size={IconSize.md - 2}
                  color={isSaved ? colors.brand : colors.scrimTextPrimary}
                  glyphStyle={styles.toggleGlyph}
                  accessible={false}
                />}
              </AnimatedPressable>
            ) : null}
          </View>
        ) : null}

        {/* Bottom gradient + price overlay — media-first, price as secondary
            signal. The discount is encoded inline in the price row as the
            fixed 12dp price-tag glyph beside the struck-through original
            (DEP-010 `discountPriceTagSmall`), never as a corner percentage
            badge — the same grammar the discovery tile ships. */}
        {!isSold ? (
          <>
            <LinearGradient
              colors={['transparent', colors.mediaOverlayScrim]}
              style={styles.bottomScrim}
              pointerEvents="none"
            />
            <View style={styles.priceOverlay} pointerEvents="none">
              {item.brand ? (
                <Text style={styles.brandText} numberOfLines={1}>
                  {item.brand}
                </Text>
              ) : null}
              <View style={styles.priceRowOnMedia}>
                {hasPriceDrop ? (
                  <AppIcon concept="tag" variant="filled" size={IconSize.micro} color="danger" decorative />
                ) : null}
                <Text style={styles.priceText} numberOfLines={1}>
                  {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
                </Text>
                {hasPriceDrop ? (
                  <Text style={styles.priceWasText} numberOfLines={1}>
                    {formatFromFiat(item.originalPrice!, 'GBP', { displayMode: 'fiat' })}
                  </Text>
                ) : null}
              </View>
              {signalText ? (
                <Text style={styles.signalText} numberOfLines={1}>
                  {signalText}
                </Text>
              ) : null}
            </View>
          </>
        ) : null}
      </AnimatedPressable>
    </View>
  );
});

// ============================================================================
// Styles
// ============================================================================
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    cell: {
      // The gutter belongs to the cell, not the tile: FlashList sizes cells
      // from the list's content box, so per-tile margins would just shrink
      // the media and leave the gutter wherever the layout manager pleased.
      paddingHorizontal: CELL_PAD,
      paddingBottom: GRID_GAP },
    tileWrap: {
      // width is set inline per tile
    },
    tile: {
      // cardMedia role (Radius.xl = 16pt) — the canonical product-tile
      // corner; listing tiles share one radius across closet, discovery,
      // and feed grids (surfaceRadiusRules.ts).
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
      position: 'relative' },
    image: {
      borderRadius: Radius.xl },
    // Sold state — DEP-009 full-bleed overlay; the label centres inside it.
    soldScrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center' },
    soldLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.scrimTextPrimary,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase' },
    // Toggle row
    toggleRow: {
      position: 'absolute',
      top: 0,
      right: 0,
      flexDirection: 'row',
      gap: 0 },
    // 48pt hit area (DEP-012/DEP-063 — IconHitTarget.preferred) — the glyph
    // stays small; only the target grows. No resting plate.
    toggleHit: {
      width: IconHitTarget.preferred,
      height: IconHitTarget.preferred,
      alignItems: 'center',
      justifyContent: 'center' },
    toggleGlyph: {
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 4 },
    // Bottom price overlay — DEP-014's fixed-height band carries the scrim
    // (semantic mediaOverlayScrim), DEP-011's measured inset: 8dp side
    // insets (Space.sm) and 10dp off the bottom edge (Space.smPlus).
    bottomScrim: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: Space.xxl },
    priceOverlay: {
      position: 'absolute',
      bottom: Space.smPlus,
      left: Space.sm,
      right: Space.sm },
    priceRowOnMedia: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      flexWrap: 'wrap' },
    // Struck original — meta rung, secondary on-scrim ink, line-through.
    // The discount itself is encoded by the 12dp price-tag glyph beside it
    // (DEP-010), never as a fabricated percentage badge.
    priceWasText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.scrimTextSecondary,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 },
    // Brand label — recognition cue above price. In a closet the user is
    // re-scanning known items; brand is the fastest recognition signal.
    brandText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.scrimTextPrimary,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3,
      marginBottom: Space.xxs },
    priceText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.scrimTextPrimary,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 },
    // One-line honest signal metadata ("Ends in 2h", "Reserved") — same
    // scrim treatment as price so it reads as data, not chrome.
    signalText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.scrimTextPrimary,
      marginTop: Space.xxs,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 } });
