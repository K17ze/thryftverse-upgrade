import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Canvas, Circle, Path, Skia } from '@shopify/react-native-skia';
import { evalCurve } from '../../../../modules/thryft-media-export/src/colorPipeline';
import { Control, HitSlop, Radius, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ToneChannels, ToneCurvePoints } from './colorRecipeNodes';
import { IDENTITY_TONE_POINTS, addTonePoint, closestTonePoint, moveTonePoint, tonePointAt } from './toneCurveGeometry';

const PLOT_HEIGHT = 164;
const INSET = 12;
const POINT_RADIUS = Control.hit / 2;
const SAMPLE_COUNT = 64;
const ACCESSIBLE_STEP = 0.05;
const CHANNELS = [
  ['master', 'effects.curves.master'],
  ['r', 'effects.curves.red'],
  ['g', 'effects.curves.green'],
  ['b', 'effects.curves.blue'],
] as const;
type Channel = typeof CHANNELS[number][0];

export interface ToneCurveEditorProps {
  channels: ToneChannels | null;
  onPreview: (channels: ToneChannels | null) => void;
  onClearPreview: () => void;
  onCommit: (channels: ToneChannels | null) => void;
}

interface Drag {
  index: number;
  base: ToneChannels | null;
  channel: Channel;
  initial: ToneCurvePoints;
  points: ToneCurvePoints;
  offsetX: number;
  offsetY: number;
}

function withChannel(channels: ToneChannels | null, channel: Channel, points: ToneCurvePoints): ToneChannels | null {
  const next = { ...channels, [channel]: points };
  const neutralAnchors = points.length === 2 && points.every(([input, output], index) => input === index && output === index);
  if (!points.length || neutralAnchors) delete next[channel];
  return Object.keys(next).length > 0 ? next : null;
}

