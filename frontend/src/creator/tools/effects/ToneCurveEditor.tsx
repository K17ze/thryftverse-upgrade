/**
 * ToneCurveEditor — point-drag tone curve editor (G8).
 *
 * Edits the four channels of a persisted `curves` recipe node
 * (master/r/g/b, [input,output] pairs in 0..1) carried by the dedicated
 * `CURVES_EFFECT_ID` filter node — see colorRecipeNodes.ts for the
 * contract. The curve path is sampled through `evalCurve`, the same
 * Fritsch–Carlson evaluator every renderer uses, so what the editor
 * draws is what preview/export/bknd produce.
 *
 * Interaction grammar (mirrors SpeedCurveEditor semantics, simplified):
 *   tap empty canvas  → add a point at that position
 *   drag a point      → move it (live preview per frame)
 *   tap a point       → select it
 *   "Remove point"    → delete the selection (channels may empty to
 *                       identity — evalCurve returns x for empty)
 *
 * Commit granularity: discrete ops (add/delete/channel init) commit
 * immediately; a drag streams `onPreview` per move and commits once on
 * release — one history entry per gesture, matching the adjust-slider
 * live/commit split.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, PanResponder, LayoutChangeEvent } from 'react-native';
import {
  Canvas,
  Path as SkiaPath,
  Skia,
  Circle as SkiaCircle,
  Group,
} from '@shopify/react-native-skia';
import { evalCurve } from '../../../../modules/thryft-media-export/src/colorPipeline';
import { Space, FontFamily, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ToneChannels, ToneCurvePoints } from './colorRecipeNodes';

const CURVE_HEIGHT = 180;
const POINT_HIT_RADIUS = 22;
const SAMPLE_COUNT = 64;
const MIN_POINT_GAP = 0.015;

type ChannelId = 'master' | 'r' | 'g' | 'b';
const CHANNELS: readonly ChannelId[] = ['master', 'r', 'g', 'b'];

export interface ToneCurveEditorProps {
  /** Current persisted channels (null = identity). */
  channels: ToneChannels | null;
  /** Live (no-history) preview during drags. */
  onPreview?: (channels: ToneChannels) => void;
  /** History commit — discrete ops and drag release. Null clears curves. */
  onCommit: (channels: ToneChannels | null) => void;
}

interface DraftState {
  master: ToneCurvePoints;
  r: ToneCurvePoints;
  g: ToneCurvePoints;
  b: ToneCurvePoints;
}

function toDraft(channels: ToneChannels | null): DraftState {
  return {
    master: channels?.master ? [...channels.master] : [],
    r: channels?.r ? [...channels.r] : [],
    g: channels?.g ? [...channels.g] : [],
    b: channels?.b ? [...channels.b] : [],
  };
}

function draftToChannels(draft: DraftState): ToneChannels | null {
  const out: ToneChannels = {};
  if (draft.master.length) out.master = draft.master;
  if (draft.r.length) out.r = draft.r;
  if (draft.g.length) out.g = draft.g;
  if (draft.b.length) out.b = draft.b;
  return out.master || out.r || out.g || out.b ? out : null;
}

