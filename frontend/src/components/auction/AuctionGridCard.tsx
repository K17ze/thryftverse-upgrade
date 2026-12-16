import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AspectRatio, Control, FeedLayout, LetterSpacing, PressScale, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { resolveAuctionBidCountText } from '../../utils/auctionCopyResolution';
import { resolveAuctionCardMediaProps } from './auctionCardMedia';
import type { AuctionCoverMedia } from '../../services/marketApi';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AuctionCountdown } from './AuctionCountdown';
import { AuctionValueLockup } from './AuctionValueLockup';

interface Props {
  title: string;
  imageUrl: string | null;
  brand?: string | null;
  /** Lot category — the focal-crop fallback when the cover projection
   *  carries no authored focal point (the same treatment the browse card
   *  ships: ProductCard anchors `primaryMedia?.focalPoint ??
   *  getCategoryFocalPoint(item.category)`). */
  category?: string | null;
  /** Cover-media derivative projection — the blurhash/LQIP placeholder and
   *  rendition ladder of the media row that owns `imageUrl`, threaded from
   *  the auction list wire. Null/absent renders the plain image exactly as
   *  before (fail-closed: no fabricated placeholder). */
  coverMedia?: AuctionCoverMedia | null;
  /** 1ZE primary text e.g. "24.60 1ZE" */
  primaryText: string;
  /** Local currency e.g. "£123.00" */
  equivalentText?: string | null;
  /** Value state controls prefix */
  valueState?: 'current' | 'starting' | 'final';
  bidCount: number;
  /** Total watchers — rendered as "N watching" only when the payload
   *  carries the fact (G-15); absent means unknown, never zero. */
  watcherCount?: number;
  countdownText: string;
  urgent?: boolean;
  state: 'live' | 'upcoming' | 'ended';
  viewerState?: 'leading' | 'outbid' | 'watching' | 'not_participating' | 'won' | 'lost' | 'seller';
  onPress: () => void;
  /**
   * Watch state and its toggle. Omitted on surfaces whose payload does not carry
   * a per-card watched flag — the button never guesses. eBay pins the same
   * control on its saved-feed cell: a 32dp heart with 8dp insets and elevation,
   * because watch is a browsing action and burying it on the detail page loses the
   * intent. Here the heart keeps its drawn 24dp glyph but declares the 44dp
   * inline-control floor as its target.
   */
  isWatched?: boolean;
  onToggleWatch?: () => void;
  /** While the toggle request is in flight the control is inert. */
  watchBusy?: boolean;
  /** Card width override (for grid layouts) */
  cardWidth?: number;
  /** Price label for accessibility only */
  priceLabel?: string;
  /**
   * TestID for Maestro/automation semantic selectors. When provided,
   * passes through to the underlying Pressable so Maestro flows can
   * tapOn by id instead of brittle coordinate taps (P0.6).
   */
  testID?: string;
}

