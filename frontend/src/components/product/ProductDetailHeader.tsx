import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  type SharedValue } from 'react-native-reanimated';
import { AppIconButton } from '../common/AppIconButton';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../../hooks/useReducedMotion';

export interface ProductDetailHeaderProps {
  brand?: string;
  title: string;
  price: string;
  scrollY: SharedValue<number>;
  heroHeight: number;
  onBack: () => void;
  onShare: () => void;
  isFav: boolean;
  onToggleFav: () => void;
}

export function ProductDetailHeader({
  brand,
  title,
  price,
  scrollY,
  heroHeight,
  onBack,
  onShare,
  isFav,
  onToggleFav }: ProductDetailHeaderProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const containerStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: 1, transform: [{ translateY: 0 }] };
    }
    const threshold = heroHeight - 60;
    const opacity = interpolate(
      scrollY.value,
      [threshold - 80, threshold],
      [0, 1],
      Extrapolation.CLAMP
    );
    const translateY = interpolate(
      scrollY.value,
      [threshold - 80, threshold],
      [-20, 0],
      Extrapolation.CLAMP
    );
    return { opacity, transform: [{ translateY }] };
  });

  return (
    <Reanimated.View
      style={[
        styles.container,
        { paddingTop: Math.max(insets.top, Space.sm) },
        containerStyle,
      ]}
      pointerEvents="auto"
    >
      <View style={styles.row}>
        <View style={styles.leftSection}>
          <View style={styles.iconBtn}>
            <AppIconButton
              name="back"
              size="standard"
              color="textPrimary"
              onPress={onBack}
              accessibilityLabel="Go back"
            />
          </View>
          <View style={styles.titleSection}>
            {brand ? (
              <Text style={styles.brand} numberOfLines={1}>
                {brand}
              </Text>
            ) : null}
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </View>
        </View>

        <View style={styles.rightSection}>
          <View style={styles.iconBtn}>
            <AppIconButton
              name="share"
              size="md"
              color="textPrimary"
              onPress={onShare}
              accessibilityLabel="Share"
            />
          </View>
          <View style={styles.iconBtn}>
            <AppIconButton
              name="heart"
              size="md"
              color={isFav ? 'dangerText' : 'textPrimary'}
              selected={isFav}
              onPress={onToggleFav}
              accessibilityLabel={isFav ? 'Remove from wishlist' : 'Add to wishlist'}
            />
          </View>
        </View>
      </View>

      <View style={styles.priceRow}>
        <Text style={styles.price}>{price}</Text>
      </View>
    </Reanimated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    zIndex: 50 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: Space.sm },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  titleSection: {
    flex: 1 },
  brand: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: 0.3 },
  title: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  priceRow: {
    marginTop: Space.xs },
  price: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary } });
}
