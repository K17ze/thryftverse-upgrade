/**
 * PerformanceOverlay — debug-only performance overlay for the creator canvas.
 *
 * Renders a semi-transparent panel at the top-right of the screen showing:
 *   - Current FPS (large number)
 *   - Frame-time bar chart (last 60 frames, rendered via Skia)
 *   - Dropped frame count
 *   - Jank score (0–100, higher = worse)
 *   - Memory usage (if available)
 *   - Toggle button to enable/disable profiling
 *
 * The overlay is only rendered in __DEV__ mode. The panel itself is
 * non-interactive (pointerEvents="none") except for the toggle button,
 * so it does not interfere with canvas gestures.
 *
 * Per AGENTS.md §11: all displayed metrics are real measurements from
 * FrameProfiler — no fabricated or estimated values.
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { Canvas, Rect, Line, Text as SkiaText, useFont } from '@shopify/react-native-skia';
import { FrameProfiler, TARGET_FRAME_MS, type FrameMetrics } from './FrameProfiler';
import { Control, HitSlop, Radius, Space, Stroke } from '../../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Constants ──────────────────────────────────────────────────────────

const OVERLAY_WIDTH = 180;
const GRAPH_HEIGHT = 60;
const GRAPH_BAR_WIDTH = OVERLAY_WIDTH - 24; // padding
const GRAPH_BAR_GAP = 1;
const MAX_BAR_HEIGHT = GRAPH_HEIGHT - 4;
const UPDATE_INTERVAL_MS = 250; // 4 updates/sec — enough for readability

// ── Props ──────────────────────────────────────────────────────────────

export interface PerformanceOverlayProps {
  /** Override the profiler instance (defaults to the singleton). */
  profiler?: FrameProfiler;
  /** Whether the overlay is initially visible. Default true in __DEV__. */
  defaultVisible?: boolean;
}

// ── Component ──────────────────────────────────────────────────────────

export function PerformanceOverlay({
  profiler = FrameProfiler.getInstance(),
  defaultVisible = true }: PerformanceOverlayProps) {
  // This entire component is dev-only. The parent should gate on __DEV__,
  // but we also guard here so the overlay is never rendered in production.
  if (!__DEV__) return null;

  return <OverlayInner profiler={profiler} defaultVisible={defaultVisible} />;
}

