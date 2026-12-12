/**
 * The category index tile — a typography-led index entry, not a media card.
 *
 * A category is a destination, not an object: it has no photograph that stands
 * for it. The composition this surface shipped before — a 60pt grey rounded
 * plate with a glyph inside, then the name — failed the charter's thumbnail
 * test: at 25% scale the screen read as ten identical grey blocks, the exact
 * silhouette §4 names as decorative chrome. The plate was a container around a
 * glyph that does no work on the canvas. What replaced it is the eBay/Vinted
 * category grammar: a small monochrome mark, a strong name, and — only when
 * the taxonomy honestly has children — its count.
 *
 * The glyph is drawn bare at the navigation rung (`IconSize.lg`, 24pt) in a
 * single monochrome treatment (`colors.textPrimary`): no disc, no plate, no
 * container of any kind. The authored vocabulary below is kept exactly as it
 * was — it is the part of this tile that was already product work; what was
 * wrong was the frame around it. Pinterest's category browse is still the
 * retained-resources record for the icon size question (`category_browse_icon_size`
 * 60dp), but that number described a plate this surface no longer draws; the
 * bare mark takes the app's own navigation rung instead.
 *
 * Each category's glyph comes from `CATEGORY_GLYPH_RULES`, an authored
 * vocabulary: the index is icon-led, so eleven identical glyphs would be the
 * same scaffold in a different shape. Rules are ordered most-specific first and
 * read a token built from the taxonomy id and the name, so a category that the
 * vocabulary has never seen falls back to the generic category noun (`tag`)
 * rather than drawing nothing. Nothing here reads the network, and nothing here
 * is per-listing: the icon states what kind of thing the category is, never
 * what happens to be for sale inside it.
 *
 * Widths are resolved by the page through `FeedLayout` so this component never
 * measures the window — an earlier version derived its own width with insets
 * that did not match the page it sat on, and two columns could not fit.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { SkeletonBlock, SkeletonTextLine } from '../flagship/skeleton/SkeletonPrimitives';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { MAX_FONT_SCALE, typographyV2Style } from '../../theme/typography.v2';
import { normalizeTaxonomyToken } from '../../contracts/taxonomy';

/**
 * The glyph is drawn bare on the canvas at the navigation rung — 24pt. The
 * retired 60pt plate needed a 32pt hero glyph to fill its ring; a bare mark
 * beside a strong name does not. `IconSize.lg` is the rung the icon ladder
 * names for "navigation bars, primary action buttons, tab bar items" — a
 * signpost mark, not a banner and not a list action. The same number reserves
 * the skeleton's placeholder box, so the mark swaps in without a geometry
 * shift.
 */
const ICON_GLYPH_SIZE = IconSize.lg;

/**
 * The category mark vocabulary. First match wins, so a specific noun is stated
 * before the branch that contains it — a shoe is not clothing, a home appliance
 * is not the house, and "Beauty & personal care electronics" is beauty before it
 * is electronics.
 *
 * Why this is a short set and not one glyph per category. The index used to map
 * every one of ~60 categories to a distinct stock Ionicons mark (a person, a man,
 * a diamond, a smiley, a chip, a game controller, a basketball, a car…). Read at
 * thumbnail scale that is a wall of mismatched borrowed glyphs — the opposite of
 * the restraint the references ship. The evidence is blunt about it: eBay's
 * category tile (`com.ebay.mobile.browse.browsecategories.ui.compose.CategoryTile`)
 * carries `imageUrl` + `label` and no icon field at all — the references do not
 * draw a bespoke mark per category, they lead with media or with type. This
 * product's taxonomy carries no category imagery, so the faithful move is the
 * other half of that discipline: a small, consistent set of marks that reuses the
 * glyphs the house system already owns, rather than a vendor font stretched to
 * name sixty things.
 *
 * The set is deliberately small and each mark is one the product already draws or
 * the registry already names — no new borrowed noun is introduced. Branch ids
 * carry most of the weight (`elec-`, `home-`, `hob-`, `spt-`) because translated
 * category names are data: the id is the stable token, the name is the fallback
 * that keeps one screen honest when the backend renames a row.
 */
