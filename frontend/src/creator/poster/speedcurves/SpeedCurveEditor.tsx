/**
 * SpeedCurveEditor — visual curve editor for variable speed ramping.
 *
 * Layout:
 *   - Preset chips (horizontal scroll) at the top.
 *   - A ~200pt-tall canvas showing speed (Y axis, 0.25x–4x, log2 scale) vs
 *     position (X axis, 0–1). The curve is rendered with Skia; control points
 *     are draggable via react-native-gesture-handler.
 *   - Easing selector (linear / smooth / hold).
 *   - Inspector for the selected point: speed +/-, position, delete.
 *
 * The Y axis uses a log2 scale so that 0.25x and 4x are equidistant from 1x
 * (speed is multiplicative), making the curve intuitive to read.
 *
 * Touch targets are ≥44pt (Control.hit). Haptics: `selection` on preset/easing
 * switch and point select, `medium` on delete (AGENTS.md §13, §27.9).
 *
 * Design references:
 *   - AGENTS.md §11: every control performs a real mutation via onChange.
 *   - designTokens Stroke.emphasis (2pt) for the selected point border.
 *   - Matches KeyframeEditor visual style.
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  StyleSheet,
  Text,
  ScrollView,
  LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS,
  useSharedValue,
  useAnimatedStyle } from 'react-native-reanimated';
import {
  Canvas,
  Path as SkiaPath,
  Skia } from '@shopify/react-native-skia';
import { SPEED_CURVE_PRESETS } from './SpeedCurvePresets';
import {
  SPEED_MAX,
  SPEED_MIN,
  clampPosition,
  clampSpeed,
  sampleSpeedAtPosition } from '../../../../modules/thryft-media-export/src/speedCurve';
import type { SpeedCurve, SpeedCurveEasing, SpeedPoint } from '../../core/projectStore/composition';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { makeStableId } from '../../../utils/createStableId';
import {
  Space,
  Radius,
  Stroke,
  Control,
  HitSlop,
  FontFamily,
  LetterSpacing } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';

export interface SpeedCurveEditorProps {
  curve: SpeedCurve;
  onChange: (curve: SpeedCurve) => void;
}

const CURVE_HEIGHT = 200;
const POINT_RADIUS = 6;
const POINT_HIT = 28; // generous hit area for dragging
// Keep the 12pt point ink and grow its direct-manipulation target:
// 28 + HitSlop.around(28)(10) + 10 = 48pt.
const POINT_HIT_SLOP = HitSlop.around(POINT_HIT);
const EASINGS: SpeedCurveEasing[] = ['linear', 'smooth', 'hold'];
const EASING_LABEL_KEYS: Record<SpeedCurveEasing, string> = {
  linear: 'speedCurve.easeLinear',
  smooth: 'speedCurve.easeSmooth',
  hold: 'speedCurve.easeHold' };
const CURVE_SAMPLES = 120; // resolution of the rendered curve line

// ── Y-axis mapping: log2 scale ────────────────────────────────────────
// log2(0.25) = -2, log2(1) = 1, log2(4) = 2. Maps speed to a -2..2 range
// so 1x sits at the vertical center and halving/doubling are symmetric.
const LOG_MIN = Math.log2(SPEED_MIN); // -2
const LOG_MAX = Math.log2(SPEED_MAX); // 2
const LOG_RANGE = LOG_MAX - LOG_MIN; // 4

function speedToY(speed: number, height: number): number {
  const logSpeed = Math.log2(Math.max(SPEED_MIN, Math.min(SPEED_MAX, speed)));
  const ratio = (logSpeed - LOG_MIN) / LOG_RANGE; // 0 (bottom) to 1 (top)
  return height - ratio * height;
}

function yToSpeed(y: number, height: number): number {
  const ratio = 1 - y / height; // 0 (bottom) to 1 (top)
  const logSpeed = LOG_MIN + ratio * LOG_RANGE;
  return Math.pow(2, logSpeed);
}

export function SpeedCurveEditor({ curve, onChange }: SpeedCurveEditorProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const widthSV = useSharedValue(0);

  const sortedPoints = useMemo(
    () => [...curve.points].sort((a, b) => a.position - b.position),
    [curve.points],
  );

  const handleCanvasLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setCanvasWidth(w);
    widthSV.value = w;
  }, [widthSV]);

  // ── Preset selection ────────────────────────────────────────────────
  const activePresetId = useMemo(() => {
    for (const preset of SPEED_CURVE_PRESETS) {
      if (preset.curve.easing !== curve.easing) continue;
      if (preset.curve.points.length !== curve.points.length) continue;
      const presetSorted = [...preset.curve.points].sort((a, b) => a.position - b.position);
      const curveSorted = [...curve.points].sort((a, b) => a.position - b.position);
      const match = presetSorted.every(
        (p, i) =>
          Math.abs(p.position - curveSorted[i].position) < 0.001 &&
          Math.abs(p.speed - curveSorted[i].speed) < 0.01,
      );
      if (match) return preset.id;
    }
    return null;
  }, [curve]);

  const handlePresetSelect = useCallback(
    (presetId: string) => {
      const preset = SPEED_CURVE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      haptic.selection();
      setSelectedId(null);
      // Deep-copy the preset so edits don't mutate the preset constant.
      onChange({
        easing: preset.curve.easing,
        points: preset.curve.points.map((p) => ({ ...p, id: makeStableId('sp') })) });
    },
    [haptic, onChange],
  );

  // ── Easing selection ────────────────────────────────────────────────
  const handleEasingSelect = useCallback(
    (easing: SpeedCurveEasing) => {
      if (easing === curve.easing) return;
      haptic.selection();
      onChange({ ...curve, easing });
    },
    [curve, haptic, onChange],
  );

  // ── Add a point by tapping an empty area of the canvas ──────────────
  const handleCanvasPress = useCallback(
    (locationX: number, locationY: number) => {
      if (canvasWidth <= 0) return;
      const position = clampPosition(locationX / canvasWidth);
      const speed = clampSpeed(Math.round(yToSpeed(locationY, CURVE_HEIGHT) * 100) / 100);
      // Don't add a point if it would overlap an existing one
      const tooClose = curve.points.some(
        (p) => Math.abs(p.position - position) < 0.02,
      );
      if (tooClose) {
        haptic.light();
        return;
      }
      haptic.selection();
      const newPoint: SpeedPoint = { id: makeStableId('sp'), position, speed };
      onChange({ ...curve, points: [...curve.points, newPoint] });
      setSelectedId(newPoint.id);
    },
    [canvasWidth, curve, haptic, onChange],
  );

  // ── Drag a point ────────────────────────────────────────────────────
  // Each point is rendered by a DraggablePoint component that owns its
  // shared values and animated style. The drag is 1:1 on the UI thread;
  // the curve mutation (onChange) fires once on gesture end.
  const handlePointDragCommit = useCallback(
    (pointId: string, pixelX: number, pixelY: number, isBoundary: boolean) => {
      const point = curve.points.find((p) => p.id === pointId);
      if (!point || canvasWidth <= 0) return;
      const newPosition = isBoundary ? point.position : clampPosition(pixelX / canvasWidth);
      const newSpeed = clampSpeed(Math.round(yToSpeed(pixelY, CURVE_HEIGHT) * 100) / 100);
      const sorted = [...curve.points].sort((a, b) => a.position - b.position);
      const idx = sorted.findIndex((p) => p.id === pointId);
      let clampedPos = newPosition;
      if (!isBoundary && idx > 0) {
        const prevPos = sorted[idx - 1].position;
        if (clampedPos < prevPos + 0.01) clampedPos = prevPos + 0.01;
      }
      if (!isBoundary && idx < sorted.length - 1) {
        const nextPos = sorted[idx + 1].position;
        if (clampedPos > nextPos - 0.01) clampedPos = nextPos - 0.01;
      }
      const newPoints = curve.points.map((p) =>
        p.id === pointId ? { ...p, position: clampedPos, speed: newSpeed } : p,
      );
      onChange({ ...curve, points: newPoints });
    },
    [curve, canvasWidth, onChange],
  );

  // ── Delete a point ──────────────────────────────────────────────────
  const handleDeletePoint = useCallback(() => {
    if (!selectedId) return;
    const point = curve.points.find((p) => p.id === selectedId);
    if (!point) return;
    // Don't allow deleting if only 2 points remain (minimum for a curve).
    if (curve.points.length <= 2) {
      haptic.light();
      return;
    }
    haptic.medium();
    onChange({ ...curve, points: curve.points.filter((p) => p.id !== selectedId) });
    setSelectedId(null);
  }, [selectedId, curve, haptic, onChange]);

  // ── Adjust selected point speed via +/- buttons ─────────────────────
  const handleSpeedStep = useCallback(
    (delta: number) => {
      if (!selectedId) return;
      const point = curve.points.find((p) => p.id === selectedId);
      if (!point) return;
      haptic.selection();
      const newSpeed = clampSpeed(Math.round((point.speed + delta) * 100) / 100);
      onChange({
        ...curve,
        points: curve.points.map((p) =>
          p.id === selectedId ? { ...p, speed: newSpeed } : p,
        ) });
    },
    [selectedId, curve, haptic, onChange],
  );

  const selectedPoint = useMemo(
    () => curve.points.find((p) => p.id === selectedId) ?? null,
    [curve.points, selectedId],
  );

  // ── Build the Skia path for the curve ───────────────────────────────
  const curvePath = useMemo(() => {
    if (canvasWidth <= 0) return null;
    const path = Skia.Path.Make();
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const pos = i / CURVE_SAMPLES;
      const speed = sampleSpeedAtPosition(curve, pos);
      pts.push({ x: pos * canvasWidth, y: speedToY(speed, CURVE_HEIGHT) });
    }
    if (pts.length > 0) {
      path.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        path.lineTo(pts[i].x, pts[i].y);
      }
    }
    return path;
  }, [curve, canvasWidth]);

  // ── Grid line Y positions for 1x, 2x, 0.5x reference ────────────────
  const gridLines = useMemo(() => {
    if (canvasWidth <= 0) return [];
    const speeds = [SPEED_MIN, 0.5, 1, 2, SPEED_MAX];
    return speeds.map((s) => ({ speed: s, y: speedToY(s, CURVE_HEIGHT) }));
  }, [canvasWidth]);

  const brandColor = colors.brand;
  const curveColor = colors.brand;
  const gridColor = colors.borderSubtle;
  const pointFillColor = colors.surfaceElevated;
  const pointBorderColor = colors.textMuted;

  return (
    <View style={styles.container}>
      {/* ── Preset chips ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.presetRow}
        accessibilityRole="list"
        accessibilityLabel={t('speedCurve.presetsA11y')}
        accessibilityHint={t('speedCurve.presetsHint')}
      >
        {SPEED_CURVE_PRESETS.map((preset) => {
          const active = preset.id === activePresetId;
          return (
            <AnimatedPressable
              key={preset.id}
              onPress={() => handlePresetSelect(preset.id)}
              accessibilityRole="button"
              accessibilityLabel={t(active ? 'speedCurve.presetA11ySelected' : 'speedCurve.presetA11y', { name: t(preset.nameKey) })}
              accessibilityHint={t('speedCurve.presetHint', { name: t(preset.nameKey) })}
              style={[
                styles.presetChip,
                {
                  backgroundColor: active ? colors.surfaceElevated : colors.surfaceAlt,
                  borderColor: active ? colors.brand : 'transparent',
                  borderWidth: active ? 2 : 0,
                },
              ]}
            >
              <Text
                style={[
                  styles.presetLabel,
                  {
                    color: active ? colors.textPrimary : colors.textSecondary },
                ]}
              >
                {t(preset.nameKey)}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      {/* ── Curve canvas — flat with hairline top/bottom separators ── */}
      <View
        style={styles.canvasWrap}
      >
        {/* Skia canvas for the curve + grid */}
        <View style={StyleSheet.absoluteFill} onLayout={handleCanvasLayout}>
          {canvasWidth > 0 && (
            <Canvas style={{ width: canvasWidth, height: CURVE_HEIGHT }}>
              {/* Grid lines */}
              {gridLines.map((line, i) => (
                <SkiaPath
                  key={`grid-${i}`}
                  path={Skia.Path.Make().moveTo(0, line.y).lineTo(canvasWidth, line.y)}
                  style="stroke"
                  strokeWidth={Stroke.hairline}
                  color={gridColor}
                />
              ))}
              {/* The speed curve */}
              {curvePath && (
                <SkiaPath
                  path={curvePath}
                  style="stroke"
                  strokeWidth={Stroke.emphasis}
                  color={curveColor}
                  strokeJoin="round"
                  strokeCap="round"
                />
              )}
            </Canvas>
          )}
        </View>

        {/* Y-axis speed labels */}
        <View style={styles.yAxisLabels} pointerEvents="none">
          <Text style={[styles.axisLabel, { color: colors.textMuted }]}>4x</Text>
          <Text style={[styles.axisLabel, { color: colors.textMuted }]}>2x</Text>
          <Text style={[styles.axisLabel, { color: colors.textSecondary }]}>1x</Text>
          <Text style={[styles.axisLabel, { color: colors.textMuted }]}>0.5x</Text>
          <Text style={[styles.axisLabel, { color: colors.textMuted }]}>0.25x</Text>
        </View>

        {/* Tap layer to add points (below the draggable points) */}
        <AnimatedPressable
          style={styles.canvasTapLayer}
          onPress={(e) => handleCanvasPress(e.nativeEvent.locationX, e.nativeEvent.locationY)}
          accessibilityRole="button"
          accessibilityLabel={t('speedCurve.canvasA11y')}
          accessibilityHint={t('speedCurve.canvasHint')}
        />

        {/* Draggable control points (rendered above the canvas) */}
        {canvasWidth > 0 && sortedPoints.map((point) => {
          const isSelected = point.id === selectedId;
          const isBoundary = point.position === 0 || point.position === 1;
          return (
            <DraggablePoint
              key={point.id}
              point={point}
              canvasWidth={canvasWidth}
              isSelected={isSelected}
              isBoundary={isBoundary}
              brandColor={brandColor}
              pointFillColor={pointFillColor}
              pointBorderColor={pointBorderColor}
              onSelect={() => { haptic.selection(); setSelectedId(point.id); }}
              onCommit={(pixelX, pixelY) => handlePointDragCommit(point.id, pixelX, pixelY, isBoundary)}
            />
          );
        })}
      </View>

      {/* ── Easing selector ── */}
      <View style={styles.easingRow} accessibilityRole="radiogroup">
        <View style={styles.easingButtons}>
          {EASINGS.map((ease) => {
            const active = curve.easing === ease;
            return (
              <AnimatedPressable
                key={ease}
                onPress={() => handleEasingSelect(ease)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={t(EASING_LABEL_KEYS[ease])}
                accessibilityHint={t('speedCurve.easingHint')}
                style={[
                  styles.easingButton,
                  { backgroundColor: active ? colors.surfaceElevated : colors.surfaceAlt },
                ]}
              >
                <Text
                  style={[
                    styles.easingLabel,
                    {
                      color: active ? colors.textPrimary : colors.textSecondary },
                  ]}
                >
                  {t(EASING_LABEL_KEYS[ease])}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      </View>

      {/* ── Selected point inspector — flat with hairline separator ── */}
      {selectedPoint && (
        <View
          style={styles.inspector}
        >
          <View style={styles.inspectorRow}>
            <Text style={[styles.inspectorLabel, { color: colors.textSecondary }]}>{t('speedCurve.speedLabel')}</Text>
            <View style={styles.valueControls}>
              <AnimatedPressable
                onPress={() => handleSpeedStep(-0.05)}
                style={styles.stepButton}
                accessibilityRole="button"
                accessibilityLabel={t('speedCurve.speedDownA11y')}
                accessibilityHint={t('speedCurve.speedDownHint')}
                hitSlop={Control.hit / 2}
              >
                <AppIcon name="remove" variant="filled" size="sm" color="textPrimary" decorative />
              </AnimatedPressable>
              <Text style={[styles.valueText, { color: colors.textPrimary }]}>
                {selectedPoint.speed.toFixed(2)}x
              </Text>
              <AnimatedPressable
                onPress={() => handleSpeedStep(0.05)}
                style={styles.stepButton}
                accessibilityRole="button"
                accessibilityLabel={t('speedCurve.speedUpA11y')}
                accessibilityHint={t('speedCurve.speedUpHint')}
                hitSlop={Control.hit / 2}
              >
                <AppIcon concept="add" size="sm" color="textPrimary" decorative />
              </AnimatedPressable>
            </View>
          </View>

          <View style={styles.inspectorRow}>
            <Text style={[styles.inspectorLabel, { color: colors.textSecondary }]}>{t('speedCurve.positionLabel')}</Text>
            <Text style={[styles.valueText, { color: colors.textPrimary }]}>
              {Math.round(selectedPoint.position * 100)}%
            </Text>
          </View>

          <AnimatedPressable
            onPress={handleDeletePoint}
            accessibilityRole="button"
            accessibilityLabel={t('speedCurve.deletePointA11y')}
            accessibilityHint={t('speedCurve.deletePointHint')}
            style={styles.deleteButton}
          >
            <AppIcon concept="delete" size="sm" color="dangerText" decorative />
            <Text style={[styles.deleteLabel, { color: colors.dangerText }]}>{t('common:buttons.delete')}</Text>
          </AnimatedPressable>
        </View>
      )}
    </View>
  );
}

// ── DraggablePoint ───────────────────────────────────────────────────
// A single draggable control point. Owns its shared values and animated
// style so the drag is 1:1 on the UI thread. The parent mutation fires
// once on gesture end via onCommit.
interface DraggablePointProps {
  point: SpeedPoint;
  canvasWidth: number;
  isSelected: boolean;
  isBoundary: boolean;
  brandColor: string;
  pointFillColor: string;
  pointBorderColor: string;
  onSelect: () => void;
  onCommit: (pixelX: number, pixelY: number) => void;
}

const DraggablePoint = React.memo(function DraggablePoint({
  point,
  canvasWidth,
  isSelected,
  isBoundary,
  brandColor,
  pointFillColor,
  pointBorderColor,
  onSelect,
  onCommit,
}: DraggablePointProps) {
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const dragXSV = useSharedValue(0);
  const dragYSV = useSharedValue(0);
  const startXSV = useSharedValue(0);
  const startYSV = useSharedValue(0);

  const baseX = point.position * canvasWidth;
  const baseY = speedToY(point.speed, CURVE_HEIGHT);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: dragXSV.value },
      { translateY: dragYSV.value },
    ],
  }));

  const gesture = React.useMemo(
    () =>
      Gesture.Pan()
        .minDistance(3)
        .hitSlop(POINT_HIT_SLOP)
        .onBegin(() => {
          'worklet';
          dragXSV.value = 0;
          dragYSV.value = 0;
          startXSV.value = baseX;
          startYSV.value = baseY;
        })
        .onChange((e) => {
          'worklet';
          // Boundary points can't move horizontally.
          if (!isBoundary) {
            dragXSV.value = e.translationX;
          }
          dragYSV.value = e.translationY;
        })
        .onEnd(() => {
          'worklet';
          const finalX = startXSV.value + dragXSV.value;
          const finalY = startYSV.value + dragYSV.value;
          runOnJS(onCommit)(finalX, finalY);
          runOnJS(haptic.light)();
          dragXSV.value = 0;
          dragYSV.value = 0;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isBoundary, baseX, baseY, onCommit, haptic, dragXSV, dragYSV, startXSV, startYSV],
  );

  return (
    <GestureDetector gesture={gesture}>
      <Reanimated.View
        style={[
          styles.pointHit,
          {
            left: baseX - POINT_HIT / 2,
            top: baseY - POINT_HIT / 2,
            zIndex: isSelected ? 20 : 10,
          },
          animStyle,
        ]}
        hitSlop={POINT_HIT_SLOP}
        onStartShouldSetResponder={() => true}
        onResponderGrant={onSelect}
        accessibilityRole="adjustable"
        accessibilityLabel={t('speedCurve.pointA11y', { speed: point.speed, position: Math.round(point.position * 100) })}
        accessibilityHint={t('speedCurve.pointDragHint')}
      >
        <Reanimated.View
          style={[
            styles.pointDot,
            {
              borderColor: isSelected ? brandColor : pointBorderColor,
              backgroundColor: pointFillColor,
            },
          ]}
        />
      </Reanimated.View>
    </GestureDetector>
  );
});