// Split into an inner component so the __DEV__ guard short-circuits before
// any hooks are called (React rules of hooks: the guard must be above all
// hooks, which it is in PerformanceOverlay — the inner component always
// mounts its hooks).
function OverlayInner({
  profiler,
  defaultVisible }: {
  profiler: FrameProfiler;
  defaultVisible: boolean;
}) {
  const [visible, setVisible] = useState(defaultVisible);
  const [profilingEnabled, setProfilingEnabled] = useState(profiler.enabled);
  const [metrics, setMetrics] = useState<FrameMetrics>(profiler.getMetrics());
  const [frameHistory, setFrameHistory] = useState<number[]>([]);
  const [memoryUsage, setMemoryUsage] = useState<number | null>(null);

  // ── Poll metrics ────────────────────────────────────────────────────
  // We poll at 4Hz rather than on every frame to avoid React re-renders
  // perturbing the very metrics we're measuring.
  useEffect(() => {
    if (!visible) return;

    const interval = setInterval(() => {
      const m = profiler.getMetrics();
      setMetrics(m);
      setFrameHistory(profiler.getFrameHistory());
      // Memory: try performance.memory (Chrome / Hermes dev tools bridge).
      // Not available on all platforms — we show "N/A" when absent.
      try {
        const perf = globalThis as unknown as {
          performance?: {
            memory?: { usedJSHeapSize?: number };
          };
        };
        const mem = perf.performance?.memory?.usedJSHeapSize;
        setMemoryUsage(mem != null ? mem / (1024 * 1024) : null);
      } catch {
        setMemoryUsage(null);
      }
    }, UPDATE_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [visible, profiler]);

  // ── Toggle profiling ────────────────────────────────────────────────
  const toggleProfiling = useCallback(() => {
    const next = !profilingEnabled;
    profiler.setEnabled(next);
    setProfilingEnabled(next);
    if (!next) {
      profiler.reset();
      setMetrics(profiler.getMetrics());
      setFrameHistory([]);
    }
  }, [profiler, profilingEnabled]);

  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // ── Semantic bands ────────────────────────────────────────────────────
  // The panel sits over the creator canvas, so it is a media scrim: the on-media
  // semantic tokens are the ones measured to hold ≥4.5:1 there (constants/colors.ts:157-168),
  // and they stay identical in light and dark. The literal Tailwind-grade hexes this
  // surface used before (#10B981 / #F59E0B / #EF4444) were a second semantic palette
  // inside an app that already owns one (§4 "one system, not many").
  const bands = useMemo(() => ({
    good: colors.scrimDeltaPositive,
    watch: colors.scrimWarning,
    bad: colors.scrimDanger,
  }), [colors]);

  const fpsColor = useMemo(() => {
    if (metrics.fps >= 58) return bands.good;
    if (metrics.fps >= 45) return bands.watch;
    return bands.bad;
  }, [metrics.fps, bands]);

  const jankColor = useMemo(() => {
    if (metrics.jankScore <= 20) return bands.good;
    if (metrics.jankScore <= 50) return bands.watch;
    return bands.bad;
  }, [metrics.jankScore, bands]);

  if (!visible) {
    // Collapsed: show a small toggle button to re-expand
    return (
      <View style={styles.collapsedContainer} pointerEvents="box-none">
        <AnimatedPressable
          onPress={() => setVisible(true)}
          style={styles.toggleBtn}
          hitSlop={HitSlop.around(Control.chromeCompact)}
          accessibilityLabel={t('perf.showA11y')}
          accessibilityHint={t('perf.showHint')}
          accessibilityRole="button"
        >
          <Text style={styles.toggleBtnText}>{t('perf.badge')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.panel}>
        {/* Toggle button — the only interactive element */}
        <View style={styles.headerRow}>
          <Text style={styles.title}>{t('perf.title')}</Text>
          <View style={styles.headerBtns}>
            <AnimatedPressable
              onPress={toggleProfiling}
              style={[styles.miniBtn, profilingEnabled && styles.miniBtnActive]}
              hitSlop={HitSlop.around(Control.chromeCompact)}
              accessibilityLabel={
                profilingEnabled ? t('perf.pauseA11y') : t('perf.startA11y')
              }
              accessibilityHint={t('perf.toggleHint')}
              accessibilityRole="button"
            >
              <Text style={styles.miniBtnText}>
                {profilingEnabled ? '⏸' : '▶'}
              </Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => setVisible(false)}
              style={styles.miniBtn}
              hitSlop={HitSlop.around(Control.chromeCompact)}
              accessibilityLabel={t('perf.hideA11y')}
              accessibilityHint={t('perf.hideHint')}
              accessibilityRole="button"
            >
              <Text style={styles.miniBtnText}>✕</Text>
            </AnimatedPressable>
          </View>
        </View>

        {/* FPS — large number */}
        <View style={styles.fpsRow}>
          <Text style={[styles.fpsValue, { color: fpsColor }]}>
            {metrics.fps}
          </Text>
          <Text style={styles.fpsUnit}>fps</Text>
        </View>

        {/* Frame-time bar chart (Skia) */}
        <View style={styles.graphContainer}>
          <SkiaFrameGraph
            frameHistory={frameHistory}
            width={GRAPH_BAR_WIDTH}
            height={GRAPH_HEIGHT}
            targetMs={TARGET_FRAME_MS}
            colors={colors}
          />
        </View>

        {/* Stats row */}
        <View style={styles.statsRow}>
          <Stat label={t('perf.statFrame')} value={`${metrics.avgFrameTime.toFixed(1)}ms`} colors={colors} styles={styles} />
          <Stat label={t('perf.statDropped')} value={String(metrics.droppedFrames)} colors={colors} styles={styles} />
        </View>
        <View style={styles.statsRow}>
          <Stat
            label={t('perf.statJank')}
            value={String(metrics.jankScore)}
            color={jankColor}
            colors={colors}
            styles={styles}
          />
          <Stat
            label={t('perf.statMemory')}
            value={memoryUsage != null ? `${memoryUsage.toFixed(0)}MB` : 'N/A'}
            colors={colors}
            styles={styles}
          />
        </View>

        {/* Sub-label for thread breakdown */}
        <View style={styles.threadRow}>
          <Text style={styles.threadLabel}>
            {t('perf.threadLine', {
              ui: metrics.avgUIThreadFrameTime.toFixed(1),
              js: metrics.avgJSThreadFrameTime.toFixed(1),
              canvas: metrics.avgCanvasRenderTime.toFixed(1),
            })}
          </Text>
        </View>
      </View>
    </View>
  );
}

// ── Stat sub-component ─────────────────────────────────────────────────

function Stat({
  label,
  value,
  color,
  colors,
  styles }: {
  label: string;
  value: string;
  color?: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.statItem}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color: color ?? colors.scrimTextPrimary }]}>{value}</Text>
    </View>
  );
}

// ── Skia frame-time bar chart ──────────────────────────────────────────

/**
 * Renders the last N frame times as vertical bars using Skia.
 * Bars exceeding the 60fps budget are drawn red; others are green.
 * A horizontal line marks the 16.67ms target.
 */
