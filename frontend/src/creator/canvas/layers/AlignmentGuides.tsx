// ── Alignment guides overlay ───────────────────────────────────────
// Canvas-space guide lines rendered at stage level so they are not
// displaced/rotated by the dragged layer's transform. Extracted
// verbatim from CreatorCanvas.tsx.
//
// 2026-10-26 (transformChrome): the four safe-margin rules used to be drawn
// at all times, at any zoom, with no interaction behind them — a permanent
// rectangle standing 5% inside the canvas that read, on a plain page, exactly
// like a border. They are composition guidance, so they now exist only while
// a transform is live, on the UI thread, with no bridge hop. The centrelines
// and snap guides keep brand ink: they already appear only at a snap, which
// is the moment brand is doing its job.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  type SharedValue } from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { TransformChrome } from '../../shared/transformChrome';
import { SAFE_MARGIN } from './layerGeometry';

function useChromeOpacity(activeSV: SharedValue<number>, idleAlpha: number, activeAlpha: number) {
  return useAnimatedStyle(() => ({
    opacity: interpolate(activeSV.value, [0, 1], [idleAlpha, activeAlpha], Extrapolation.CLAMP) }));
}

export function AlignmentGuides({
  canvasWidth,
  canvasHeight,
  colors,
  composeActiveSV,
  smartGuides,
  centerGuideVisible }: {
  canvasWidth: number;
  canvasHeight: number;
  colors: ReturnType<typeof useAppTheme>['colors'];
  /** Live transform signal for this canvas: 0 at rest, 1 while a layer is being moved or sized. */
  composeActiveSV: SharedValue<number>;
  smartGuides?: { vertical: number[]; horizontal: number[] };
  centerGuideVisible?: boolean;
}) {
  const marginOpacity = useChromeOpacity(
    composeActiveSV, TransformChrome.safeMargin.idleAlpha, TransformChrome.safeMargin.activeAlpha);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {centerGuideVisible && (
        <>
          <View style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: canvasHeight / 2 - TransformChrome.safeMargin.width / 2,
            height: TransformChrome.safeMargin.width,
            backgroundColor: colors.brand,
            opacity: TransformChrome.guide.centerAlpha }} />
          <View style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: canvasWidth / 2 - TransformChrome.safeMargin.width / 2,
            width: TransformChrome.safeMargin.width,
            backgroundColor: colors.brand,
            opacity: TransformChrome.guide.centerAlpha }} />
        </>
      )}
      <Reanimated.View style={[{ position: 'absolute', left: 0, right: 0, top: canvasHeight * SAFE_MARGIN, height: TransformChrome.safeMargin.width, backgroundColor: colors.textMuted }, marginOpacity]} />
      <Reanimated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: canvasHeight * SAFE_MARGIN, height: TransformChrome.safeMargin.width, backgroundColor: colors.textMuted }, marginOpacity]} />
      <Reanimated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: canvasWidth * SAFE_MARGIN, width: TransformChrome.safeMargin.width, backgroundColor: colors.textMuted }, marginOpacity]} />
      <Reanimated.View style={[{ position: 'absolute', top: 0, bottom: 0, right: canvasWidth * SAFE_MARGIN, width: TransformChrome.safeMargin.width, backgroundColor: colors.textMuted }, marginOpacity]} />
      {(smartGuides?.vertical ?? []).map((x, i) => (
        <View key={`v${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: x, width: TransformChrome.safeMargin.width, backgroundColor: colors.brand, opacity: TransformChrome.guide.smartAlpha }} />
      ))}
      {(smartGuides?.horizontal ?? []).map((y, i) => (
        <View key={`h${i}`} style={{ position: 'absolute', left: 0, right: 0, top: y, height: TransformChrome.safeMargin.width, backgroundColor: colors.brand, opacity: TransformChrome.guide.smartAlpha }} />
      ))}
    </View>
  );
}
