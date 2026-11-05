import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AppIcon } from './common/AppIcon';
import { placeholderGradientPair, placeholderGradientSeed } from './common/mediaPlaceholderGradients';
import { AspectRatio, LetterSpacing, Radius, Space, Stroke, Typography } from '../theme/designTokens'
import { TypographyV2 } from '../theme/typography.v2';

interface Props {
  label?: string;
  icon?: string;
  width?: number;
  height?: number;
  style?: object;
  /** Optional content rendered below the label (e.g. a retry control). */
  children?: React.ReactNode;
  /** When true, hides this element and its descendants from the screen reader. */
  accessibilityElementsHidden?: boolean;
}

export function ImageEmptyGraphic({
  label,
  icon = 'image-outline',
  width: w,
  height: h,
  style,
  children,
  accessibilityElementsHidden }: Props) {
  const { colors, isDark } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [gradStart, gradEnd] = placeholderGradientPair(isDark, placeholderGradientSeed(label));

  return (
    <View
      style={[
        styles.container,
        w ? { width: w } : { width: '100%' },
        h ? { height: h } : { aspectRatio: AspectRatio.square },
        style,
      ]}
      accessibilityElementsHidden={accessibilityElementsHidden}
    >
      <LinearGradient
        colors={[gradStart, gradEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Subtle geometric texture — diagonal stripe pattern */}
      <View style={styles.texture} pointerEvents="none">
        {Array.from({ length: 6 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.stripe,
              {
                left: `${i * 22}%`,
                backgroundColor: colors.borderSubtle },
            ]}
          />
        ))}
      </View>

      {/* Center content */}
      <View style={styles.center}>
        <View style={styles.iconRing}>
          <AppIcon
            name={icon}
            size="standard"
            color="textMuted"
            decorative
          />
        </View>
        {label ? (
          <View style={styles.labelWrap}>
            <Text style={styles.label}>{label}</Text>
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      overflow: 'hidden',
      borderRadius: Radius.none,
      position: 'relative' },
    texture: {
      ...StyleSheet.absoluteFill,
      overflow: 'hidden' },
    stripe: {
      position: 'absolute',
      width: 2,
      height: '200%',
      transform: [{ rotate: '35deg' }],
      top: '-50%' },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.smPlus },
    iconRing: {
      width: 48,
      height: 48,
      borderRadius: Radius.xxl,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.standard,
      borderColor: colors.borderSubtle },
    labelWrap: {
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt },
    label: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase' } });
}