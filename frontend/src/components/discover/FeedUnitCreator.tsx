/**
 * Feed unit composition — the shared owner for everything a feed tile needs to
 * draw itself.
 *
 * Why this exists. The masonry grid used to render each unit type with its own
 * hand-written component: measured-ratio plumbing, media frame, scrim gradient,
 * press wrapper and accessibility wording were written separately for look
 * tiles, poster tiles, moodboard tiles and rails. Five copies of one mechanism
 * is not five features; it is one rule implemented five times, which is why
 * they drifted (different scrim stops, different press options, one tile that
 * measured decoded geometry and others that did not).
 *
 * The shape follows how the shipped Pinterest feed composes a feed row. Its
 * story types do not know how to inflate themselves; each is paired with a
 * small `*StoryViewCreator` whose only job is `getCreator(): Function0<View>`
 * (e.g. `com.pinterest.feature.core.view.StructuredFeedGridSectionStoryViewCreator`,
 * evidence ev_31edab5bb1f05788fe9d76e1009e0eb7f3b2c47232a721b641fabb106efca30d),
 * and every creator extends one base that carries `context`, `scope`,
 * `gridFeatureConfig`, `networkStateStream`, `userRepository`, `pinalytics`
 * and `trackingParamAttacher`. Capability is injected once into the registry;
 * a card receives it instead of re-plumbing it. That is an engineering pattern,
 * not a copy of their surface.
 *
 * In React terms: a unit type maps to a creator that receives one
 * `FeedRenderContext` (geometry + capability) and returns the tile. The grid
 * keeps owning layout and pagination; this module owns what a unit looks like
 * and how it responds to being touched.
 */

import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { AspectRatio, Radius, Space } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO } from '../../utils/listingMediaGeometry';
import { useMediaAspectRatio } from '../../utils/measuredMediaRatio';

/** Authored focal point, in normalised 0–1 coordinates. `CachedImage` maps it to
 *  `contentPosition`, so a garment or shoe keeps its silhouette instead of being
 *  centre-cropped (AGENTS.md §15: "Do not rely on `cover` blindly"). */
export interface MediaFocalPoint {
  x: number;
  y: number;
}

/** The frame every media object in the stagger shares. 16pt is Pinterest's
 *  shipped media corner (`dimen/corner_radius_gs_lego` in base.apk) and is
 *  already what the listing tile uses; keeping it here means a new unit type
 *  cannot invent a fourth radius. */
export const FEED_MEDIA_RADIUS = Radius.xl;

/** Which measured-ratio namespace a unit writes into. The owner layer keeps this
 *  a closed set (`measuredMediaRatioKey`), so a new feed unit type has to be
 *  named there deliberately instead of inventing a storage key at the call site. */
export type FeedMediaOwner = 'listing' | 'look' | 'poster';

/**
 * Editorial reservations for unit types whose source rows carry no media
 * geometry. They are first-paint shapes, not measured truth: the feed must lay
 * something out before the image decodes, and these are the art-direction
 * targets for those surfaces. `FeedMediaUnit` treats them as the last fallback
 * after any authoritative ratio, so a real decode always wins. Named from the
 * published aspect grammar rather than re-invented as literals here.
 */
export const LOOK_MEDIA_ASPECT_RATIO = AspectRatio.marketplace;
export const POSTER_MEDIA_ASPECT_RATIO = AspectRatio.portraitTall;

/** Geometry the grid resolved for this row, passed to every creator so tiles
 *  never measure the window themselves. `colWidth` is the column width the tile
 *  is laid out at; `gap` is the cell gutter between columns and below a row;
 *  `horizontalPadding` is the grid edge inset, so a full-bleed rail can counter
 *  it and still land its first card on the same tile rail. */
export interface FeedUnitGeometry {
  colWidth: number;
  gap: number;
  horizontalPadding: number;
  numColumns: number;
}

/** Capability a unit may use, injected by the grid rather than reached for.
 *  Mirrors the reference base's role: one object carries what every card needs
 *  so adding a capability touches one place. */
export interface FeedUnitCapabilities {
  /** Retries a failed feed module from inside a unit. */
  onModuleRetry?: () => void;
}

export interface FeedRenderContext extends FeedUnitGeometry, FeedUnitCapabilities {}

/**
 * The width a unit's media is actually laid out at, honouring its masonry span.
 * Requesting a derivative at the wrong width is a silent quality loss: a
 * full-width unit served a column-width rendition renders upscaled and soft, and
 * a single-column cell served a wide rendition downloads pixels it will never
 * show. This was previously expressed once, for listings only, inside the grid.
 */
export function feedMediaWidth(geometry: FeedUnitGeometry, span?: number): number {
  const columns = Math.max(1, Math.min(span ?? 1, geometry.numColumns));
  return columns >= geometry.numColumns
    ? geometry.colWidth * geometry.numColumns + geometry.gap
    : geometry.colWidth * columns + geometry.gap * (columns - 1);
}

