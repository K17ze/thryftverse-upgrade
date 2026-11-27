import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import { Control, Space, FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { RadiusRoleValue } from '../../../theme/surfaceRadiusRules';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ScrimChrome } from '../../shared/scrimChrome';
import { extractWaveform } from '../../core/audio';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Skia availability check (same pattern as DrawingCanvas /
//    FlagshipEmptyGraphic) ─────────────────────────────────────────────
// On web, @shopify/react-native-skia requires WithSkiaWeb setup which
// this project does not configure. The try/catch prevents a hard crash;
// we render a lightweight View-based bar fallback instead.
//
// The dynamically-required module is typed via `typeof import(...)`, so
// the Canvas and RoundedRect components are properly typed — no casts.
let skiaAvailable = false;
let SkiaImports: typeof import('@shopify/react-native-skia') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('@shopify/react-native-skia');
  if (mod && mod.Canvas && mod.Skia && Platform.OS !== 'web') {
    skiaAvailable = true;
    SkiaImports = mod;
  }
} catch {
  skiaAvailable = false;
}

// ───────────────────────────────────────────────────────────────────────────
// WaveformTrack — an audio waveform visualization track.
//
// Renders a row of vertical bars representing audio amplitude. When no
// waveform samples are available, it renders an honest flat line and a
// subtle "No audio waveform" label (AGENTS.md §11 — never fake data).
// When samples are provided (0–1 normalized amplitudes), bars are drawn
// proportional to amplitude using @shopify/react-native-skia for
// GPU-accelerated rendering (with a View-based fallback on web).
// ───────────────────────────────────────────────────────────────────────────

const DEFAULT_HEIGHT = 40;
const BAR_GAP = 1; // px between bars
const MIN_BAR_WIDTH = 2;
const FLAT_LINE_HEIGHT = 1; // honest flat line when no samples
// Beat ticks (GAP-EDT-07): a hairline annotation over the bars, not a
// second waveform. Short verticals at the top edge of the lane keep them
// readable as grid marks rather than tall bright lines competing with
// amplitude; adjacent ticks closer than this collapse (at full zoom-out a
// 120 BPM grid across a narrow lane is ~2px apart — drawing all of them
// turns the lane into a barcode).
const BEAT_TICK_MIN_GAP_PX = 8;
const BEAT_TICK_HEIGHT_RATIO = 0.4;

export interface WaveformTrackProps {
  /** 0–1 normalized amplitudes. When provided, these are rendered directly.
   *  When undefined and `audioUri` is provided, the component extracts
   *  the waveform asynchronously. When both are absent, an honest flat
   *  line is rendered — never fabricated bars. */
  samples?: number[];
  /** Audio file URI for real waveform extraction. When provided and
   *  `samples` is absent, the component extracts the waveform on mount
   *  and when the URI changes. Results are cached by the extractor. */
  audioUri?: string;
  /** Number of bars to extract when using `audioUri` (default 100). */
  barCount?: number;
  trackWidth: number;
  color?: string;
  height?: number;
  /**
   * Beat-grid positions normalized 0..1 over the analyzed window
   * (GAP-EDT-07; the caller has already bound them to this lane's
   * source). Rendered as hairline ticks over the bars — decorative,
   * hidden from accessibility. Empty or absent draws nothing; they only
   * ever draw on top of real samples, never on the honest flat line.
   */
  beatMarkerPositions?: readonly number[];
}

