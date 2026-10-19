import React, { useCallback, useRef } from 'react';
import { View, useWindowDimensions, StyleSheet } from 'react-native';
import { Video, ResizeMode } from './compat/Video';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  runOnJS,
} from 'react-native-reanimated';
import {
  GestureDetector,
  Gesture,
  FlatList,
} from 'react-native-gesture-handler';
import { SharedTransitionImage } from './SharedTransitionImage';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { isVideoUri } from '../utils/media';

import { Space,  Radius } from '../theme/designTokens';
import { Motion } from '../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
const MAX_ZOOM = 4;
const MIN_ZOOM = 1;

import { clamp, rubberBand as applyRubberBand } from '../utils/posterPhysics';

interface ImagePageProps {
  uri: string;
  onDoubleTap?: () => void;
  sharedTransitionTag?: string;
  screenWidth: number;
  pageHeight: number;
}

function ImagePage({ uri, onDoubleTap, sharedTransitionTag, screenWidth, pageHeight }: ImagePageProps) {
  const reducedMotionEnabled = useReducedMotion();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors, screenWidth, pageHeight), [colors, screenWidth, pageHeight]);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  // Pan is only enabled while zoomed — an always-on pan activates on any
  // direction at touch-slop and beats the pager FlatList, so horizontal
  // page swipes would dead-end on this page.
  const [isZoomed, setIsZoomed] = React.useState(false);

  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      const newScale = savedScale.value * e.scale;
      scale.value = Math.min(Math.max(newScale, MIN_ZOOM), MAX_ZOOM);
    })
    .onEnd(() => {
      if (scale.value < MIN_ZOOM) {
        scale.value = withTiming(MIN_ZOOM, { duration: Motion.duration.normal });
        translateX.value = withTiming(0, { duration: Motion.duration.normal });
        translateY.value = withTiming(0, { duration: Motion.duration.normal });
        savedScale.value = MIN_ZOOM;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(setIsZoomed)(false);
      } else {
        savedScale.value = scale.value;
        runOnJS(setIsZoomed)(true);
      }
    });

  const panGesture = Gesture.Pan()
    .enabled(isZoomed)
    .onUpdate((e) => {
      const zoomLevel = Math.max(scale.value, savedScale.value);
      if (zoomLevel > 1) {
        const maxTransX = (screenWidth * (zoomLevel - 1)) / 2;
        const maxTransY = (pageHeight * (zoomLevel - 1)) / 2;
        const nextX = savedTranslateX.value + e.translationX;
        const nextY = savedTranslateY.value + e.translationY;
        translateX.value = applyRubberBand(nextX, -maxTransX, maxTransX);
        translateY.value = applyRubberBand(nextY, -maxTransY, maxTransY);
      }
    })
    .onEnd((e) => {
      const zoomLevel = Math.max(scale.value, savedScale.value);

      if (zoomLevel <= 1) {
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        translateX.value = withTiming(0, { duration: Motion.duration.normal, easing: Easing.out(Easing.cubic) });
        translateY.value = withTiming(0, { duration: Motion.duration.normal, easing: Easing.out(Easing.cubic) });
        return;
      }

      const maxTransX = (screenWidth * (zoomLevel - 1)) / 2;
      const maxTransY = (pageHeight * (zoomLevel - 1)) / 2;
      const projectedX = translateX.value + e.velocityX * 0.08;
      const projectedY = translateY.value + e.velocityY * 0.08;
      const targetX = clamp(projectedX, -maxTransX, maxTransX);
      const targetY = clamp(projectedY, -maxTransY, maxTransY);

      savedTranslateX.value = targetX;
      savedTranslateY.value = targetY;

      translateX.value = withTiming(targetX, { duration: Motion.duration.slow, easing: Easing.out(Easing.cubic) });
      translateY.value = withTiming(targetY, { duration: Motion.duration.slow, easing: Easing.out(Easing.cubic) });
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1) {
        scale.value = withTiming(1, { duration: Motion.duration.normal });
        translateX.value = withTiming(0, { duration: Motion.duration.normal });
        translateY.value = withTiming(0, { duration: Motion.duration.normal });
        savedScale.value = 1;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(setIsZoomed)(false);
      } else {
        const zoomTarget = reducedMotionEnabled ? 2 : 2.5;
        scale.value = withTiming(zoomTarget, { duration: Motion.duration.normal, easing: Easing.out(Easing.cubic) });
        savedScale.value = zoomTarget;
        runOnJS(setIsZoomed)(true);
        if (onDoubleTap) runOnJS(onDoubleTap)();
      }
    });

  const composed = Gesture.Simultaneous(
    Gesture.Race(doubleTap, panGesture),
    pinchGesture
  );

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={composed}>
      <Reanimated.View style={[styles.page, animStyle]}>
        <SharedTransitionImage
          source={{ uri }}
          style={styles.image}
          resizeMode="cover"
          sharedTransitionTag={sharedTransitionTag}
        />
      </Reanimated.View>
    </GestureDetector>
  );
}