/** The wrapper the grid puts around every unit: half a gutter on each side so
 *  two columns share one gap, and the full gutter below so rows are spaced by
 *  the grid rather than by each tile's own padding. Written once here; a unit
 *  type no longer restates it. `style` composes the frame a caller needs beyond
 *  the gutter (a full-bleed row, a spanning width) without re-declaring it. */
export function FeedUnitFrame({ gap, style, children }: {
  gap: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <View style={[{ paddingHorizontal: gap / 2, paddingBottom: gap }, style]}>
      {children}
    </View>
  );
}

/** A media-backed unit: reserved aspect refined by the cover's real decoded
 *  geometry, shared corner and scrim, then either a pressable or an image-role
 *  static. This is the single place feed media behaves the same way. */
export interface FeedMediaUnitProps {
  /** Namespace for measured-ratio storage so two units sharing a cover URL do
   *  not overwrite each other's measurement. */
  mediaOwner: FeedMediaOwner;
  unitId: string;
  mediaUri: string;
  /** Aspect ratio to lay the frame out with: the server-resolved value when the
   *  feed carried one, otherwise the authored reservation. Pass `null` when no
   *  authoritative ratio exists, and the measured decode supplies it. */
  reservedAspectRatio: number | null;
  /** Where the scrim begins. Authored per surface: a title-heavy look needs
   *  more readable band than a creator handle. */
  scrimStart?: number;
  /** Decodable BlurHash LQIP — server-truth placeholder, omitted when the
   *  source media has none. Feed units carry these as nullable server fields,
   *  so null is accepted and passed through as absence. */
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: MediaFocalPoint | null;
  /** Overlay content drawn above the scrim. */
  overlay?: React.ReactNode;
  /** Chrome drawn over the media that is not part of the reading order, e.g.
   *  a play mark or an item-count mark. */
  badge?: React.ReactNode;
  /** The width this media box is laid out at, in logical dp. Passed to the
   *  shared decoder as its rendition target so a feed tile never downloads a
   *  full-resolution image for a 170pt cell. */
  mediaWidth: number;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress?: () => void;
  testID?: string;
}

/**
 * The feed's authored unavailable-media state. A tile keeps its frame, its
 * radius and its textual identity when the cover cannot be read; the decode
 * state machine itself stays in `CachedImage`, which owns error detection,
 * candidate fallback and reset on a recycled source. Never a blank rectangle,
 * never unrelated stock imagery (AGENTS.md §11: no fabricated data).
 */
export function FeedMediaFallback({ style }: { style?: React.ComponentProps<typeof View>['style'] }) {
  const { colors } = useAppTheme();
  return (
    <View
      testID="discovery-media-fallback"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, style, { alignItems: 'center', justifyContent: 'center' }]}
    >
      <AppIcon concept="image" size={IconSize.compact} color={colors.textMuted} accessible={false} />
    </View>
  );
}

/* Referentially stable so `CachedImage`'s memo comparator can skip them — inline
   style objects would force a re-render on every parent update, which is exactly
   the cost a virtualized feed cannot pay per cell. */
const feedMediaStyles = StyleSheet.create({
  transparentFill: { backgroundColor: 'transparent' },
  /* The collage split: the cover leads, the supporting cells recede. */
  collageLead: { flex: 1.35, backgroundColor: 'transparent' },
  collageSupportGroup: { flex: 0.9, gap: Space.xxs },
  collageSupport: { flex: 1, backgroundColor: 'transparent' },
});

export interface FeedCollageCell {
  uri: string;
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: MediaFocalPoint | null;
}

/**
 * The width each collage cell actually occupies, derived from the same flex
 * weights the layout uses. A cell asked for the wrong rendition is either soft
 * (asked too small) or wasteful (asked too large); deriving both from one set of
 * weights is what keeps them from drifting apart.
 */
export function feedCollageCellWidth(mediaWidth: number, cellCount: number): number[] {
  if (cellCount <= 1) return [mediaWidth];
  const lead = mediaWidth * (1.35 / 2.25);
  const support = mediaWidth * (0.9 / 2.25);
  return [Math.round(lead), ...Array.from({ length: cellCount - 1 }, () => Math.round(support))];
}

/**
 * A collage draws its cells through the same decoder every other media unit
 * uses. The composition itself — the authored frame, the split, the text band —
 * stays with the surface, because a collage's shape belongs to its layout and not
 * to any one image inside it, which is why it is not a `FeedMediaUnit`.
 */
