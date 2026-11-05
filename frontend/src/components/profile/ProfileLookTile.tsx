import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { SharedTransitionView } from '../SharedTransitionView';
import { Radius, Space, Elevation } from '../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { LookApiItem } from '../../services/looksApi';
import { isVideoUri } from '../../utils/media';

interface ProfileLookTileProps {
  item: LookApiItem;
  onPress: () => void;
  cardWidth: number;
  cardHeight: number;
  gap: number;
}

/**
 * Look tile — 3:4 portrait, media-first fashion portfolio tile.
 * No card container, no title stack, minimal radius (2pt).
 * Consistent cover crop. Small video glyph. Small tagged-piece indicator.
 * Never displays two badges when one visual signal can communicate both.
 */
const ProfileLookTile = React.memo(function ProfileLookTile({
  item,
  onPress,
  cardWidth,
  cardHeight,
  gap,
}: ProfileLookTileProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const isVideo = isVideoUri(item.mediaUrl);
  const hasTags = item.tags && item.tags.length > 0;

  return (
    <AnimatedPressable
      style={[styles.lookCard, { width: cardWidth, marginBottom: gap }]}
      activeOpacity={0.92}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('tile.openLookA11y', { title: item.title })}
      accessibilityHint={t('tile.opensLookHint')}
    >
      <SharedTransitionView
        style={[styles.lookImageWrap, { width: cardWidth, height: cardHeight }]}
        sharedTransitionTag={`look-${item.id}`}
      >
        <CachedImage
          uri={isVideo ? (item.posterUrl ?? item.mediaUrl) : item.mediaUrl}
          style={styles.lookImage}
          containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.xl }}
          contentFit="cover"
          blurhash={item.blurhash ?? undefined}
          previewUri={item.blurhash ? undefined : (item.lqip ?? undefined)}
          focalPoint={item.focalPoint ?? undefined}
          downscaleWidth={cardWidth}
        />
        {/* Single small badge bottom-right — video glyph takes priority,
            tagged indicator only when no video. One visual signal. */}
        {isVideo ? (
          <View style={styles.videoGlyph}>
            <AppIcon concept="play" variant="filled" size="micro" color="textPrimary" style={{ marginLeft: Space.xxs }} decorative />
          </View>
        ) : hasTags ? (
          <View style={styles.tagGlyph} />
        ) : null}
      </SharedTransitionView>
    </AnimatedPressable>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // The card owns the 8pt row gap — matches the shop tile grammar.
  lookCard: { marginBottom: Space.sm },
  // Radius.xl media corner — the shared feed pin grammar (16dp).
  lookImageWrap: { borderRadius: Radius.xl, overflow: 'hidden', position: 'relative' },
  lookImage: { width: '100%', height: '100%' },
  // Small video glyph — white circle with play triangle, subtle shadow
  videoGlyph: {
    position: 'absolute',
    bottom: Space.xsSm,
    right: Space.xsSm,
    width: Space.md + Space.xxs,
    height: Space.md + Space.xxs,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    // Elevation.card — the published "lifted element" shadow role.
    ...Elevation.card,
    shadowColor: colors.shadow,
  },
  // Small tagged-piece indicator — subtle dark dot, no text
  tagGlyph: {
    position: 'absolute',
    bottom: Space.xsSm,
    right: Space.xsSm,
    width: Space.sm,
    height: Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
  },
  });
}

export { ProfileLookTile };
