/**
 * priceSlot — the single money-placement grammar for every commerce tile.
 *
 * Five tiles render a price in one of exactly three declared placements. This
 * module owns the declaration and the ONE on-media style role they share, so
 * no tile paints its own bottomScrim/priceOnMedia/priceWasOnMedia block.
 *
 * Label OBSERVED naming only (REA wave 9, `Price` query): Pinterest ships a
 * `com.pinterest.activity.pin.view.pdp.PdpPriceAndStockInfoView`; class names
 * do not prove placement, geometry or behaviour. Placement policy below is a
 * product decision for Thryftverse, not a parity claim.
 */
import { StyleSheet, type TextStyle } from 'react-native';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { ThemeColors } from '../../theme/ThemeContext';

/**
 * Declared slot. `onMedia` = price over the media scrim (feed/browse/rail);
 * `belowMedia` = price in the card's info block (full product card);
 * `a11yOnly` = media-only mosaic, price carried in the accessibility label.
 */
export type PricePlacement = 'onMedia' | 'belowMedia' | 'a11yOnly';

/** One declaration consumed by all five tile implementations. */
export const TILE_PRICE_PLACEMENT = {
  ProductCard: 'belowMedia',
  ProductDiscoveryTile: 'onMedia',
  HomeDiscoveryCard: 'onMedia',
  HomeRailTile: 'onMedia',
  ProfileShopTile: 'a11yOnly',
} as const satisfies Record<string, PricePlacement>;

/** Shared text-shadow offset — every on-media money glyph uses one offset. */
const PRICE_GLYPH_SHADOW_OFFSET = { width: 0, height: 1 } as const;

/**
 * The one on-media money role. Every `placement: 'onMedia'` tile spreads this
 * instead of duplicating a scrim/overlay/price block. Values are the published
 * priceGrid/meta roles and Space rungs — unification is visually neutral with
 * the three prior local implementations.
 */
export function createOnMediaPriceStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // DEP-008 bottom-band gradient. Geometry lives here; the gradient's colors
    // are supplied by the tile from `colors.mediaOverlayScrim`.
    bottomScrim: {
      ...StyleSheet.absoluteFill },
    // DEP-011 measured inset: Space.sm side rails, Space.smPlus off the bottom.
    priceOverlay: {
      position: 'absolute',
      left: Space.sm,
      right: Space.sm,
      bottom: Space.smPlus },
    // Gallery tiles reserve the pager counter corner (~56pt incl. its insets).
    priceOverlayClearPager: {
      right: Space.xxl + Space.sm },
    priceRowOnMedia: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      flexWrap: 'wrap' },
    // Dense-grid money role in fixed on-scrim ink over the bottom gradient.
    priceOnMedia: {
      fontSize: TypographyV2.priceGrid.size,
      lineHeight: TypographyV2.priceGrid.lineHeight,
      fontFamily: TypographyV2.priceGrid.fontFamily,
      letterSpacing: TypographyV2.priceGrid.letterSpacing,
      color: colors.scrimTextPrimary,
      fontVariant: ['tabular-nums'],
      textShadowColor: colors.overlay,
      textShadowOffset: PRICE_GLYPH_SHADOW_OFFSET,
      textShadowRadius: 3 } as TextStyle,
    // Struck original — meta role, secondary on-scrim ink, line-through.
    priceWasOnMedia: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.scrimTextSecondary,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
      textShadowColor: colors.overlay,
      textShadowOffset: PRICE_GLYPH_SHADOW_OFFSET,
      textShadowRadius: 3 } as TextStyle,
    // Fee-inclusive total (migration-418 wave) — the Vinted tile grammar:
    // the base price stays the financial ceiling; the "incl. protection"
    // figure rides beside it in the SAME meta role and ink as the struck
    // original, WITHOUT the line-through (it is a total, not a former
    // price). One row, one glance — no new metadata line.
    priceInclOnMedia: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.scrimTextSecondary,
      fontVariant: ['tabular-nums'],
      textShadowColor: colors.overlay,
      textShadowOffset: PRICE_GLYPH_SHADOW_OFFSET,
      textShadowRadius: 3 } as TextStyle,
  });
}

/** Canonical gradient stops for the on-media price scrim (one grammar). */
export const ON_MEDIA_PRICE_SCRIM = {
  colorsFrom: (colors: ThemeColors): [string, string] => ['transparent', colors.mediaOverlayScrim],
  locations: [0.5, 1] as [number, number],
} as const;