function SkiaFrameGraph({
  frameHistory,
  width,
  height,
  targetMs,
  colors }: {
  frameHistory: number[];
  width: number;
  height: number;
  targetMs: number;
  colors: ThemeColors;
}) {
  // Skia font for the "60fps" label — use a safe default. If the font
  // fails to load, the label is simply omitted (the bars still render).
  const font = useFont(null, 9);

  const bars = useMemo(() => {
    const count = frameHistory.length;
    if (count === 0) return [];
    const barW = Math.max(1, width / count - GRAPH_BAR_GAP);
    const maxFrameMs = Math.max(targetMs * 2, ...frameHistory); // scale to 2x budget or max
    const scale = MAX_BAR_HEIGHT / maxFrameMs;

    return frameHistory.map((frameMs, i) => {
      const barH = Math.max(1, frameMs * scale);
      const x = i * (barW + GRAPH_BAR_GAP);
      const y = height - barH;
      const isDropped = frameMs > targetMs * 1.5;
      return { x, y, w: barW, h: barH, isDropped };
    });
  }, [frameHistory, width, height, targetMs]);

  // Target line Y position (16.67ms line)
  const maxFrameMs = Math.max(targetMs * 2, ...frameHistory, 1);
  const scale = MAX_BAR_HEIGHT / maxFrameMs;
  const targetY = height - targetMs * scale;

  return (
    <Canvas style={{ width, height }}>
      {/* Bars */}
      {bars.map((bar, i) => (
        <Rect
          key={i}
          x={bar.x}
          y={bar.y}
          width={bar.w}
          height={bar.h}
          color={bar.isDropped ? colors.scrimWarning : colors.scrimDeltaPositive}
          opacity={0.85}
        />
      ))}
      {/* Target line (60fps budget) */}
      <Line
        p1={{ x: 0, y: targetY }}
        p2={{ x: width, y: targetY }}
        color={colors.scrimTextTertiary}
        strokeWidth={0.5}
      />
      {/* Label */}
      {font && (
        <SkiaText
          x={width - 40}
          y={targetY - 2}
          text="60fps"
          font={font}
          color={colors.scrimTextSecondary}
        />
      )}
    </Canvas>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────

// The overlay is chrome over media in both themes, so it is built from the scrim family —
// the tokens the palette documents as theme-stable and measured for contrast on a worst-case
// composited scrim (constants/colors.ts:147-182). Building styles per theme is the house
// pattern (creator/camera/PermissionState.tsx:145).
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    position: 'absolute',
    top: Platform.select({ ios: 60, android: 50 }),
    right: 8,
    zIndex: 9999,
    elevation: 9999 },
  collapsedContainer: {
    position: 'absolute',
    top: Platform.select({ ios: 60, android: 50 }),
    right: 8,
    zIndex: 9999,
    elevation: 9999 },
  panel: {
    width: OVERLAY_WIDTH,
    backgroundColor: colors.mediaOverlayScrim,
    borderRadius: Radius.md,
    padding: Space.sm,
    gap: Space.xs },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  title: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase' },
  headerBtns: {
    flexDirection: 'row',
    gap: Space.xs },
  // Compact chrome at the system's own compact box (Control.chromeCompact = 32,
  // designTokens.ts:589) with the remainder to the target derived (:669). This surface
  // shipped 22pt buttons, under the 44pt floor §13 sets for every control.
  miniBtn: {
    width: Control.chromeCompact,
    height: Control.chromeCompact,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    borderColor: colors.scrimTextTertiary,
    alignItems: 'center',
    justifyContent: 'center' },
  // The paused/running state is carried by the glyph itself (⏸ / ▶); the outline emphasis
  // is reinforcement, not the only signal (§13 — never colour alone).
  miniBtnActive: {
    borderColor: colors.scrimDeltaPositive },
  miniBtnText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '600' },
  fpsRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs },
  fpsValue: {
    fontSize: TypographyV2.display.size,
    fontWeight: '700',
    fontVariant: ['tabular-nums'] },
  fpsUnit: {
    color: colors.scrimTextTertiary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '500' },
  graphContainer: {
    marginVertical: Space.xxs,
    alignItems: 'center' },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between' },
  statItem: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs },
  // Labels sat at 0.375 and 0.31 alpha here, below the palette's own measured chrome floor
  // for scrims (constants/colors.ts:150-156: 0.55 → 3.94:1, 0.45 → 2.89:1). scrimTextTertiary
  // is 0.60 and is the lowest rung the system allows on media chrome.
  statLabel: {
    color: colors.scrimTextTertiary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.3 },
  statValue: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
    fontVariant: ['tabular-nums'] },
  threadRow: {
    marginTop: Space.xxs },
  threadLabel: {
    color: colors.scrimTextTertiary,
    fontSize: TypographyV2.meta.size,
    fontVariant: ['tabular-nums'] },
  toggleBtn: {
    width: Control.hit,
    height: Control.chromeCompact,
    borderRadius: Radius.sm,
    backgroundColor: colors.mediaOverlayScrim,
    borderWidth: Stroke.standard,
    borderColor: colors.scrimTextTertiary,
    alignItems: 'center',
    justifyContent: 'center' },
  toggleBtnText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontWeight: '700',
    letterSpacing: 0.5 } });