function VideoPage({ uri, shouldPlay, pageHeight }: { uri: string; shouldPlay: boolean; pageHeight: number }) {
  const { colors } = useAppTheme();
  const { width: W } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, W, pageHeight), [colors, W, pageHeight]);
  return (
    <View style={styles.page}>
      <Video
        source={{ uri }}
        style={styles.image}
        resizeMode={ResizeMode.COVER}
        shouldPlay={shouldPlay}
        isMuted
        isLooping
        useNativeControls
      />
    </View>
  );
}

// ── Dot Indicator ─────────────────────────────────────────────
interface DotProps {
  index: number;
  activeIndex: number;
}

function Dot({ index, activeIndex }: DotProps) {
  const isActive = index === activeIndex;
  const { colors } = useAppTheme();
  // Dot only uses styles.dot which doesn't reference W; pass 0 as placeholder.
  const styles = React.useMemo(() => createStyles(colors, 0), [colors]);
  const width = useSharedValue(isActive ? 24 : 8);

  React.useEffect(() => {
    width.value = withTiming(isActive ? 24 : 8, { duration: Motion.duration.normal, easing: Easing.out(Easing.cubic) });
  }, [isActive, width]);

  const dotStyle = useAnimatedStyle(() => ({
    width: width.value,
    opacity: isActive ? 1 : 0.4,
  }));

  return <Reanimated.View style={[styles.dot, dotStyle]} />;
}

// ── Main Component ─────────────────────────────────────────────
interface Props {
  images: string[];
  height?: number;
  onDoubleTap?: () => void;
  itemId?: string;
  onIndexChange?: (index: number) => void;
}

export function ImageViewer({ images, height, onDoubleTap, itemId, onIndexChange }: Props) {
  const { colors } = useAppTheme();
  const { width: W } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, W), [colors, W]);
  const resolvedHeight = height ?? W;
  const [activeIndex, setActiveIndex] = React.useState(0);

  React.useEffect(() => {
    if (images.length > 0 && activeIndex >= images.length) {
      setActiveIndex(0);
      onIndexChange?.(0);
    }
  }, [images.length, activeIndex, onIndexChange]);

  const onViewableItemsChanged = useCallback(({ viewableItems }: any) => {
    if (viewableItems.length > 0) {
      const next = viewableItems[0].index ?? 0;
      setActiveIndex(next);
      if (onIndexChange) onIndexChange(next);
    }
  }, [onIndexChange]);

  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50 });

  return (
    <View style={{ height: resolvedHeight }}>
      <FlatList
        data={images}
        keyExtractor={(_, i) => String(i)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig.current}
        renderItem={({ item, index }) => (
          isVideoUri(item) ? (
            <VideoPage uri={item} shouldPlay={index === activeIndex} pageHeight={resolvedHeight} />
          ) : (
            <ImagePage
              uri={item}
              onDoubleTap={onDoubleTap}
              screenWidth={W}
              pageHeight={resolvedHeight}
              sharedTransitionTag={index === 0 && itemId ? `image-${itemId}-0` : undefined}
            />
          )
        )}
      />
      {images.length > 1 && (
        <View style={styles.dots}>
          {images.map((_, i) => (
            <Dot key={i} index={i} activeIndex={activeIndex} />
          ))}
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors, W: number, H: number = W) => StyleSheet.create({
  page: {
    // Pages are as tall as the viewer's declared height — a square page in a
    // taller viewport leaves a bare band under the media (the defect the
    // listing preview hero showed).
    width: W,
    height: H,
    backgroundColor: colors.background,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  dots: {
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Space.xsSm,
    alignItems: 'center',
  },
  dot: {
    height: 8,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceElevated,
  },
});