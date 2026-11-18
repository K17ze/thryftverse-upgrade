/**
 * CropStage — media stage for CreatorCropSheet: transformed image, crop
 * frame with dim scrims + grid + corner handles, safe-zone overlay, and
 * the focal-point layer. Extracted verbatim from CreatorCropSheet.tsx;
 * the Reanimated styles that were scoped to this subtree moved with it.
 * Gesture worklets are untouched — the composed gesture arrives as a prop.
 */
import React from 'react';
import {
  Space,
  Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import {
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { Image } from 'expo-image';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import Reanimated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  type SharedValue } from 'react-native-reanimated';
import { GestureDetector, type ComposedGesture, type GestureType } from 'react-native-gesture-handler';
import { SAFE_ZONES, type CropDestination } from './cropSheetShared';
import { cropSheetStyles as styles } from './cropSheetStyles';
import { TransformChrome } from '../../shared/transformChrome';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

interface CropStageProps {
  imageUri: string;
  imageLoadFailed: boolean;
  onRetry: () => void;
  displayW: number;
  displayH: number;
  imageSize: { width: number; height: number };
  // Crop frame shared values (source of truth for the frame)
  cropXSV: SharedValue<number>;
  cropYSV: SharedValue<number>;
  cropWSV: SharedValue<number>;
  cropHSV: SharedValue<number>;
  rotateSV: SharedValue<number>;
  // Image zoom/pan shared values
  imageZoomSV: SharedValue<number>;
  imagePanXSV: SharedValue<number>;
  imagePanYSV: SharedValue<number>;
  isGestureActive: SharedValue<number>;
  straighten: number;
  flippedH: boolean;
  flippedV: boolean;
  cropGesture: GestureType | ComposedGesture;
  effectiveFocal: { x: number; y: number };
  onFocalTap: (evt: { nativeEvent: { locationX: number; locationY: number } }) => void;
  safeZonesOn: boolean;
  destination?: CropDestination;
}

export function CropStage({
  imageUri,
  imageLoadFailed,
  onRetry,
  displayW,
  displayH,
  imageSize,
  cropXSV,
  cropYSV,
  cropWSV,
  cropHSV,
  rotateSV,
  imageZoomSV,
  imagePanXSV,
  imagePanYSV,
  isGestureActive,
  straighten,
  flippedH,
  flippedV,
  cropGesture,
  effectiveFocal,
  onFocalTap,
  safeZonesOn,
  destination }: CropStageProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');

  // Preview transform — composition order matches the confirm pipeline
  // (flip → straighten-rotate → crop → rotate 90°). RN composes transform
  // arrays CSS-style: the LAST entry is applied to the point FIRST (verified
  // against RN 0.86 Transform.cpp operator* — result = rhs × lhs — folded
  // left-to-right in BaseViewProps::resolveTransform, with row-vector point
  // application). The flips therefore run FIRST here, mirroring the
  // manipulate pipeline in handleCrop below. Do not "sort" these left to
  // right — that inverts the composition and breaks flip+rotate parity.
  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${rotateSV.value}deg` },
      { rotate: `${straighten}deg` },
      { scaleX: flippedH ? -1 : 1 },
      { scaleY: flippedV ? -1 : 1 },
      { scale: imageZoomSV.value },
      { translateX: imagePanXSV.value },
      { translateY: imagePanYSV.value },
    ] }));

  // The cropped region appears on screen at the crop rect rotated by the
  // trailing 90° steps ONLY: the flip cancels (crop coords are defined on
  // the flipped canvas) and the straighten cancels (the inscribed rect is
  // defined on the straightened canvas), so rotating the overlay by the
  // 90° steps makes the visible frame wrap exactly what manipulateAsync
  // crops. RNGH inverse-maps gesture translations into this rotated space,
  // so the existing drag/pinch math keeps working unchanged.
  const cropOverlayStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotateSV.value}deg` }] }));

  // Crop frame animated position/size (display coordinates)
  const scaleToDisplay = imageSize.width > 0 ? displayW / imageSize.width : 1;

  const cropFrameStyle = useAnimatedStyle(() => ({
    left: cropXSV.value * scaleToDisplay,
    top: cropYSV.value * scaleToDisplay,
    width: cropWSV.value * scaleToDisplay,
    height: cropHSV.value * scaleToDisplay }));

  // Dim scrims driven from the same shared values as the crop frame so
  // they follow the frame in real time during gestures. Previously these
  // were plain Views reading from React state (displayCropRect), which only
  // committed on gesture end — leaving a frozen shadow around a moving frame.
  const scrimTopStyle = useAnimatedStyle(() => ({
    height: cropYSV.value * scaleToDisplay }));

  const scrimBottomStyle = useAnimatedStyle(() => ({
    top: (cropYSV.value + cropHSV.value) * scaleToDisplay }));

  const scrimLeftStyle = useAnimatedStyle(() => ({
    top: cropYSV.value * scaleToDisplay,
    width: cropXSV.value * scaleToDisplay,
    height: cropHSV.value * scaleToDisplay }));

  const scrimRightStyle = useAnimatedStyle(() => ({
    top: cropYSV.value * scaleToDisplay,
    left: (cropXSV.value + cropWSV.value) * scaleToDisplay,
    height: cropHSV.value * scaleToDisplay }));

  // One choreography for every mark in this surface, from
  // TransformChrome.crop: everything is present at rest so the crop boundary
  // is legible before the first drag, and everything answers the gesture. The
  // boundary itself stays the quietest of the three; the corner marks carry
  // the affordance.
  const frameChromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      isGestureActive.value,
      [0, 1],
      [TransformChrome.crop.frameIdleAlpha, TransformChrome.crop.frameActiveAlpha],
      Extrapolation.CLAMP ) }));

  const cornerChromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      isGestureActive.value,
      [0, 1],
      [TransformChrome.crop.cornerIdleAlpha, TransformChrome.crop.cornerActiveAlpha],
      Extrapolation.CLAMP ) }));

  const reticleChromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      isGestureActive.value,
      [0, 1],
      [TransformChrome.crop.reticleIdleAlpha, TransformChrome.crop.reticleActiveAlpha],
      Extrapolation.CLAMP ) }));

  // Rule-of-thirds grid: faint at rest, brighter during interaction. A
  // completely invisible grid at rest is a usability defect — users cannot
  // see what the crop will do until they start dragging.
  const gridStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      isGestureActive.value,
      [0, 1],
      [TransformChrome.crop.gridIdleAlpha, TransformChrome.crop.gridActiveAlpha],
      Extrapolation.CLAMP ) }));

  return (
    <View style={styles.mediaStage}>
      <View style={[styles.previewFrame, { width: displayW, height: displayH }]}>
        {imageLoadFailed ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: Space.smMd }}>
            {/* Error copy is sheet body text — bodyStrong is its rung. */}
            <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, textAlign: 'center' }}>
              {t('crop.loadError')}
            </Text>
            <AnimatedPressable
              onPress={onRetry}
              style={{ paddingHorizontal: Space.lg, paddingVertical: Space.smMd, borderRadius: Radius.md, backgroundColor: colors.surface }}
              accessibilityLabel={t('crop.retry')}
              accessibilityHint={t('crop.retryHint')}
              accessibilityRole="button"
            >
              <Text style={{ color: colors.textPrimary, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, fontWeight: '600' }}>
                {t('crop.retry')}
              </Text>
            </AnimatedPressable>
          </View>
        ) : (
        <>
        {/* Transformed image — flip → straighten → 90° steps */}
        <Reanimated.View style={[{ width: displayW, height: displayH }, imageStyle]}>
          <Image
            source={{ uri: imageUri }}
            style={{ width: displayW, height: displayH }}
            contentFit="cover"
          />
        </Reanimated.View>

        {/* Crop layer: dimming + frame (rotated by 90° steps only) */}
        <Reanimated.View
          style={[StyleSheet.absoluteFill, cropOverlayStyle]}
          pointerEvents="box-none"
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Reanimated.View style={[styles.dimOverlay, { backgroundColor: TransformChrome.crop.dimColor, position: 'absolute', top: 0, left: 0, right: 0 }, scrimTopStyle]} />
            <Reanimated.View style={[styles.dimOverlay, { backgroundColor: TransformChrome.crop.dimColor, position: 'absolute', left: 0, right: 0, bottom: 0 }, scrimBottomStyle]} />
            <Reanimated.View style={[styles.dimOverlay, { backgroundColor: TransformChrome.crop.dimColor, position: 'absolute', left: 0 }, scrimLeftStyle]} />
            <Reanimated.View style={[styles.dimOverlay, { backgroundColor: TransformChrome.crop.dimColor, position: 'absolute', right: 0 }, scrimRightStyle]} />
          </View>

          {/* The crop boundary, drawn as its own overlay so animating its
              opacity does not dim the grid or the corner marks through the
              parent. The interactive frame below carries the gesture and no
              line of its own. */}
          <Reanimated.View
            style={[styles.cropBorder, cropFrameStyle, { borderColor: colors.scrimTextPrimary }, frameChromeStyle]}
            pointerEvents="none" />

          <GestureDetector gesture={cropGesture}>
            <Reanimated.View style={cropFrameStyle}>
              <Reanimated.View style={[styles.gridLineV, { left: '33.33%', backgroundColor: colors.scrimTextSecondary }, gridStyle]} />
              <Reanimated.View style={[styles.gridLineV, { left: '66.66%', backgroundColor: colors.scrimTextSecondary }, gridStyle]} />
              <Reanimated.View style={[styles.gridLineH, { top: '33.33%', backgroundColor: colors.scrimTextSecondary }, gridStyle]} />
              <Reanimated.View style={[styles.gridLineH, { top: '66.66%', backgroundColor: colors.scrimTextSecondary }, gridStyle]} />
              <Reanimated.View style={[styles.corner, styles.cornerTL, { borderColor: colors.scrimTextPrimary }, cornerChromeStyle]} pointerEvents="none" />
              <Reanimated.View style={[styles.corner, styles.cornerTR, { borderColor: colors.scrimTextPrimary }, cornerChromeStyle]} pointerEvents="none" />
              <Reanimated.View style={[styles.corner, styles.cornerBL, { borderColor: colors.scrimTextPrimary }, cornerChromeStyle]} pointerEvents="none" />
              <Reanimated.View style={[styles.corner, styles.cornerBR, { borderColor: colors.scrimTextPrimary }, cornerChromeStyle]} pointerEvents="none" />

              {/* ── Safe-zone overlay ───────────────────────────────
                  When enabled, renders the platform UI regions that will
                  obscure the media at the selected destination. The
                  unsafe bands are hatched so the user can see what will
                  be covered and compose around them. Truthful: based on
                  documented platform chrome, not arbitrary margins. */}
              {safeZonesOn && destination && SAFE_ZONES[destination] && (() => {
                const sz = SAFE_ZONES[destination];
                return (
                  <View style={StyleSheet.absoluteFill} pointerEvents="none">
                    {sz.bands.top != null && (
                      <View
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          height: `${sz.bands.top * 100}%`,
                          backgroundColor: colors.mediaOverlayScrim,
                          opacity: 0.45,
                        }}
                      />
                    )}
                    {sz.bands.bottom != null && (
                      <View
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          height: `${(1 - sz.bands.bottom) * 100}%`,
                          backgroundColor: colors.mediaOverlayScrim,
                          opacity: 0.45,
                        }}
                      />
                    )}
                  </View>
                );
              })()}
            </Reanimated.View>
          </GestureDetector>
        </Reanimated.View>

        {/* Focal layer: tap-to-set + draggable reticle, in source space */}
        <Reanimated.View style={[StyleSheet.absoluteFill, imageStyle]} pointerEvents="box-none">
          <AnimatedPressable
            style={StyleSheet.absoluteFill}
            onPress={onFocalTap}
            accessibilityLabel={t('crop.focalPoint')}
            accessibilityHint={t('crop.focalHint')}
            accessibilityRole="button"
          >
            <Reanimated.View
              style={[
                styles.focalReticle,
                {
                  left: effectiveFocal.x * displayW - 10,
                  top: effectiveFocal.y * displayH - 10,
                  borderColor: colors.scrimTextPrimary },
                reticleChromeStyle ]}
              pointerEvents="none"
            />
            <Reanimated.View
              style={[
                styles.focalReticleOuter,
                {
                  left: effectiveFocal.x * displayW - 22,
                  top: effectiveFocal.y * displayH - 22,
                  borderColor: colors.scrimTextPrimary },
                reticleChromeStyle ]}
              pointerEvents="none"
            />
          </AnimatedPressable>
        </Reanimated.View>
        </>
        )}
      </View>
    </View>
  );
}
