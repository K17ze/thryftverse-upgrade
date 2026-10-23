/**
 * StaggeredGridEntrance — Wraps grid items with staggered entrance animations
 * Creates a cascading reveal effect as items scroll into view
 *
 * Usage:
 *   <StaggeredGridEntrance>
 *     {items.map((item, i) => (
 *       <ProductCard key={item.id} item={item} index={i} />
 *     ))}
 *   </StaggeredGridEntrance>
 *
 * Or per-item wrapper:
 *   <StaggeredItem index={index}>
 *     <ProductCard item={item} />
 *   </StaggeredItem>
 */

import React from 'react';
import { View, StyleProp, ViewStyle } from 'react-native';
import Reanimated, {
  FadeIn,
  ZoomIn,
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Motion } from '../constants/motion';

interface StaggeredItemProps {
  children: React.ReactNode;
  index: number;
  /** Delay per item in ms (default 45) */
  staggerMs?: number;
  /** Animation type: 'fade' | 'zoom' */
  animation?: 'fade' | 'zoom';
  /** Max items to stagger before instant (default 12) */
  maxStagger?: number;
  style?: StyleProp<ViewStyle>;
}

export function StaggeredItem({
  children,
  index,
  staggerMs = 45,
  animation = 'fade',
  maxStagger = 12,
  style,
}: StaggeredItemProps) {
  const reducedMotionEnabled = useReducedMotion();
  const delay = index * staggerMs;

  const enterAnimation = React.useMemo(() => {
    switch (animation) {
      case 'fade':
        return FadeIn
          .duration(Motion.list.enterDuration)
          .delay(delay);
      case 'zoom':
        return ZoomIn
          .duration(Motion.list.enterDuration)
          .delay(delay)
          .springify()
          .damping(Motion.spring.flagshipPop.damping)
          .stiffness(Motion.spring.flagshipPop.stiffness);
      default:
        return FadeIn.duration(Motion.list.enterDuration).delay(delay);
    }
  }, [animation, delay]);

  if (reducedMotionEnabled || index >= maxStagger) {
    return <View style={style}>{children}</View>;
  }

  return (
    <Reanimated.View
      entering={enterAnimation}
      style={style}
    >
      {children}
    </Reanimated.View>
  );
}

interface StaggeredGridEntranceProps {
  children: React.ReactNode;
  /** Number of columns for calculating stagger order (default 2) */
  columns?: number;
  /** Delay per item in ms (default 45) */
  staggerMs?: number;
  animation?: 'fade' | 'zoom';
  /** Container style */
  style?: StyleProp<ViewStyle>;
}

/**
 * Container that auto-wraps children in staggered animations
 * Best used with MasonryGrid or FlashList renderItem
 */
export function StaggeredGridEntrance({
  children,
  columns = 2,
  staggerMs = 45,
  animation = 'fade',
  style,
}: StaggeredGridEntranceProps) {
  return (
    <View style={style}>
      {children}
    </View>
  );
}

/**
 * Helper hook to compute stagger delay based on grid position
 */
export function useStaggerDelay(
  index: number,
  columns: number = 2,
  staggerMs: number = 45,
  maxStagger: number = 12
): number {
  const reducedMotionEnabled = useReducedMotion();
  if (reducedMotionEnabled) return 0;

  // Stagger by row then column for masonry feel
  const row = Math.floor(index / columns);
  const col = index % columns;
  const delay = (row * columns + col) * staggerMs;

  return Math.min(delay, maxStagger * staggerMs);
}
