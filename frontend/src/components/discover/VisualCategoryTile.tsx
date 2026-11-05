import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Typography, Space, Radius, GlyphShadow } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

interface Props {
  title: string;
  subtitle?: string;
  imageUri?: string;
  count?: number;
  onPress: () => void;
  size?: 'large' | 'medium' | 'small';
}

export function VisualCategoryTile({
  title,
  subtitle,
  imageUri,
  count,
  onPress,
  size = 'medium' }: Props) {
  const { colors, isDark } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: SCREEN_W } = useWindowDimensions();
  // One media radius at every size — Radius.xl (16pt), the canonical tile
  // shape. Scale changes type, not shape.
  const SIZE_MAP = {
    large: { width: SCREEN_W - Space.xl, height: 180, titleRole: TypographyV2.screenTitle, radius: Radius.xl },
    medium: { width: (SCREEN_W - Space.xl - Space.sm) / 2, height: 140, titleRole: TypographyV2.itemTitle, radius: Radius.xl },
    small: { width: (SCREEN_W - Space.xl - Space.md) / 3, height: 110, titleRole: TypographyV2.body, radius: Radius.xl } };
  const dims = SIZE_MAP[size];

  const GRADIENT_OVERLAYS: readonly [string, string] = isDark
    ? ['rgba(0,0,0,0.0)', 'rgba(0,0,0,0.55)']
    : ['rgba(0,0,0,0.0)', 'rgba(0,0,0,0.45)'];

  return (
    <AnimatedPressable
      style={[styles.card, { width: dims.width, height: dims.height, borderRadius: dims.radius }]}
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityLabel={`${title} category`}
      accessibilityRole="button"
    >
      <CachedImage
        uri={imageUri ?? ''}
        style={StyleSheet.absoluteFill}
        containerStyle={{ borderRadius: dims.radius }}
        contentFit="cover"
        emptyLabel={title}
        emptyIcon="grid-outline"
      />

      <LinearGradient
        colors={GRADIENT_OVERLAYS}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: dims.radius }]}
      />

      <View style={styles.textOverlay}>
        <Text style={[styles.title, { fontSize: dims.titleRole.size, letterSpacing: dims.titleRole.letterSpacing }]} numberOfLines={1}>{title}</Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
        ) : null}
        {count !== undefined ? (
          <View style={styles.countRow}>
            <AppIcon name="shirt-outline" size={IconSize.micro} color={colors.scrimTextSecondary} accessible={false} />
            <Text style={styles.countText}>{count} items</Text>
          </View>
        ) : null}
      </View>
    </AnimatedPressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  card: {
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceAlt },
  textOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: Space.smMd },
  title: {
    fontFamily: Typography.family.bold,
    color: colors.scrimTextPrimary,
    ...GlyphShadow.title },
  subtitle: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.scrimTextSecondary,
    marginTop: Space.xxs,
    ...GlyphShadow.label },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xsSm },
  countText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.scrimTextSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing } });
}