const CATEGORY_GLYPH_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // Garments — the most common leaf, and the one mark that reads as "clothing".
  [/clothing|garment|shirt|dress|trouser|jean|knit|outerwear/, 'shirt-outline'],
  // Bags and luggage.
  [/bag|luggage|handbag/, 'bag-handle-outline'],
  // Devices and screens. The `elec-` id carries the branch even when the section
  // is named after another noun ("Beauty & personal care electronics").
  [/electronic|device|elec-|computer|laptop|phone|mobile|camera|tablet|\btv\b|cinema|audio|headphone|hifi/, 'hardware-chip-outline'],
  // The home branch — one mark for the whole department.
  [/home|kitchen|appliance|cookware|bakeware|tableware|textile|bedding|linen|office|celebration|holiday|diy|tools|hardware|household/, 'home-outline'],
  // Entertainment — media and reading share one mark.
  [/book|magazine|newspaper|video|film|music|instrument|entertainment/, 'film-outline'],
  // Sport, hobbies and collectables — one mark for the leisure branch.
  [/sport|cycling|bicycle|fitness|yoga|running|gym|water|golf|racquet|tennis|squash|badminton|football|team|boxing|martial|combat|equestrian|horse|skate|scooter|outdoor|hiking|trail|climb|^hobbies|trading.card|coins|banknote|memorabilia|stamp|postcard|puzzle|board.game|gaming|game|arts|craft|storage|collectable/, 'basketball-outline'],
  // Vehicles — cars and yachts share one mark.
  [/\bcars?\b|\byachts?\b|\bboats?\b/, 'car-outline'],
  // The department doors last: everything narrower above has already answered.
  // Designer is a mark of standing, drawn by the house layer (the same seal the
  // trust rows use) rather than a borrowed diamond.
  [/designer/, 'verified'],
  [/women/, 'bag-handle-outline'],
  [/\bmen\b/, 'bag-handle-outline'],
  [/kids|child|baby/, 'bag-handle-outline'],
];

/** The generic category noun: a taxonomy row the vocabulary has not met yet. */
const FALLBACK_CATEGORY_GLYPH = 'pricetag-outline';

function categoryGlyph(categoryId: string, title: string): string {
  const token = normalizeTaxonomyToken(`${categoryId} ${title}`);
  for (const [pattern, glyph] of CATEGORY_GLYPH_RULES) {
    if (pattern.test(token)) return glyph;
  }
  return FALLBACK_CATEGORY_GLYPH;
}

interface CategoryTileProps {
  /** Stable taxonomy id — the key the icon vocabulary reads (names are data). */
  categoryId: string;
  title: string;
  /**
   * Caller-owned supporting line. The tile has no words of its own, and a row
   * the taxonomy cannot count renders no line rather than a "0 sections" badge.
   */
  subtitle?: string;
  /** Column width resolved by the page through `FeedLayout.tileWidth`. */
  width: number;
  /** Spoken name for the whole tile: the category it opens, not "a tile". */
  accessibilityLabel?: string;
  onPress: () => void;
}

/**
 * One category per cell, at every depth, on the flat canvas. No photograph is
 * drawn and no label is overlaid on one: the mark is the picture, the name is
 * text on the canvas, and the count is text under it. That is also why there is
 * no scrim and no gradient — a category with no real cover cannot produce a
 * ghost label because there is no image to bake one into.
 */
export function VisualCategoryTile({
  categoryId,
  title,
  subtitle,
  width,
  accessibilityLabel,
  onPress }: CategoryTileProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const glyph = categoryGlyph(categoryId, title);
  return (
    <AnimatedPressable
      style={[styles.tile, { width }]}
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
    >
      <AppIcon name={glyph} size={ICON_GLYPH_SIZE} color="textPrimary" decorative />
      <Text
        style={styles.title}
        numberOfLines={2}
        maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text
          style={styles.subtitle}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
        >
          {subtitle}
        </Text>
      ) : null}
    </AnimatedPressable>
  );
}

/**
 * The loading state's shape: the same cell the loaded tile draws — the glyph's
 * own 24pt box, then the two text lines at their real geometry — so the first
 * real categories replace a footprint rather than a sentence. The retired 60pt
 * plate block is gone with the plate; reserving the mark's box is what keeps
 * the swap from pushing every row down by the glyph's height. The page owns the
 * column count; this owns the cell.
 */
export function VisualCategoryTileSkeleton({ width }: { width: number }) {
  return (
    <View style={[skeletonStyles.tile, { width }]}>
      <SkeletonBlock width={ICON_GLYPH_SIZE} height={ICON_GLYPH_SIZE} radius={Radius.sm} />
      <SkeletonTextLine
        role="itemTitle"
        width={SkeletonGeometry.width.mid}
        style={skeletonStyles.title}
      />
      <SkeletonTextLine
        role="meta"
        width={SkeletonGeometry.width.brief}
        style={skeletonStyles.subtitle}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    tile: { alignItems: 'flex-start' },
    title: {
      ...typographyV2Style('itemTitle'),
      color: colors.textPrimary,
      // The house spacing token keeps the label visually attached to its mark.
      marginTop: Space.sm },
    subtitle: {
      ...typographyV2Style('meta'),
      color: colors.textSecondary,
      marginTop: Space.xs } });
}

/** Static: the placeholder draws no themed ink, only the skeleton primitives. */
const skeletonStyles = StyleSheet.create({
  tile: { alignItems: 'flex-start' },
  title: { marginTop: Space.sm },
  subtitle: { marginTop: Space.xs } });