function AuctionGridCardBase({
  title,
  imageUrl,
  brand,
  category,
  coverMedia,
  primaryText,
  equivalentText,
  valueState = 'current',
  bidCount,
  watcherCount,
  countdownText,
  urgent,
  state,
  viewerState,
  onPress,
  isWatched,
  onToggleWatch,
  watchBusy,
  cardWidth,
  priceLabel,
  testID }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  /* The compositions always pass a width resolved by `useAuctionHomeLayout`. This
     fallback exists for a card placed without one, and it follows the published
     ladder for the current window rather than assuming a two-column grid with a
     24pt gutter — the rule that made this card disagree with the skeleton standing
     in for it. */
  const w = cardWidth ?? FeedLayout.tileWidth(width, FeedLayout.columnsFor(width));

  // Single personal marker — not both chip and state badge
  const personalLabel = viewerState === 'outbid' ? 'Outbid'
    : viewerState === 'leading' ? 'Leading'
    : null;

  // The a11y label must carry every state the card marks visually —
  // outbid/leading and the ended state are transaction facts, not chrome.
  const a11yParts = [
    title,
    `${priceLabel ? `${priceLabel} ` : ''}${primaryText}`,
    countdownText,
  ];
  if (personalLabel) a11yParts.splice(1, 0, personalLabel);
  if (bidCount > 0) a11yParts.push(resolveAuctionBidCountText(bidCount));
  if (watcherCount != null && watcherCount > 0) a11yParts.push(`${watcherCount} watching`);

  return (
    <AnimatedPressable
      style={[styles.card, { width: w }]}
      scaleValue={0.97}
      activeOpacity={0.95}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yParts.join(', ')}
      testID={testID}
    >
      <View style={styles.imageWrap}>
        <CachedImage
          uri={imageUrl ?? ''}
          style={styles.image}
          containerStyle={styles.imageContainer}
          contentFit="cover"
          // The feed tile's placeholder grammar: authored focal point wins,
          // the category heuristic anchors the crop; BlurHash placeholder
          // with LQIP fallback; the rendition ladder serves the sized file.
          {...resolveAuctionCardMediaProps(coverMedia, category)}
          downscaleWidth={w}
        />
        {/* Single live dot — not a full badge */}
        {state === 'live' && (
          <View style={styles.liveDot} />
        )}
        {/* Watch toggle — the browsing action eBay puts on its saved-feed cell.
            The outer card is a Pressable, so this is a nested one: tapping the
            heart toggles watch and never opens the lot. */}
        {onToggleWatch && (
          // Canonical press feedback: PressScale.icon spring + 0.6 opacity
          // dim replaces the old ({pressed}) style function. watchBusy maps
          // to `disabled` — canonical State.disabledOpacity (0.48) dim and
          // blocked activation, matching the previous contract.
          <AnimatedPressable
            style={[
              styles.watchButton,
              isWatched && styles.watchButtonActive,
            ]}
            onPress={onToggleWatch}
            disabled={watchBusy}
            scaleValue={PressScale.icon}
            activeOpacity={0.6}
            hapticFeedback="none"
            accessibilityRole="switch"
            accessibilityState={{ checked: !!isWatched, disabled: !!watchBusy }}
            accessibilityLabel={isWatched ? 'Remove from watchlist' : 'Add to watchlist'}
            accessibilityHint={isWatched ? 'Stops watching this auction' : 'Get alerts for this auction'}
            testID={testID ? `${testID}-watch` : undefined}
          >
            <AppIcon
              name="heart"
              variant={isWatched ? 'filled' : 'outline'}
              size={IconSize.compact}
              color={isWatched ? 'brand' : 'scrimTextPrimary'}
              accessible={false}
            />
          </AnimatedPressable>
        )}
        {/* Personal state — one compact marker, not a full chip */}
        {personalLabel && (
          <View style={[
            styles.personalMarker,
            viewerState === 'outbid' && styles.personalMarkerOutbid,
            viewerState === 'leading' && styles.personalMarkerLeading,
          ]}>
            <Text style={styles.personalMarkerText}>{personalLabel}</Text>
          </View>
        )}
      </View>

      <View style={styles.body}>
        {brand && <Text style={styles.brand} numberOfLines={1}>{brand}</Text>}
        {/* Current value is the dominant object; the lot name is context. */}
        <AuctionValueLockup
          primaryText={primaryText}
          equivalentText={equivalentText}
          state={valueState}
          scale="supporting"
        />
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{title}</Text>
        <View style={styles.metaRow}>
          <AuctionCountdown text={countdownText} urgent={urgent} compact />
          {bidCount > 0 && (
            <Text style={styles.bidCount}>{resolveAuctionBidCountText(bidCount)}</Text>
          )}
          {watcherCount != null && watcherCount > 0 && (
            <Text style={styles.watcherCount}>{watcherCount} watching</Text>
          )}
        </View>
      </View>
    </AnimatedPressable>
  );
}

const AuctionGridCard = React.memo(AuctionGridCardBase);
AuctionGridCard.displayName = 'AuctionGridCard';
export { AuctionGridCard };

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  card: {
    marginBottom: Space.sm },
  // Watch toggle over the media (eBay's saved-feed heart: 8dp insets, elevation,
  // a scrim so the glyph survives any image). The drawn glyph is compact; the
  // target is the 44dp inline-control floor.
  watchButton: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.full,
    backgroundColor: colors.overlay },
  watchButtonActive: {
    backgroundColor: colors.surface },
  imageWrap: {
    position: 'relative',
    aspectRatio: AspectRatio.portrait,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  imageContainer: {
    borderRadius: Radius.lg,
    overflow: 'hidden' },
  image: {
    width: '100%',
    height: '100%' },
  liveDot: {
    position: 'absolute',
    top: Space.xsSm,
    left: Space.xsSm,
    width: 8,
    height: 8,
    borderRadius: Radius.full,
    backgroundColor: colors.danger,
    borderWidth: Stroke.standard,
    borderColor: colors.overlay },
  personalMarker: {
    position: 'absolute',
    top: Space.xsSm,
    right: Space.xsSm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
  personalMarkerOutbid: {
    backgroundColor: colors.danger },
  personalMarkerLeading: {
    backgroundColor: colors.success },
  personalMarkerText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
 },
  body: {
    paddingTop: Space.sm,
    gap: Space.xs },
  brand: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
 },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.xxs },
  bidCount: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },
  watcherCount: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] } });