// ── Styles ───────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    paddingVertical: Space.sm,
    gap: Space.sm },
  presetRow: {
    paddingHorizontal: Space.sm,
    gap: Space.xs,
    alignItems: 'center',
    paddingVertical: Space.xs },
  presetChip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    height: Control.chrome,
    borderRadius: Radius.sm,
    justifyContent: 'center' },
  presetLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: LetterSpacing.normal },
  canvasWrap: {
    marginHorizontal: Space.sm,
    height: CURVE_HEIGHT,
    overflow: 'hidden',
    position: 'relative' },
  canvasTapLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 1 },
  yAxisLabels: {
    position: 'absolute',
    left: 4,
    top: 0,
    bottom: 0,
    width: 36,
    justifyContent: 'space-between',
    paddingVertical: 0,
    zIndex: 5 },
  axisLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: LetterSpacing.normal },
  pointHit: {
    position: 'absolute',
    width: POINT_HIT,
    height: POINT_HIT,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10 },
  pointDot: {
    width: POINT_RADIUS * 2,
    height: POINT_RADIUS * 2,
    borderRadius: POINT_RADIUS,
    borderWidth: Stroke.emphasis },
  easingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.sm,
    minHeight: Control.row },
  easingButtons: {
    flexDirection: 'row',
    gap: Space.md },
  easingButton: {
    // A text easing control is a full button, so its drawn box reaches 48pt.
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    height: Control.row,
    borderRadius: Radius.sm,
    justifyContent: 'center' },
  easingLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: LetterSpacing.normal },
  inspector: {
    marginHorizontal: Space.sm,
    paddingTop: Space.sm,
    gap: Space.sm },
  inspectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Control.row },
  inspectorLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.body.size,
    letterSpacing: LetterSpacing.normal },
  valueControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  stepButton: {
    width: Control.chrome,
    height: Control.chrome,
    alignItems: 'center',
    justifyContent: 'center' },
  valueText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: LetterSpacing.normal,
    minWidth: 56,
    textAlign: 'center' },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    minHeight: Control.row },
  deleteLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: LetterSpacing.normal } });
