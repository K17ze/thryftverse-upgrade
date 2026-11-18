/**
 * CutoutPreviewSkeleton — loading skeletons for CutoutPreviewSheet:
 * SkeletonBlock (one-time shimmer sweep) and the preview-area
 * placeholder. Extracted verbatim from CutoutPreviewSheet.tsx.
 */
import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Motion } from '../../../theme/motionTokens';
import { styles } from './cutoutPreviewStyles';

// ── Match the source image bounds while the editor becomes ready ──────
function PreviewShimmer() {
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const shimmerSV = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    shimmerSV.value = 0;
    shimmerSV.value = withTiming(1, { duration: Motion.duration.crawl });
  }, [reduceMotion, shimmerSV]);

  const style = useAnimatedStyle(() => ({
    backgroundColor: colors.surfaceAlt,
    opacity: 0.5 + 0.3 * shimmerSV.value }));

  return <Reanimated.View accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceAlt }, style]} />;
}

// The loading image, hold-to-compare image and editable stage share the same
// contained frame dimensions. Keeping the photo visible prevents a layout and
// focal-position jump when the brush surface is ready.
export function CutoutPreviewSkeleton({ width, height, imageUri }: { width: number; height: number; imageUri: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.previewRow, { height: height + Space.md }]}>
      <View style={styles.previewCell}>
        <View style={[styles.previewFrame, { width, height, borderColor: colors.border }]}>
          <Image source={{ uri: imageUri }} style={{ width: '100%', height: '100%' }} contentFit="contain" />
          <PreviewShimmer />
        </View>
      </View>
    </View>
  );
}
