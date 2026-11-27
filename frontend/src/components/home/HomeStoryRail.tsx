import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { HorizontalRail } from '../HorizontalRail';
import { PremiumSkeletonTile } from '../flagship/skeleton/PremiumSkeletonTile';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import type { PosterStory } from '../../services/postersApi';
import { PosterStoryArtwork } from './PosterStoryArtwork';

const POSTER_CARD_WIDTH = 76;
const POSTER_CARD_HEIGHT = 135;

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface HomeStoryRailProps {
  postersLoading: boolean;
  posters: PosterStory[];
}

export function HomeStoryRail({ postersLoading, posters }: HomeStoryRailProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('home');
  const navigation = useNavigation<NavT>();

  if (postersLoading) {
    return (
      <View style={styles.postersSection}>
        <HorizontalRail contentContainerStyle={styles.postersScroll}>
          {Array.from({ length: 4 }).map((_, index) => (
            <PremiumSkeletonTile
              key={`poster-skeleton-${index}`}
              width={POSTER_CARD_WIDTH}
              height={POSTER_CARD_HEIGHT}
              borderRadius={Radius.xl}
            />
          ))}
        </HorizontalRail>
      </View>
    );
  }

  if (posters.length === 0) return null;

  // Sort stories: unwatched-first, then watched
  const sortedPosters = [...posters].sort((a, b) => {
    if (a.seenByViewer === b.seenByViewer) return 0;
    return a.seenByViewer ? 1 : -1;
  });
  const unwatchedCount = posters.filter((s) => !s.seenByViewer).length;

  return (
    <View style={styles.postersSection}>
      <HorizontalRail
        contentContainerStyle={styles.postersScroll}
      >
        {sortedPosters.map((story, idx) => {
          const isUnwatched = !story.seenByViewer;
          // Show unwatched badge on the first unwatched story
          const showUnwatchedBadge = isUnwatched && idx === 0 && unwatchedCount > 1;
          // One tile body for both states — the unwatched treatment is only
          // a ring + fresh dot, not a forked layout. No full-tile scrim: the
          // artwork is the anchor and the caption chip carries its own
          // legibility surface.
          const tileBody = (
            <>
              <PosterStoryArtwork story={story} />
              <View style={styles.posterCreatorOverlay}>
                <Text style={styles.posterCreatorName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  @{story.creator.username ?? story.creatorId}
                </Text>
                <View
                  style={isUnwatched ? styles.posterFreshDot : styles.posterSeenDot}
                  accessible={false}
                />
              </View>

              {story.totalFrameCount > 1 && (
                <View style={styles.frameCountBadge} accessible={false}>
                  <AppIcon name="layers" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                  <Text style={styles.frameCountBadgeText}>{story.totalFrameCount}</Text>
                </View>
              )}

              {showUnwatchedBadge && (
                <View style={styles.unwatchedBadge} accessible={false}>
                  <Text style={styles.unwatchedBadgeText}>{t('stories.newCount', { count: unwatchedCount })}</Text>
                </View>
              )}
            </>
          );
          return (
            <AnimatedPressable
              key={story.id}
              style={styles.posterCard}
              onPress={() => { haptic.light(); navigation.navigate('PosterViewer', { storyId: story.id }); }}
              accessibilityRole="button"
              accessibilityLabel={t('stories.cardA11y', {
                handle: story.creator.username ?? story.creatorId,
                state: isUnwatched ? t('stories.cardA11yNew') : '' })}
              accessibilityHint={t('stories.cardA11yHint')}
            >
              {isUnwatched ? (
                <View style={styles.posterTileRing}>
                  <View style={styles.posterTileInner}>{tileBody}</View>
                </View>
              ) : (
                <View style={[styles.posterTile, styles.posterTileSeen]}>{tileBody}</View>
              )}
            </AnimatedPressable>
          );
        })}
      </HorizontalRail>

    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  postersSection: {
    marginTop: 0,
    paddingBottom: Space.sm },
  postersScroll: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xxs,
    gap: Space.sm },
  posterCard: {
    width: POSTER_CARD_WIDTH },
  posterTile: {
    width: POSTER_CARD_WIDTH,
    height: POSTER_CARD_HEIGHT,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceAlt },
  posterTileRing: {
    width: POSTER_CARD_WIDTH,
    height: POSTER_CARD_HEIGHT,
    borderRadius: Radius.rail,
    borderWidth: Stroke.emphasis,
    borderColor: colors.brand },
  posterTileInner: {
    flex: 1,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceAlt },
  posterTileSeen: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  posterCreatorOverlay: {
    position: 'absolute',
    left: 5,
    right: 5,
    bottom: 5,
    minHeight: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.xsSm,
    borderRadius: RadiusRoleValue.compactControl,
    backgroundColor: colors.overlay },
  posterCreatorName: {
    flex: 1,
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold },
  posterFreshDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    backgroundColor: colors.brand },
  posterSeenDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    backgroundColor: colors.border },
  frameCountBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    backgroundColor: colors.overlay,
    borderRadius: Radius.md,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs },
  frameCountBadgeText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.bold },
  unwatchedBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: colors.brand,
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs },
  unwatchedBadgeText: {
    color: colors.textInverse,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.bold },
});