export function ToneCurveEditor({ channels, onPreview, onCommit }: ToneCurveEditorProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const [draft, setDraft] = useState<DraftState>(() => toDraft(channels));
  const [active, setActive] = useState<ChannelId>('master');
  const [selected, setSelected] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const dragRef = useRef<{ index: number } | null>(null);

  const points = draft[active];
  const channelColor =
    active === 'master' ? colors.textPrimary
    : active === 'r' ? '#FF5A5A'
    : active === 'g' ? '#5AFF8A'
    : '#5AB8FF';

  const commit = useCallback(
    (next: DraftState) => {
      onCommit(draftToChannels(next));
    },
    [onCommit],
  );

  const preview = useCallback(
    (next: DraftState) => {
      const c = draftToChannels(next);
      if (c) onPreview?.(c);
    },
    [onPreview],
  );

  const sortedPoints = useMemo(
    () => [...points].map((p, i) => ({ p, i })).sort((a, b) => a.p[0] - b.p[0]),
    [points],
  );

  // Curve path through evalCurve — the renderer's own evaluator.
  const curvePath = useMemo(() => {
    if (width <= 0) return null;
    const path = Skia.Path.Make();
    const sorted = [...points].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i <= SAMPLE_COUNT; i++) {
      const x = i / SAMPLE_COUNT;
      const y = evalCurve(sorted, x);
      const px = x * width;
      const py = (1 - y) * CURVE_HEIGHT;
      if (i === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    }
    return path;
  }, [points, width]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
  }, []);

  const hitTest = useCallback(
    (x: number, y: number): number | null => {
      // Points are stored unsorted; hit-test in stored order so `selected`
      // stays an index into `points`, not the sorted view.
      for (let i = 0; i < points.length; i++) {
        const p = points[i]!;
        const px = p[0] * width;
        const py = (1 - p[1]) * CURVE_HEIGHT;
        if (Math.hypot(px - x, py - y) <= POINT_HIT_RADIUS) return i;
      }
      return null;
    },
    [points, width],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          const hit = hitTest(locationX, locationY);
          if (hit != null) {
            dragRef.current = { index: hit };
            setSelected(hit);
            haptic.selection();
          } else if (width > 0) {
            // Tap empty canvas → add a point (clamped inside neighbours).
            const x = Math.min(1, Math.max(0, locationX / width));
            const y = Math.min(1, Math.max(0, 1 - locationY / CURVE_HEIGHT));
            const tooClose = points.some(
              (p) => Math.abs(p[0] - x) < MIN_POINT_GAP,
            );
            if (tooClose) return;
            const nextPoints = [...points, [x, y] as [number, number]];
            const next: DraftState = { ...draft, [active]: nextPoints };
            setDraft(next);
            setSelected(points.length);
            haptic.selection();
            preview(next);
          }
        },
        onPanResponderMove: (e) => {
          const drag = dragRef.current;
          if (!drag || width <= 0) return;
          const x = Math.min(1, Math.max(0, e.nativeEvent.locationX / width));
          const y = Math.min(1, Math.max(0, 1 - e.nativeEvent.locationY / CURVE_HEIGHT));
          // Keep x-order: clamp between neighbours in sorted space.
          const sortedIdx = sortedPoints.findIndex((s) => s.i === drag.index);
          let clampedX = x;
          const prev = sortedIdx > 0 ? sortedPoints[sortedIdx - 1]!.p[0] : -1;
          const nextX = sortedIdx < sortedPoints.length - 1 ? sortedPoints[sortedIdx + 1]!.p[0] : 2;
          if (clampedX < prev + MIN_POINT_GAP) clampedX = prev + MIN_POINT_GAP;
          if (clampedX > nextX - MIN_POINT_GAP) clampedX = nextX - MIN_POINT_GAP;
          const nextPoints = points.map((p, i) =>
            i === drag.index ? [clampedX, y] as [number, number] : p,
          );
          const next: DraftState = { ...draft, [active]: nextPoints };
          setDraft(next);
          preview(next);
        },
        onPanResponderRelease: () => {
          if (dragRef.current) {
            dragRef.current = null;
            haptic.light();
            commit(draft);
          }
        },
        onPanResponderTerminate: () => {
          dragRef.current = null;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, sortedPoints, draft, active, width, hitTest, haptic, preview, commit],
  );

  const handleChannelSelect = useCallback(
    (channel: ChannelId) => {
      if (channel === active) return;
      // Leaving a channel mid-drag is impossible (pan owns the touch), so
      // any pending drag already committed on release.
      setActive(channel);
      setSelected(null);
      haptic.selection();
    },
    [active, haptic],
  );

  const handleRemovePoint = useCallback(() => {
    if (selected == null) return;
    const nextPoints = points.filter((_, i) => i !== selected);
    const next: DraftState = { ...draft, [active]: nextPoints };
    setDraft(next);
    setSelected(null);
    haptic.medium();
    commit(next);
  }, [selected, points, draft, active, haptic, commit]);

  const handleReset = useCallback(() => {
    const next: DraftState = { master: [], r: [], g: [], b: [] };
    setDraft(next);
    setSelected(null);
    haptic.medium();
    commit(next);
  }, [haptic, commit]);

  const channelLabel = (c: ChannelId) =>
    c === 'master' ? t('effects.curves.master')
    : c === 'r' ? t('effects.curves.red')
    : c === 'g' ? t('effects.curves.green')
    : t('effects.curves.blue');

  return (
    <View>
      {/* Channel tabs */}
      <View style={styles.channelRow}>
        {CHANNELS.map((c) => (
          <AnimatedPressable
            key={c}
            onPress={() => handleChannelSelect(c)}
            style={[
              styles.channelBtn,
              { borderColor: c === active ? channelColor : colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel={channelLabel(c)}
            accessibilityState={{ selected: c === active }}
            hitSlop={8}
          >
            <Text
              style={[
                styles.channelText,
                { color: c === active ? channelColor : colors.textSecondary },
              ]}
            >
              {channelLabel(c)}
            </Text>
          </AnimatedPressable>
        ))}
      </View>

      {/* Curve canvas */}
      <View style={styles.canvasWrap} onLayout={handleLayout} {...panResponder.panHandlers}>
        {width > 0 && (
          <Canvas style={{ width, height: CURVE_HEIGHT }}>
            {/* Diagonal identity grid */}
            <SkiaPath
              path={Skia.Path.Make().moveTo(0, CURVE_HEIGHT).lineTo(width, 0)}
              style="stroke"
              strokeWidth={1}
              color={colors.border}
            />
            {/* Quarter grid lines */}
            {[0.25, 0.5, 0.75].map((f) => (
              <Group key={f}>
                <SkiaPath
                  path={Skia.Path.Make()
                    .moveTo(f * width, 0)
                    .lineTo(f * width, CURVE_HEIGHT)}
                  style="stroke"
                  strokeWidth={0.5}
                  color={colors.border}
                />
                <SkiaPath
                  path={Skia.Path.Make()
                    .moveTo(0, (1 - f) * CURVE_HEIGHT)
                    .lineTo(width, (1 - f) * CURVE_HEIGHT)}
                  style="stroke"
                  strokeWidth={0.5}
                  color={colors.border}
                />
              </Group>
            ))}
            {curvePath && (
              <SkiaPath
                path={curvePath}
                style="stroke"
                strokeWidth={2}
                color={channelColor}
                strokeCap="round"
                strokeJoin="round"
              />
            )}
            {points.map((p, i) => (
              <SkiaCircle
                key={i}
                cx={p[0] * width}
                cy={(1 - p[1]) * CURVE_HEIGHT}
                r={i === selected ? 7 : 5}
                color={channelColor}
              />
            ))}
          </Canvas>
        )}
      </View>

      {/* Point actions */}
      <View style={styles.actionsRow}>
        <AnimatedPressable
          onPress={handleRemovePoint}
          disabled={selected == null}
          style={[styles.actionBtn, { opacity: selected == null ? 0.4 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel={t('effects.curves.removePoint')}
          accessibilityState={{ disabled: selected == null }}
          hitSlop={8}
        >
          <Text style={[styles.actionText, { color: colors.textSecondary }]}>
            {t('effects.curves.removePoint')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={handleReset}
          style={styles.actionBtn}
          accessibilityRole="button"
          accessibilityLabel={t('effects.curves.reset')}
          hitSlop={8}
        >
          <Text style={[styles.actionText, { color: colors.textSecondary }]}>
            {t('effects.curves.reset')}
          </Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  channelRow: {
    flexDirection: 'row',
    gap: Space.xs,
    marginBottom: Space.sm,
  },
  channelBtn: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  channelText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
  },
  canvasWrap: {
    borderRadius: Radius.sm,
    overflow: 'hidden',
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Space.sm,
    marginTop: Space.xs,
  },
  actionBtn: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
  },
  actionText: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
  },
});
