/**
 * Eyedropper — the color sampling tool for the CreatorColorPicker
 * (spec 04_COLOR_SYSTEM_ZERO_GAP §3).
 *
 * ── What ships ──
 * With a `samplingSource` the trigger opens the full-screen spatial sampler
 * (`SpatialSampler`): the decoded image — or, for video, the frame currently
 * displayed at the playhead — under a magnifying loupe, one commit per
 * release, palette swatches as the always-present a11y fallback.
 *
 * Without a sampling source the component keeps its historical behaviour:
 * an inline panel of dominant-colour swatches extracted from the media (the
 * spec's accessibility alternative path). Hosts that have not wired a
 * sampling source still get that panel, unchanged.
 *
 * ── Skia resolution ──
 * Skia is resolved here, not imported statically: this module sits on the
 * color chain that tests and Skia-less surfaces load, and a static import
 * would break them (the native module needs TurboModuleRegistry). The
 * bundle path resolves synchronously through `require` (the MediaPalette
 * pattern); elsewhere an async dynamic import stands in, and the trigger
 * degrades to the palette path until — or unless — it resolves. The
 * sampler mounts only once the namespace exists, which is what keeps
 * `useVideo` inside SpatialSampler an unconditional hook call.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  ViewStyle,
} from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../controls/CreatorGlyph';
import { Space, Radius, Typography, Stroke, Control, HitSlop, IconGrammar } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { extractMediaPalette, fallbackPalette } from './MediaPalette';
import { toHexString } from './ColorMath';
import { SpatialSampler } from './SpatialSampler';
import type { SamplingSource } from './spatialSampling';
import type { CreatorColor, MediaPaletteEntry } from './ColorTypes';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// Type-only: erased at runtime, so this module never reaches the native
// Skia runtime through a harness that lacks it.
type SkiaModule = typeof import('@shopify/react-native-skia');

/** Synchronous namespace resolution for the bundle path (Metro/CommonJS).
 *  Returns null wherever `require` is unavailable or the native module is
 *  not loadable — the caller then tries the async path. */
function loadSkiaSync(): SkiaModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod: unknown = require('@shopify/react-native-skia');
    if (mod && typeof mod === 'object' && 'Skia' in mod) {
      return mod as SkiaModule;
    }
    return null;
  } catch {
    return null;
  }
}

// Re-exported so existing `from './Eyedropper'` import sites keep working.
export type { SamplingSource };

interface EyedropperProps {
  /** Media URIs for the palette-swatch path (dominant-colour extraction). */
  mediaUris: string[];
  /** Called when a color is picked — spatially or from the palette. */
  onPick: (color: CreatorColor) => void;
  /**
   * The composition media for the spatial sampler. When absent the
   * eyedropper keeps its palette-panel behaviour.
   */
  samplingSource?: SamplingSource;
  /** Style override */
  style?: ViewStyle | ViewStyle[];
}