export function FeedCollageMedia({ cells, mediaWidth }: {
  cells: FeedCollageCell[];
  mediaWidth: number;
}) {
  const widths = feedCollageCellWidth(mediaWidth, cells.length);
  return (
    <>
      <CachedImage
        uri={cells[0].uri}
        style={StyleSheet.absoluteFill}
        containerStyle={feedMediaStyles.collageLead}
        blurhash={cells[0].blurhash ?? undefined}
        previewUri={cells[0].blurhash ? undefined : (cells[0].lqip ?? undefined)}
        focalPoint={cells[0].focalPoint ?? undefined}
        downscaleWidth={widths[0]}
        fallback={<FeedMediaFallback />}
        accessibilityElementsHidden
      />
      {cells.length > 1 ? (
        <View style={feedMediaStyles.collageSupportGroup}>
          {cells.slice(1).map((cell, index) => (
            <CachedImage
              key={cell.uri}
              uri={cell.uri}
              style={StyleSheet.absoluteFill}
              containerStyle={feedMediaStyles.collageSupport}
              blurhash={cell.blurhash ?? undefined}
              previewUri={cell.blurhash ? undefined : (cell.lqip ?? undefined)}
              focalPoint={cell.focalPoint ?? undefined}
              downscaleWidth={widths[index + 1]}
              fallback={<FeedMediaFallback />}
              accessibilityElementsHidden
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

/** The collage frame every authored multi-image unit shares. */
export function FeedCollageFrame({ aspectRatio, children }: {
  aspectRatio: number;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      style={{
        aspectRatio,
        borderRadius: FEED_MEDIA_RADIUS,
        overflow: 'hidden',
        backgroundColor: colors.surfaceAlt,
        flexDirection: 'row',
        gap: Space.xxs,
      }}
    >
      {children}
    </View>
  );
}

/** The scrim every media unit fades into before text is drawn on it. `scrimStart`
 *  is authored per surface because a title-heavy tile needs a wider readable band
 *  than a creator handle, but the colour and the fade shape are not a per-tile
 *  choice. */
export function FeedMediaScrim({ scrimStart = 0.5 }: { scrimStart?: number }) {
  const { colors } = useAppTheme();
  return (
    <LinearGradient
      colors={['transparent', colors.mediaOverlayScrim]}
      locations={[scrimStart, 1]}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

/**
 * The press grammar for a feed unit: a deliberate open gets gentle scale, opacity
 * and a light haptic; a unit with no destination is exposed as an image, never as
 * a control that does nothing. One implementation so a tile cannot ship a fourth
 * press feel.
 */
export function FeedUnitPress({ onPress, accessibilityLabel, accessibilityHint, children }: {
  onPress?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  children: React.ReactNode;
}) {
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
        {children}
      </View>
    );
  }
  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      activeOpacity={0.9}
      scaleValue={0.98}
      hapticFeedback="light"
    >
      {children}
    </AnimatedPressable>
  );
}

export function FeedMediaUnit({
  mediaOwner,
  unitId,
  mediaUri,
  reservedAspectRatio,
  scrimStart = 0.5,
  blurhash,
  lqip,
  focalPoint,
  overlay,
  badge,
  mediaWidth,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  testID,
}: FeedMediaUnitProps) {
  const { colors } = useAppTheme();

  /* The reservation is what the layout was computed with; the measured ratio is
     what the image actually decoded to. The precedence between them — and the rule
     that a measurement must never contradict the API — lives in the media-geometry
     owner (`useMediaAspectRatio`), because it is the same decision every surface
     with a pre-decode frame has to make. */
  const { sourceUri, ratio, onLoad: handleCoverLoad } = useMediaAspectRatio({
    owner: mediaOwner,
    ownerId: unitId,
    uri: mediaUri,
    authoritative: reservedAspectRatio,
    reservation: DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  });

  const media = (
    <View
      style={{
        aspectRatio: ratio,
        borderRadius: FEED_MEDIA_RADIUS,
        overflow: 'hidden',
        backgroundColor: colors.surfaceAlt }}
      testID={testID}
    >
      {/* One media mechanism for the whole feed. The listing tile already renders
         through CachedImage; look, poster and moodboard now use the same decoder,
         so they get its rendition ladder (no full-resolution download for a
         column-width cell), its LQIP preview crossfade matched to the final crop,
         its low-priority handling for offscreen cells, its `content://` path, and
         its reset-on-new-source failure keying — none of which a per-tile image
         component can be trusted to keep in step. The unavailable-media *drawing*
         stays the feed's own, so a failed tile keeps its shape and text. */}
      <CachedImage
        uri={sourceUri}
        style={StyleSheet.absoluteFill}
        containerStyle={feedMediaStyles.transparentFill}
        blurhash={blurhash ?? undefined}
        previewUri={blurhash ? undefined : (lqip ?? undefined)}
        focalPoint={focalPoint ?? undefined}
        downscaleWidth={mediaWidth}
        onLoad={handleCoverLoad}
        fallback={<FeedMediaFallback />}
        accessibilityElementsHidden
      />
      <FeedMediaScrim scrimStart={scrimStart} />
      {overlay}
      {badge}
    </View>
  );

  return (
    <FeedUnitPress
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    >
      {media}
    </FeedUnitPress>
  );
}

/** The overlay band every media unit places its text in, at the same inset so
 *  a look title and a poster handle sit on the same baseline. */
export const FEED_OVERLAY_INSET = Space.smMd;
