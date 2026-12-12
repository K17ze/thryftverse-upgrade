import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipState, SkeletonBlock, SkeletonImage, SkeletonTextLine } from '../flagship';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AspectRatio, FeedLayout, Radius, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import type { LookApiItem } from '../../services/looksApi';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';

const GRID_GAP = FeedLayout.gridGap;

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface ProfileLooksGridProps {
  looks: LookApiItem[];
  isLoading: boolean;
  error: string | null;
  isSelfProfile: boolean;
  onRetry: () => void;
  onCreateLook: () => void;
  navigation: NavT;
}

export function ProfileLooksGrid({
  looks,
  isLoading,
  error,
  isSelfProfile,
  onRetry,
  onCreateLook,
  navigation }: ProfileLooksGridProps) {
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  /* Columns and tile width from the published grid owner. This was `(SCREEN_W -
   * Space.xl - GRID_GAP * 2) / 3`: a hard-coded three columns on every window, which
   * is what the ladder returns only from 590 dp up — so on a phone it rendered three
   * looks tiles where the design system specifies two readable ones, with its own edge
   * inset and gap constants beside it. */
  const looksColumns = FeedLayout.columnsFor(SCREEN_W);
  const tileWidth = FeedLayout.tileWidth(SCREEN_W, looksColumns);
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // The three list states are area states, not bespoke copy blocks — the
  // shared FlagshipState surface owns the anatomy (glyph, headline, body,
  // recovery action) per the references' named state-surface pattern
  // (Vinted `VintedEmptyStateView`/`VintedLoaderView`, VNT-048).
  if (isLoading && looks.length === 0) {
    // EBAY-011: the loading state is a same-slot grid skeleton reserving the
    // tile anatomy (portrait media + caption + meta row), not the generic
    // 3-bar shimmer block.
    return (
      <View accessibilityLabel="Loading looks">
        <LooksGridSkeleton tileWidth={tileWidth} />
      </View>
    );
  }

  if (error && looks.length === 0) {
    return (
      <View style={styles.stateWrap}>
        <FlagshipState
          variant="error"
          icon="cloud-offline-outline"
          title="Looks could not be loaded"
          actionLabel="Retry"
          onAction={onRetry}
        />
      </View>
    );
  }

  if (looks.length === 0 && !error) {
    return (
      <View style={styles.stateWrap}>
        <FlagshipState
          variant="empty"
          icon="camera-outline"
          title="No Looks yet"
          subtitle={isSelfProfile ? 'Share your first outfit.' : 'This member has not shared any public Looks.'}
          actionLabel={isSelfProfile ? 'Create Look' : undefined}
          onAction={isSelfProfile ? onCreateLook : undefined}
        />
      </View>
    );
  }

  return (
    <View style={styles.grid}>
      {looks.map((look) => {
        const captionPreview = look.caption
          ? look.caption.split('\n').find(Boolean)?.slice(0, 60)
          : undefined;
        const a11yLabel = captionPreview
          ? `Look: ${captionPreview}, ${look.tags.length} pieces, ${look.likeCount} likes`
          : `Look, ${look.tags.length} pieces, ${look.likeCount} likes`;

        return (
          <AnimatedPressable
            key={look.id}
            style={[styles.tile, { width: tileWidth }]}
            activeOpacity={0.9}
            onPress={() => navigation.navigate('LookDetail', { lookId: look.id })}
            accessibilityRole="button"
            accessibilityLabel={a11yLabel}
          >
            <View style={styles.tileImageWrap}>
              {/* Tile-weight delivery: the grid was downloading full-resolution
                  originals into 178pt slots. downscaleWidth snaps to the
                  derivative bucket for the tile's physical pixels, and the
                  look's own blurhash/focal point give it the same progressive,
                  art-directed treatment the discovery grid ships. */}
              <CachedImage
                uri={look.mediaType === 'video' ? (look.posterUrl ?? look.mediaUrl) : look.mediaUrl}
                style={styles.tileImage}
                contentFit="cover"
                downscaleWidth={tileWidth}
                blurhash={look.blurhash ?? undefined}
                focalPoint={look.focalPoint ?? undefined}
                emptyLabel="Look"
                emptyIcon="image-outline"
              />
            </View>
            {captionPreview ? (
              <Text style={styles.tileCaption} numberOfLines={1}>{captionPreview}</Text>
            ) : null}
            <View style={styles.tileMeta}>
              <View style={styles.metaItem}>
                <AppIcon concept="cart" size="micro" color="textMuted" decorative />
                <Text style={styles.metaText}>{look.tags.length}</Text>
              </View>
              <View style={styles.metaItem}>
                <AppIcon concept="heart" size="micro" color="textMuted" decorative />
                <Text style={styles.metaText}>{look.likeCount}</Text>
              </View>
            </View>
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Space.md,
    gap: GRID_GAP },
  tile: {
    marginBottom: Space.smMd },
  tileImageWrap: {
    width: '100%',
    aspectRatio: AspectRatio.portrait,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  tileImage: {
    width: '100%',
    height: '100%' },
  tileCaption: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    marginTop: Space.xsSm },
  tileMeta: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  metaText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  stateWrap: {
    paddingVertical: Space.xxl + Space.md,
    paddingHorizontal: Space.md } });
}

// ── Looks grid loading skeleton (EBAY-011 same-slot loading) ──
// Reserves the tile anatomy rung for rung: the AspectRatio.portrait media
// box at the live tileWidth, the caption line and the two-item meta row —
// inside the same grid padding/gap the live grid declares.
function LooksGridSkeleton({ tileWidth, count = 9 }: { tileWidth: number; count?: number }) {
  return (
    <View style={looksSkeletonStyles.grid}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={[looksSkeletonStyles.tile, { width: tileWidth }]}>
          <SkeletonImage
            aspectRatio={AspectRatio.portrait}
            width={tileWidth}
            radius={Radius.xl}
          />
          <SkeletonTextLine
            width="78%"
            height={TypographyV2.meta.lineHeight}
            style={{ marginTop: Space.xsSm }}
          />
          <View style={looksSkeletonStyles.metaRow}>
            <SkeletonBlock width={28} height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
            <SkeletonBlock width={28} height={TypographyV2.meta.lineHeight} radius={Radius.sm} />
          </View>
        </View>
      ))}
    </View>
  );
}

const looksSkeletonStyles = StyleSheet.create({
  // Matches the live grid: paddingHorizontal md, gap GRID_GAP, tile
  // marginBottom smMd.
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Space.md,
    gap: GRID_GAP },
  tile: {
    marginBottom: Space.smMd },
  metaRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
});