/** Shared by Look and Poster. The persisted recipe evaluator also draws the plot. */
export function ToneCurveEditor({ channels, onPreview, onClearPreview, onCommit }: ToneCurveEditorProps) {
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const [active, setActive] = useState<Channel>('master');
  const [selected, setSelected] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const [draft, setDraft] = useState<Drag | null>(null);
  const [comparedChannels, setComparedChannels] = useState<ToneChannels | null>(null);
  const drag = useRef<Drag | null>(null);
  const isMounted = useRef(false);
  const plotWidth = width - 2 * INSET;
  const channelColors = {
    master: colors.textPrimary,
    r: colors.dangerText,
    g: colors.successText,
    b: isDark ? '#8FBEFF' : '#215C9E',
  };
  const channelColor = channelColors[active];
  const storedPoints = channels?.[active];
  const initial = storedPoints?.length ? storedPoints : IDENTITY_TONE_POINTS;
  const points = draft?.base === channels && draft.channel === active ? draft.points : initial;
  const selectedPoint = selected == null ? undefined : points[selected];
  const isComparing = comparedChannels != null && comparedChannels === channels;
  const canRemove = selectedPoint != null && selectedPoint[0] > 0 && selectedPoint[0] < 1;

  useEffect(() => {
    isMounted.current = true;
    setDraft(null);
    setComparedChannels(null);
    return () => {
      isMounted.current = false;
      drag.current = null;
      onClearPreview();
    };
  }, [onClearPreview]);

  const stopCompare = () => {
    if (!isComparing) return;
    setComparedChannels(null);
    onClearPreview();
  };
  const cancelDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    setDraft(null);
    onClearPreview();
  };
  const startPoint = (x: number, y: number): Drag | null => {
    if (!isMounted.current || plotWidth <= 0) return null;
    stopCompare();
    const hit = closestTonePoint(initial, x, y, plotWidth, PLOT_HEIGHT, INSET, POINT_RADIUS);
    const point = tonePointAt(x, y, plotWidth, PLOT_HEIGHT, INSET);
    const added = hit == null ? addTonePoint(initial, point) : null;
    const index = hit ?? added?.index;
    if (index == null) return null;
    setSelected(index);
    haptic.selection();
    const anchored = hit == null ? null : initial[hit];
    return {
      index, base: channels, channel: active, initial, points: added?.points ?? initial,
      offsetX: anchored ? x - (INSET + anchored[0] * plotWidth) : 0,
      offsetY: anchored ? y - (INSET + (1 - anchored[1]) * PLOT_HEIGHT) : 0,
    };
  };
  const showDrag = (next: Drag) => {
    drag.current = next;
    setDraft(next);
    onPreview(withChannel(next.base, next.channel, next.points));
  };
  const move = (x: number, y: number) => {
    const current = drag.current;
    if (!current || current.base !== channels || current.channel !== active || plotWidth <= 0) return;
    const next = moveTonePoint(current.points, current.index,
      tonePointAt(x - current.offsetX, y - current.offsetY, plotWidth, PLOT_HEIGHT, INSET));
    if (next !== current.points) showDrag({ ...current, points: next });
  };
  const finish = (x: number, y: number, success: boolean) => {
    if (!success) {
      cancelDrag();
      return;
    }
    move(x, y);
    const current = drag.current;
    cancelDrag();
    if (current && current.base === channels && current.channel === active && current.points !== current.initial) {
      const changed = current.points.length !== current.initial.length ||
        current.points.some(([input, output], index) => {
          const original = current.initial[index];
          return !original || original[0] !== input || original[1] !== output;
        });
      if (changed) onCommit(withChannel(current.base, current.channel, current.points));
    }
  };

  const handlers = useRef({ startPoint, showDrag, move, finish, cancelDrag, onCommit });
  handlers.current = { startPoint, showDrag, move, finish, cancelDrag, onCommit };
  const graphGesture = useMemo(() => Gesture.Race(
    Gesture.Pan().minDistance(3).maxPointers(1).runOnJS(true)
      .onStart(({ x, y, translationX, translationY }) => {
        const started = handlers.current.startPoint(x - translationX, y - translationY);
        if (started) {
          drag.current = started;
          if (started.initial !== started.points) handlers.current.showDrag(started);
        }
      })
      .onUpdate(({ x, y }) => handlers.current.move(x, y))
      .onEnd(({ x, y }, success) => handlers.current.finish(x, y, success))
      .onFinalize((_event, success) => { if (!success) handlers.current.cancelDrag(); }),
    Gesture.Tap().runOnJS(true).onEnd(({ x, y }, success) => {
      if (!success) return;
      const started = handlers.current.startPoint(x, y);
      if (started && started.initial !== started.points) {
        handlers.current.onCommit(withChannel(started.base, started.channel, started.points));
      }
    }),
  ), []);

  const gridPath = useMemo(() => {
    const path = Skia.Path.Make();
    if (plotWidth <= 0) return path;
    path.moveTo(INSET, INSET + PLOT_HEIGHT).lineTo(INSET + plotWidth, INSET);
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const x = INSET + fraction * plotWidth;
      const y = INSET + fraction * PLOT_HEIGHT;
      path.moveTo(x, INSET).lineTo(x, INSET + PLOT_HEIGHT);
      path.moveTo(INSET, y).lineTo(INSET + plotWidth, y);
    }
    return path;
  }, [plotWidth]);
  const curvePath = useMemo(() => {
    const path = Skia.Path.Make();
    if (plotWidth <= 0) return path;
    for (let step = 0; step <= SAMPLE_COUNT; step++) {
      const input = step / SAMPLE_COUNT;
      const x = INSET + input * plotWidth;
      const y = INSET + (1 - evalCurve(points, input)) * PLOT_HEIGHT;
      if (step === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    return path;
  }, [points, plotWidth]);

  const handleAccessibleAction = (event: AccessibilityActionEvent) => {
    const action = event.nativeEvent.actionName;
    const ordered = points.map(([input], index) => ({ input, index })).sort((a, b) => a.input - b.input);
    const position = ordered.findIndex(({ index }) => index === selected);
    if (action === 'nextPoint' || action === 'previousPoint') {
      const next = action === 'nextPoint' ? position + 1 : position < 0 ? ordered.length - 1 : position - 1;
      if (ordered[next]) setSelected(ordered[next].index);
      return;
    }
    stopCompare();
    if (action === 'addPoint') {
      const inputs = [0, ...ordered.map(({ input }) => input), 1];
      let gap = 0;
      let input = 0;
      for (let index = 1; index < inputs.length; index++) {
        const length = inputs[index] - inputs[index - 1];
        if (length > gap) {
          gap = length;
          input = inputs[index - 1] + length / 2;
        }
      }
      const added = addTonePoint(initial, [input, evalCurve(initial, input)]);
      if (added) {
        setSelected(added.index);
        onCommit(withChannel(channels, active, added.points));
      }
    } else if (selected != null && selectedPoint) {
      const [input, output] = selectedPoint;
      const shiftX = action === 'moveLeft' ? -ACCESSIBLE_STEP : action === 'moveRight' ? ACCESSIBLE_STEP : 0;
      const shiftY = action === 'increment' ? ACCESSIBLE_STEP : action === 'decrement' ? -ACCESSIBLE_STEP : 0;
      const next = moveTonePoint(initial, selected, [input + shiftX, output + shiftY]);
      if (next !== initial) onCommit(withChannel(channels, active, next));
    }
  };
  const activeLabel = t(CHANNELS.find(([key]) => key === active)![1]);
  const pointLabel = selectedPoint
    ? t('effects.curves.pointValue', { input: Math.round(selectedPoint[0] * 100), output: Math.round(selectedPoint[1] * 100) })
    : activeLabel;

  return (
    <View>
      <View style={[styles.channels, { borderBottomColor: colors.border }]}>
        {CHANNELS.map(([channel, label]) => (
          <AnimatedPressable key={channel} style={[styles.channelBtn, { borderBottomColor: active === channel ? channelColors[channel] : 'transparent' }]}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)} accessibilityRole="tab" accessibilityState={{ selected: active === channel }} accessibilityLabel={t(label)}
            onPress={() => {
              if (active === channel) return;
              cancelDrag();
              stopCompare();
              setActive(channel);
              setSelected(null);
              haptic.selection();
            }}>
            <Text style={[styles.channelText, { color: active === channel ? colors.textPrimary : colors.textSecondary }]}>{t(label)}</Text>
          </AnimatedPressable>
        ))}
      </View>
      <GestureDetector gesture={graphGesture}>
        <View
          collapsable={false}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          style={[styles.plot, { backgroundColor: colors.surfaceAlt }]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('effects.curves.a11y')}
          accessibilityValue={{ text: pointLabel }}
          accessibilityActions={[
            { name: 'addPoint', label: t('effects.curves.addPoint') },
            { name: 'previousPoint', label: t('effects.curves.previousPoint') },
            { name: 'nextPoint', label: t('effects.curves.nextPoint') },
            ...(selectedPoint ? [{ name: 'increment' }, { name: 'decrement' }] : []),
            ...(canRemove ? [
              { name: 'moveLeft', label: t('effects.curves.moveLeft') },
              { name: 'moveRight', label: t('effects.curves.moveRight') },
            ] : []),
          ]}
          onAccessibilityAction={handleAccessibleAction}
        >
          {plotWidth > 0 && (
            <Canvas pointerEvents="none" style={{ width, height: PLOT_HEIGHT + 2 * INSET }}>
              <Path path={gridPath} style="stroke" strokeWidth={StyleSheet.hairlineWidth} color={colors.border} />
              <Path path={curvePath} style="stroke" strokeWidth={2} color={channelColor} strokeCap="round" strokeJoin="round" />
              {points.map(([input, output], index) => {
                const cx = INSET + input * plotWidth;
                const cy = INSET + (1 - output) * PLOT_HEIGHT;
                return (
                  <React.Fragment key={index}>
                    <Circle cx={cx} cy={cy} r={index === selected ? 7 : 4} color={channelColor} />
                    {index === selected && <Circle cx={cx} cy={cy} r={3} color={colors.surfaceAlt} />}
                  </React.Fragment>
                );
              })}
            </Canvas>
          )}
        </View>
      </GestureDetector>
      <View style={styles.readout}>
        <Text style={[styles.channelText, styles.readoutText, { color: colors.textSecondary }]}>{pointLabel}</Text>
        <AnimatedPressable hitSlop={HitSlop.around(Control.hit, HitSlop.floor)} style={styles.actionBtn} hapticFeedback="selection" accessibilityRole="button"
          accessibilityState={{ selected: isComparing, disabled: channels == null }} disabled={channels == null}
          onPress={() => {
            if (isComparing) stopCompare();
            else if (channels) {
              setComparedChannels(channels);
              onPreview(null);
            }
          }}>
          <Text style={[styles.channelText, { color: isComparing ? colors.brand : channels ? colors.textPrimary : colors.textMuted }]}>
            {t('effects.curves.compare')}
          </Text>
        </AnimatedPressable>
      </View>
      <View style={styles.actions}>
        <AnimatedPressable hitSlop={HitSlop.around(Control.hit, HitSlop.floor)} style={styles.actionBtn} accessibilityRole="button"
          accessibilityState={{ disabled: !canRemove }} disabled={!canRemove}
          onPress={() => {
            stopCompare();
            setSelected(null);
            const kept = initial.filter((_, index) => index !== selected);
            onCommit(withChannel(channels, active, kept));
          }}>
          <Text style={[styles.channelText, { color: canRemove ? colors.textPrimary : colors.textMuted }]}>{t('effects.curves.removePoint')}</Text>
        </AnimatedPressable>
        <AnimatedPressable hitSlop={HitSlop.around(Control.hit, HitSlop.floor)} style={styles.actionBtn} accessibilityRole="button"
          accessibilityState={{ disabled: channels == null }} disabled={channels == null}
          onPress={() => {
            stopCompare();
            setSelected(null);
            onCommit(null);
          }}>
          <Text style={[styles.channelText, { color: channels ? colors.textPrimary : colors.textMuted }]}>{t('effects.curves.reset')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  channels: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: Space.sm },
  channelBtn: { flex: 1, minHeight: Control.hit, minWidth: Control.hit, borderBottomWidth: 2, alignItems: 'center', justifyContent: 'center', padding: Space.xxs },
  channelText: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  plot: { height: PLOT_HEIGHT + 2 * INSET, borderRadius: Radius.sm, overflow: 'hidden' },
  readout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  readoutText: { flexShrink: 1, textAlign: 'left' },
  actionBtn: { minHeight: Control.hit, minWidth: Control.hit, paddingHorizontal: Space.sm, justifyContent: 'center', flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
