import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  Pressable,
  ActivityIndicator } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AspectRatio, ButtonGeometry, Radius, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import type { LookApiItem } from '../../services/looksApi';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';

const GRID_GAP = Space.sm;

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
  const tileWidth = (SCREEN_W - Space.xl - GRID_GAP * 2) / 3;
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  if (isLoading && looks.length === 0) {
    return (
      <View style={styles.stateWrap} accessibilityLabel="Loading looks">
        <ActivityIndicator size="large" color={colors.brand} />
      </View>
    );
  }

  if (error && looks.length === 0) {
    return (
      <View style={styles.stateWrap}>
        <AppIcon name="cloud-offline-outline" size="hero" color="textMuted" decorative />
        <Text style={styles.stateTitle}>Looks could not be loaded</Text>
        <Pressable
          style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.6 }]}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry loading looks"
        >
          <Text style={styles.retryBtnText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  if (looks.length === 0 && !error) {
    return (
      <View style={styles.stateWrap}>
        <AppIcon concept="camera" size="hero" color="textMuted" decorative />
        <Text style={styles.stateTitle}>No Looks yet</Text>
        {isSelfProfile ? (
          <>
            <Text style={styles.stateSubtitle}>Share your first outfit.</Text>
            <Pressable
              style={({ pressed }) => [styles.createBtn, pressed && { opacity: 0.6 }]}
              onPress={onCreateLook}
              accessibilityRole="button"
              accessibilityLabel="Create look"
            >
              <Text style={styles.createBtnText}>Create Look</Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.stateSubtitle}>This member has not shared any public Looks.</Text>
        )}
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
              <CachedImage
                uri={look.mediaType === 'video' ? (look.posterUrl ?? look.mediaUrl) : look.mediaUrl}
                style={styles.tileImage}
                contentFit="cover"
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xxl + Space.md,
    paddingHorizontal: Space.md,
    gap: Space.smPlus },
  stateTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textSecondary },
  stateSubtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    textAlign: 'center' },
  // Empty/error-state labelled CTAs — ButtonGeometry.lg is the shared
  // 48pt / r16 labelled-action grammar (same box as the hero actions).
  retryBtn: {
    marginTop: Space.xs,
    paddingHorizontal: ButtonGeometry.lg.paddingHorizontal,
    paddingVertical: ButtonGeometry.lg.paddingVertical,
    minHeight: ButtonGeometry.lg.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brand,
    borderRadius: ButtonGeometry.lg.radius },
  retryBtnText: {
    // comp_button_large_text_size = 16sp — sectionTitle is the 16pt role.
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textInverse },
  createBtn: {
    marginTop: Space.xs,
    paddingHorizontal: ButtonGeometry.lg.paddingHorizontal,
    paddingVertical: ButtonGeometry.lg.paddingVertical,
    minHeight: ButtonGeometry.lg.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brand,
    borderRadius: ButtonGeometry.lg.radius },
  createBtnText: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textInverse } });
}