export const WaveformTrack = React.memo(function WaveformTrack({
  samples: providedSamples,
  audioUri,
  barCount = 100,
  trackWidth,
  color,
  height = DEFAULT_HEIGHT,
  beatMarkerPositions,
}: WaveformTrackProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const barColor = color ?? colors.scrimTextSecondary;

  // ── Async waveform extraction state ──
  const [extractedSamples, setExtractedSamples] = useState<number[] | undefined>(undefined);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const handleRetryExtraction = useCallback(() => {
    setExtractError(false);
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    // If samples are provided directly, skip extraction.
    if (providedSamples) {
      setExtractedSamples(undefined);
      setIsExtracting(false);
      setExtractError(false);
      return;
    }
    if (!audioUri) {
      setExtractedSamples(undefined);
      setIsExtracting(false);
      setExtractError(false);
      return;
    }

    let cancelled = false;
    setIsExtracting(true);
    setExtractError(false);

    extractWaveform(audioUri, barCount)
      .then((data) => {
        if (!cancelled) {
          // Synthetic stand-ins (non-WAV sources can't be decoded in pure
          // JS) must never be drawn as real bars — a fake waveform shape
          // reads as real amplitude data (AGENTS.md §11). Dropping them
          // renders the honest flat-line state instead.
          setExtractedSamples(data.isSynthetic ? undefined : data.samples);
          setIsExtracting(false);
        }
      })
      .catch(() => {
        // extractWaveform already logs a warning and returns a flat fallback,
        // but guard against unexpected rejections.
        if (!cancelled) {
          setExtractedSamples(undefined);
          setIsExtracting(false);
          setExtractError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [audioUri, barCount, providedSamples, retryNonce]);

  // Use provided samples, then extracted samples, then nothing.
  const effectiveSamples = providedSamples ?? extractedSamples;
  const hasSamples = Boolean(effectiveSamples && effectiveSamples.length > 0);

  // Compute bar geometry: distribute bars evenly across the track width.
  const { barWidth, computedBarCount } = useMemo(() => {
    if (!hasSamples || trackWidth <= 0) return { barWidth: 0, computedBarCount: 0 };
    const count = effectiveSamples!.length;
    const w = Math.max(MIN_BAR_WIDTH, Math.floor((trackWidth / count) - BAR_GAP));
    return { barWidth: w, computedBarCount: count };
  }, [hasSamples, effectiveSamples, trackWidth]);

  // Beat tick x-positions (GAP-EDT-07): map normalized positions onto the
  // exact span the bars occupy — a tick annotates the audio behind it, so
  // it must land on the bar geometry, not the container padding. Greedy
  // collapse of sub-gap neighbours keeps the grid legible at any zoom;
  // positions arrive ascending from the analysis, so one pass is ordered.
  const beatTickXs = useMemo(() => {
    if (
      !beatMarkerPositions || beatMarkerPositions.length === 0
      || !hasSamples || trackWidth <= 0 || computedBarCount === 0
    ) {
      return [];
    }
    const spanPx = computedBarCount * (barWidth + BAR_GAP);
    if (!(spanPx > 0)) return [];
    const out: number[] = [];
    let lastX = -Infinity;
    for (const p of beatMarkerPositions) {
      if (!Number.isFinite(p) || p < 0 || p > 1) continue;
      const x = p * spanPx;
      if (x - lastX < BEAT_TICK_MIN_GAP_PX) continue;
      lastX = x;
      out.push(x);
    }
    return out;
  }, [beatMarkerPositions, hasSamples, trackWidth, computedBarCount, barWidth]);

  return (
    <View
      style={[
        waveStyles.container,
        {
          height: extractError ? undefined : height,
          backgroundColor: 'transparent',
        },
      ]}
      accessibilityLabel={
        isExtracting
          ? t('composer.waveformExtracting')
          : extractError
            ? t('composer.waveformError')
            : hasSamples
              ? t('composer.waveformTrack')
              : t('composer.waveformEmpty')
      }
      accessibilityHint={t('composer.waveformHint')}
    >
      {isExtracting ? (
        // ── Loading state: small spinner while extracting ──
        <View style={waveStyles.loading}>
          <ActivityIndicator size="small" color={colors.scrimTextTertiary} />
        </View>
      ) : extractError ? (
        <View style={waveStyles.errorRow}>
          <Text style={[waveStyles.errorText, { color: colors.scrimTextSecondary }]}>
            {t('composer.waveformErrorText')}
          </Text>
          <AnimatedPressable
            onPress={handleRetryExtraction}
            style={waveStyles.errorRetry}
            
            accessibilityLabel={t('composer.waveformRetry')}
            accessibilityHint={t('composer.waveformRetryHint')}
            accessibilityRole="button"
          >
            <Text style={[waveStyles.errorRetryText, { color: colors.brand }]}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      ) : hasSamples && trackWidth > 0 ? (
        <>
          {skiaAvailable ? (
            <SkiaWaveform
              samples={effectiveSamples!}
              trackWidth={trackWidth}
              trackHeight={height}
              barWidth={barWidth}
              barCount={computedBarCount}
              barGap={BAR_GAP}
              color={barColor}
            />
          ) : (
            <ViewWaveform
              samples={effectiveSamples!}
              trackWidth={trackWidth}
              trackHeight={height}
              barWidth={barWidth}
              barGap={BAR_GAP}
              color={barColor}
            />
          )}
          {beatTickXs.length > 0 ? (
            // Beat grid (GAP-EDT-07): hairline marks over the bars —
            // present only when real samples are present, decorative in
            // the a11y tree (the lane label already says what it is).
            <View pointerEvents="none" style={waveStyles.beatTicksLayer} accessibilityElementsHidden>
              {beatTickXs.map((x, i) => (
                <View
                  key={i}
                  style={{
                    position: 'absolute',
                    left: x,
                    top: 0,
                    height: `${BEAT_TICK_HEIGHT_RATIO * 100}%`,
                    width: StyleSheet.hairlineWidth,
                    backgroundColor: ScrimChrome.hairline,
                  }}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : (
        // ── Honest empty state: flat line, no label needed ──
        <View style={waveStyles.empty}>
          <View style={[waveStyles.flatLine, { backgroundColor: ScrimChrome.inactiveTrack }]} />
        </View>
      )}
    </View>
  );
});

// ── Skia implementation (native only) ───────────────────────────────────────
interface SkiaWaveformProps {
  samples: number[];
  trackWidth: number;
  trackHeight: number;
  barWidth: number;
  barCount: number;
  barGap: number;
  color: string;
}

function SkiaWaveform({
  samples,
  trackWidth,
  trackHeight,
  barWidth,
  barCount,
  barGap,
  color,
}: SkiaWaveformProps) {
  const Canvas = SkiaImports!.Canvas;
  const RoundedRect = SkiaImports!.RoundedRect;
  const cy = trackHeight / 2;
  const step = barWidth + barGap;

  // Build the bar rects once. Each bar is centered vertically; height
  // scales with the normalized amplitude (min 1px so silence is visible).
  const bars = useMemo(() => {
    const out: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < barCount; i++) {
      const amp = Math.max(0, Math.min(1, samples[i] ?? 0));
      const h = Math.max(1, amp * (trackHeight - 2));
      const x = i * step;
      const y = cy - h / 2;
      out.push({ x, y, w: barWidth, h });
    }
    return out;
  }, [samples, barCount, step, barWidth, trackHeight, cy]);

  return (
    <Canvas style={{ width: trackWidth, height: trackHeight }}>
      {bars.map((b, i) => (
        <RoundedRect
          key={i}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          r={1}
          color={color}
        />
      ))}
    </Canvas>
  );
}

// ── View-based fallback (web / skia unavailable) ────────────────────────────
interface ViewWaveformProps {
  samples: number[];
  trackWidth: number;
  trackHeight: number;
  barWidth: number;
  barGap: number;
  color: string;
}

const ViewWaveform = React.memo(function ViewWaveform({
  samples,
  trackHeight,
  barWidth,
  barGap,
  color,
}: ViewWaveformProps) {
  const cy = trackHeight / 2;
  return (
    <View style={waveStyles.barsRow}>
      {samples.map((amp, i) => {
        const clamped = Math.max(0, Math.min(1, amp));
        const h = Math.max(1, clamped * (trackHeight - 2));
        return (
          <View
            key={i}
            style={{
              width: barWidth,
              height: h,
              marginTop: cy - h / 2,
              marginRight: barGap,
              backgroundColor: color,
              borderRadius: 1,
            }}
          />
        );
      })}
    </View>
  );
});

const waveStyles = StyleSheet.create({
  container: {
    position: 'relative',
    borderRadius: RadiusRoleValue.compactControl,
    overflow: 'hidden',
    paddingHorizontal: Space.xxs,
    justifyContent: 'center',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    height: '100%',
  },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Control.row,
    flex: 1,
  },
  errorText: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    flexShrink: 1,
  },
  errorRetry: {
    minWidth: Control.hit,
    minHeight: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.xs,
  },
  errorRetryText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  flatLine: {
    position: 'absolute',
    left: Space.xs,
    right: Space.xs,
    height: FLAT_LINE_HEIGHT,
  },
  beatTicksLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
});