// ── Component ────────────────────────────────────────────────────────
export function Eyedropper({ mediaUris, onPick, samplingSource, style }: EyedropperProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const styles = useEyedropperStyles(colors);

  // ── Skia resolution: sync in the bundle, async elsewhere ───────────
  const [skiaNamespace, setSkiaNamespace] = useState<SkiaModule | null>(() => loadSkiaSync());
  useEffect(() => {
    if (skiaNamespace) return;
    let cancelled = false;
    void import('@shopify/react-native-skia')
      .then((mod) => {
        if (!cancelled && mod && typeof mod === 'object' && 'Skia' in mod) {
          setSkiaNamespace(mod as SkiaModule);
        }
      })
      .catch(() => {
        // Skia-less environment: the palette path serves. Honest
        // degradation, never a fabricated sampler.
      });
    return () => { cancelled = true; };
  }, [skiaNamespace]);

  // ── Palette-panel state (no sampling source — historical path) ────
  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [palette, setPalette] = useState<MediaPaletteEntry[]>([]);

  // ── Spatial sampler state ──────────────────────────────────────────
  const [samplerOpen, setSamplerOpen] = useState(false);
  const canSampleSpatially = Boolean(samplingSource && skiaNamespace);

  const closeSampler = useCallback(() => {
    setSamplerOpen(false);
  }, []);

  const handleActivate = useCallback(async () => {
    haptic.light();
    setActive(true);

    if (mediaUris.length === 0) {
      // No media — show fallback palette
      setPalette(fallbackPalette());
      return;
    }

    setLoading(true);
    try {
      // Extract from the first available media URI
      const extracted = await extractMediaPalette(mediaUris[0]!);
      setPalette(extracted.length > 0 ? extracted : fallbackPalette());
    } catch {
      setPalette(fallbackPalette());
    } finally {
      setLoading(false);
    }
  }, [mediaUris, haptic]);

  const handlePalettePick = useCallback((color: CreatorColor) => {
    haptic.light();
    onPick(color);
  }, [haptic, onPick]);

  const handleCancel = useCallback(() => {
    haptic.selection();
    setActive(false);
    setPalette([]);
  }, [haptic]);

  // ── Render ─────────────────────────────────────────────────────────
  if (samplerOpen && samplingSource && skiaNamespace) {
    return (
      <SpatialSampler
        skia={skiaNamespace}
        source={samplingSource}
        onPick={onPick}
        onClose={closeSampler}
      />
    );
  }

  if (!samplerOpen) {
    // With a sampling source the trigger opens the spatial sampler; the
    // glyph and label name that outcome. Without one the trigger opens
    // the palette panel, exactly as before.
    if (canSampleSpatially && samplingSource) {
      return (
        <AnimatedPressable
          onPress={() => {
            haptic.light();
            setSamplerOpen(true);
          }}
          style={StyleSheet.flatten([styles.trigger, style])}
          accessibilityLabel={t('color.sampleColor')}
          accessibilityHint={t('color.sampleColorHint')}
          accessibilityRole="button"
        >
          <CreatorGlyph name="eyedropper" size={IconGrammar.standard} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
        </AnimatedPressable>
      );
    }
    if (!active) {
      return (
        <AnimatedPressable
          onPress={handleActivate}
          style={StyleSheet.flatten([styles.trigger, style])}
          accessibilityLabel={t('color.eyedropper')}
          accessibilityHint={t('color.eyedropperHint')}
          accessibilityRole="button"
        >
          {/* Truthfulness: without a sampling source this control opens a
              dominant-colour swatch panel, not a spatial pixel sampler. The
              palette glyph and EN label name the real outcome (REA parity
              NEW-3). */}
          <CreatorGlyph name="palette" size={IconGrammar.standard} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
        </AnimatedPressable>
      );
    }
    return (
      <PalettePanel
        loading={loading}
        palette={palette}
        onPick={handlePalettePick}
        onCancel={handleCancel}
        style={style}
      />
    );
  }

  // samplerOpen but no source/namespace resolved yet — render nothing
  // rather than a dead surface. (Unreachable in practice: the trigger only
  // opens when both exist.)
  return null;
}

// ── Inline palette panel (historical path, unchanged behaviour) ──────
function PalettePanel(props: {
  loading: boolean;
  palette: MediaPaletteEntry[];
  onPick: (color: CreatorColor) => void;
  onCancel: () => void;
  style?: ViewStyle | ViewStyle[];
}) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const styles = useEyedropperStyles(colors);
  return (
    <View style={[styles.panel, props.style]}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>{t('color.pickFromMedia')}</Text>
        <AnimatedPressable
          onPress={props.onCancel}
          hitSlop={HitSlop.around(IconGrammar.metadata)}
          accessibilityLabel={t('color.closeEyedropper')}
          accessibilityHint={t('color.closeEyedropperHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="close" size="sm" color="textSecondary" decorative />
        </AnimatedPressable>
      </View>

      {props.loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={styles.loadingText}>{t('color.extractingColors')}</Text>
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.swatchRow}
        >
          {props.palette.map((entry, index) => (
            <AnimatedPressable
              key={`eyedropper-${index}`}
              onPress={() => props.onPick(entry.color)}
              style={[
                styles.swatch,
                { backgroundColor: toHexString(entry.color) },
              ]}
              accessibilityLabel={t('color.pickColor', { hex: toHexString(entry.color).toUpperCase() })}
              accessibilityHint={t('color.pickThisColorHint')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(Control.chrome)}
            />
          ))}
          {props.palette.length === 0 && (
            <Text style={styles.emptyText}>{t('color.noColorsExtracted')}</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
function useEyedropperStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        trigger: {
          width: Control.hit,
          height: Control.hit,
          borderRadius: Radius.md,
          borderWidth: Stroke.standard,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center' },
        panel: {
          gap: Space.sm },
        panelHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between' },
        panelTitle: {
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.meta.size,
          color: colors.textPrimary },
        loadingContainer: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          paddingVertical: Space.sm },
        loadingText: {
          fontFamily: Typography.family.regular,
          fontSize: TypographyV2.meta.size,
          color: colors.textSecondary },
        swatchRow: {
          gap: Space.xs,
          paddingVertical: Space.xs },
        swatch: {
          width: 36,
          height: 36,
          borderRadius: Radius.md,
          borderWidth: Stroke.hairline,
          borderColor: 'rgba(0,0,0,0.1)' },
        emptyText: {
          fontFamily: Typography.family.regular,
          fontSize: TypographyV2.meta.size,
          color: colors.textMuted } }),
    [colors],
  );
}
