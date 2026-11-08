import React from 'react';
import Reanimated, {
  Extrapolation,
  interpolate,
  useSharedValue,
  useAnimatedStyle,
  withSequence,
  withTiming,
  Easing,
  type SharedValue,
} from 'react-native-reanimated';
import { useHaptic } from '../hooks/useHaptic';
import { AnimatedPressable } from './AnimatedPressable';
import { AppIcon } from './common/AppIcon';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { Motion } from '../theme/motionTokens';
import { HitSlop } from '../theme/designTokens'
import { IconSize } from '../theme/iconTokens';

interface Props {
  isActive: boolean;
  onToggle: () => void;
  size?: number;
  activeColor?: string;
  inactiveColor?: string;
}

interface ParticleSpec {
  id: string;
  x: number;
  y: number;
  scale: number;
  size: number;
}

interface HeartParticleProps {
  particle: ParticleSpec;
  progress: SharedValue<number>;
  color: string;
}

function HeartParticle({ particle, progress, color }: HeartParticleProps) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const translateX = interpolate(p, [0, 1], [0, particle.x], Extrapolation.CLAMP);
    const translateY = interpolate(p, [0, 1], [0, particle.y], Extrapolation.CLAMP);
    const opacity = interpolate(p, [0, 0.12, 0.9, 1], [0, 1, 0.25, 0], Extrapolation.CLAMP);
    const scale = interpolate(
      p,
      [0, 0.18, 1],
      [0.4, particle.scale * 1.12, particle.scale],
      Extrapolation.CLAMP
    );

    return {
      opacity,
      transform: [{ translateX }, { translateY }, { scale }],
    };
  });

  return (
    <Reanimated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: particle.size,
          height: particle.size,
          borderRadius: particle.size / 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

function createParticleBurst(size: number): ParticleSpec[] {
  const count = 12;
  const radiusBase = Math.max(16, size * 1.15);

  return Array.from({ length: count }).map((_, index) => {
    const angle = (Math.PI * 2 * index) / count + (Math.random() * 0.35 - 0.175);
    const distance = radiusBase * (0.65 + Math.random() * 0.85);
    const dotSize = Math.max(2, Math.round(size * (0.11 + Math.random() * 0.09)));

    return {
      id: `p_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      scale: 0.75 + Math.random() * 0.55,
      size: dotSize,
    };
  });
}

export function AnimatedHeart({
  isActive,
  onToggle,
  size = 24,
  activeColor,
  inactiveColor,
}: Props) {
  const { colors } = useAppTheme();
  const resolvedActiveColor = activeColor ?? colors.dangerText;
  const resolvedInactiveColor = inactiveColor ?? colors.surfaceElevated;
  const haptic = useHaptic();
  const reducedMotionEnabled = useReducedMotion();
  const scale = useSharedValue(1);
  const burstProgress = useSharedValue(0);
  const [particles, setParticles] = React.useState<ParticleSpec[]>([]);

  const triggerBurst = React.useCallback(() => {
    if (reducedMotionEnabled) {
      return;
    }

    setParticles(createParticleBurst(size));
    burstProgress.value = 0;
    burstProgress.value = withSequence(
      withTiming(1, { duration: Motion.duration.slower }),
      withTiming(0, { duration: Motion.duration.instant })
    );
  }, [burstProgress, reducedMotionEnabled, size]);

  const handleToggle = () => {
    // Directional haptic: 'like' pattern on save, light tap on unsave.
    if (isActive) haptic.light(); else haptic.patterns.like();
    onToggle();

    if (!isActive) {
      triggerBurst();
    }

    if (reducedMotionEnabled) {
      return;
    }

    if (!isActive) {
      // Filling — quick scale pop with ease-out
      scale.value = withSequence(
        withTiming(1.3, { duration: Motion.duration.fast, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: Motion.duration.fast, easing: Easing.inOut(Easing.quad) }),
      );
    } else {
      // Unfilling — quick deflate
      scale.value = withSequence(
        withTiming(0.85, { duration: Motion.duration.touch }),
        withTiming(1, { duration: Motion.duration.fast, easing: Easing.out(Easing.quad) }),
      );
    }
  };

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      onPress={handleToggle}
      hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
      disableAnimation
      activeOpacity={1}
      hapticFeedback="none"
      accessibilityRole="button"
      accessibilityLabel={isActive ? 'Remove from wishlist' : 'Add to wishlist'}
      accessibilityState={{ selected: isActive }}
    >
      <Reanimated.View style={[animStyle, { alignItems: 'center', justifyContent: 'center' }]}>
        {particles.map((particle) => (
          <HeartParticle key={particle.id} particle={particle} progress={burstProgress} color={resolvedActiveColor} />
        ))}
        <AppIcon
          concept="heart"
          variant={isActive ? 'filled' : 'outline'}
          size={size}
          color={isActive ? resolvedActiveColor : resolvedInactiveColor}
          decorative
        />
      </Reanimated.View>
    </AnimatedPressable>
  );
}
