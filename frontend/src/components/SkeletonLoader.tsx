import React, { useEffect } from 'react';
import { View, StyleSheet, ViewStyle, StyleProp, DimensionValue } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  withDelay,
  Easing,
  interpolate,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

import {  Space, Radius, Stroke } from '../theme/designTokens';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';

// Multi-layer shimmer: white sweep + subtle brand glow
const SHIMMER_WAVE_LIGHT = ['rgba(255,255,255,0)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)'];
const SHIMMER_WAVE_DARK = ['rgba(255,255,255,0)', 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0)'];

const BRAND_TINT_LIGHT = ['rgba(201,162,39,0)', 'rgba(201,162,39,0.08)', 'rgba(201,162,39,0)'];
const BRAND_TINT_DARK = ['rgba(212,168,83,0)', 'rgba(212,168,83,0.06)', 'rgba(212,168,83,0)'];

interface SkeletonProps {
  width: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  /** When true, disable shimmer/breathing animations (reduced motion). */
  reducedMotion?: boolean;
}

export function SkeletonLoader({ width, height, borderRadius = Radius.md, style, reducedMotion: reducedMotionProp = false }: SkeletonProps) {
  // OR the prop with the system/in-app setting so all consumers automatically
  // get reduced-motion compliance even when they don't pass the prop (§2.5).
  const systemReducedMotion = useReducedMotion();
  const { colors, isDark } = useAppTheme();
  const reducedMotion = reducedMotionProp || systemReducedMotion;
  const baseBg = colors.surface;
  const shimmerWave = isDark ? SHIMMER_WAVE_DARK : SHIMMER_WAVE_LIGHT;
  const brandTint = isDark ? BRAND_TINT_DARK : BRAND_TINT_LIGHT;
  const translateX = useSharedValue(-400);
  const breathe = useSharedValue(1);
  const brandTranslate = useSharedValue(-400);

  useEffect(() => {
    if (reducedMotion) {
      // Static placeholder — no animation cycles.
      translateX.value = 0;
      breathe.value = 1;
      brandTranslate.value = 0;
      return;
    }

    // Primary wave sweep
    // NOTE: 1600ms/1800ms durations are intentional long-loop shimmer cycles.
    // Motion.duration.crawl (600ms) is too fast for a full sweep across the
    // skeleton width — it would strobe. These remain as documented exceptions
    // to the motion token system (AGENTS.md §17: "No local magic values unless
    // interaction physics require them and are documented").
    translateX.value = withRepeat(
      withSequence(
        withTiming(500, { duration: 1600, easing: Easing.inOut(Easing.ease) }),
        withTiming(-400, { duration: 0 })
      ),
      -1,
      false,
    );

    // Subtle breathing pulse on the base
    breathe.value = withRepeat(
      withSequence(
        withTiming(1.02, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.98, { duration: 1800, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true,
    );

    // Secondary brand-tinted wave uses a slight delay for depth
    brandTranslate.value = withRepeat(
      withSequence(
        withDelay(200, withTiming(500, { duration: 1600, easing: Easing.inOut(Easing.ease) })),
        withTiming(-400, { duration: 0 })
      ),
      -1,
      false,
    );
  }, [translateX, breathe, brandTranslate, reducedMotion]);

  const waveStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const brandWaveStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: brandTranslate.value }],
  }));

  const breatheStyle = useAnimatedStyle(() => ({
    opacity: interpolate(breathe.value, [0.98, 1.02], [0.92, 1]),
  }));

  return (
    <Reanimated.View
      style={[
        {
          width: width as DimensionValue,
          height,
          borderRadius,
          backgroundColor: baseBg,
          overflow: 'hidden',
        },
        breatheStyle,
        style,
      ]}
    >
      {/* Primary white shimmer wave — hidden when reduced motion is on */}
      {reducedMotion ? null : (
        <Reanimated.View style={[StyleSheet.absoluteFill, waveStyle]}>
          <LinearGradient
            colors={shimmerWave as [string, string, string]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ width: 280, height: '100%' }}
          />
        </Reanimated.View>
      )}

      {/* Secondary brand-tinted wave (slightly delayed for depth) */}
      {reducedMotion ? null : (
        <Reanimated.View style={[StyleSheet.absoluteFill, brandWaveStyle]}>
          <LinearGradient
            colors={brandTint as [string, string, string]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ width: 200, height: '100%' }}
          />
        </Reanimated.View>
      )}
    </Reanimated.View>
  );
}

/** Skeleton composite: a grid of product card placeholders */
export function ProductGridSkeleton({ columns = 2, count = 6 }: { columns?: number; count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={gridStyles.container}>
      {items.map((i) => (
        <View key={i} style={[gridStyles.card, { width: `${(100 / columns) - 3}%` }]}>
          <SkeletonLoader width="100%" height={180} borderRadius={Radius.lg} />
          <SkeletonLoader width="60%" height={12} borderRadius={Radius.sm} style={{ marginTop: Space.smMd }} />
          <SkeletonLoader width="40%" height={10} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: stories row placeholder */
export function StoriesRowSkeleton({ count = 5 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={storiesStyles.container}>
      {items.map((i) => (
        <View key={i} style={storiesStyles.item}>
          <SkeletonLoader width={68} height={68} borderRadius={Radius.full} />
          <SkeletonLoader width={48} height={8} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: conversation list placeholder */
export function ConversationListSkeleton({ count = 6 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View>
      {items.map((i) => (
        <View key={i} style={convoStyles.row}>
          <SkeletonLoader width={50} height={50} borderRadius={Radius.full} />
          <View style={convoStyles.textCol}>
            <SkeletonLoader width="55%" height={12} borderRadius={Radius.sm} />
            <SkeletonLoader width="80%" height={10} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
          </View>
          <SkeletonLoader width={36} height={10} borderRadius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton composite: profile hero placeholder */
export function ProfileSkeleton() {
  const { colors } = useAppTheme();
  const profileStyles = React.useMemo(() => createProfileStyles(colors), [colors]);
  return (
    <View style={profileStyles.container}>
      <SkeletonLoader width="100%" height={160} borderRadius={Radius.none} />
      <View style={profileStyles.avatarRow}>
        <SkeletonLoader width={84} height={84} borderRadius={Radius.full} style={profileStyles.avatar} />
      </View>
      <View style={profileStyles.info}>
        <SkeletonLoader width={140} height={16} borderRadius={Radius.md} />
        <SkeletonLoader width={100} height={12} borderRadius={Radius.sm} style={{ marginTop: Space.smMd }} />
        <View style={profileStyles.statsRow}>
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
          <SkeletonLoader width={60} height={28} borderRadius={Radius.md} />
        </View>
      </View>
    </View>
  );
}

const gridStyles = StyleSheet.create({
  container: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: Space.md },
  card: { marginBottom: Space.lg },
});

const storiesStyles = StyleSheet.create({
  container: { flexDirection: 'row', paddingHorizontal: Space.md, gap: Space.md, paddingVertical: Space.smMd },
  item: { alignItems: 'center' },
});

const convoStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, paddingVertical: Space.md, gap: Space.smMd },
  textCol: { flex: 1 },
});

const createProfileStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {},
  avatarRow: { alignItems: 'flex-start', paddingHorizontal: Space.lg, marginTop: -42 },
  avatar: { borderWidth: Stroke.mediaRing, borderColor: colors.background },
  info: { paddingHorizontal: Space.lg, marginTop: Space.smMd },
  statsRow: { flexDirection: 'row', gap: Space.md, marginTop: Space.md },
});