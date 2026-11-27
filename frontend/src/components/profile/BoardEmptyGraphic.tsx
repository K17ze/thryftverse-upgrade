import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Typography, Space, Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

interface BoardEmptyGraphicProps {
  /**
   * Optional headline. This graphic is the picture of an empty board; when the
   * surface already states the absence in its own title — which every caller
   * except a bare grid does — putting the same sentence inside the graphic
   * repeats the heading twice in one viewport. Callers that show their own
   * title pass nothing and get the decorative composition.
   */
  title?: string;
  subtitle?: string;
  icon?: string;
  size?: number;
}

export function BoardEmptyGraphic({
  title,
  subtitle,
  icon = 'folder-open-outline',
  size = 120 }: BoardEmptyGraphicProps) {
  const { colors } = useAppTheme();

  const bg: [string, string] = [colors.surfaceAlt, colors.surface];

  const iconColor = colors.textMuted;
  const dotColor = colors.textPrimary;
  const iconRingBg = colors.surfaceAlt;
  const iconRingBorder = colors.borderSubtle;
  const titleColor = colors.textSecondary;
  const subtitleColor = colors.textMuted;

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <LinearGradient
        colors={bg}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Subtle dot pattern */}
      <View style={styles.dots} pointerEvents="none">
        {Array.from({ length: 12 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              {
                left: `${(i % 4) * 25 + 10}%`,
                top: `${Math.floor(i / 4) * 30 + 15}%`,
                opacity: 0.04 + (i % 3) * 0.02,
                backgroundColor: dotColor },
            ]}
          />
        ))}
      </View>

      <View style={styles.center}>
        <View style={[styles.iconRing, { backgroundColor: iconRingBg, borderColor: iconRingBorder }]}>
          <AppIcon name={icon} size="xl" color="textMuted" decorative />
        </View>
        {title ? <Text style={[styles.title, { color: titleColor }]}>{title}</Text> : null}
        {subtitle ? <Text style={[styles.subtitle, { color: subtitleColor }]}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // cardMedia (16) — board media shares the canonical tile corner.
    borderRadius: Radius.xl,
    overflow: 'hidden',
    position: 'relative',
    alignSelf: 'center' },
  dots: {
    ...StyleSheet.absoluteFill },
  dot: {
    position: 'absolute',
    width: Space.xs,
    height: Space.xs,
    borderRadius: Radius.full },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smMd,
    padding: Space.md },
  iconRing: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: Stroke.standard },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center' },
  subtitle: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center' } });
