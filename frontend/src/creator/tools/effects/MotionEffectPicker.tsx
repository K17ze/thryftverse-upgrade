/**
 * MotionEffectPicker — the "Motion" effect rail for media layers.
 *
 * Picks the animated transform overlay (`payload.motionEffect`) for a
 * video or image media layer: handheld wobble, zoom pulses, the swerve
 * sway, the roulette settle, ken-burns drift-zoom, and the grid-zoom
 * tiling intro — the IG `video_*.iglu` grammar expressed as transform
 * overlays, except grid-zoom which resolves as a real 3×3 grid layout
 * (see modules/thryft-media-export/src/motionEffects.ts + gridLayout.ts).
 *
 * Swatches are REAL previews: each tile plays the layer's own media
 * thumbnail through the shared `evaluateMotionEffect` on a ~2.4s loop,
 * so the author sees the actual curve — not an icon pretending. The
 * evaluation runs on the JS thread per RAF tick (the shared evaluator is
 * a remote call in worklet space — it must not run inside
 * useAnimatedStyle; the same constraint documented in LayerRenderer).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Image as ExpoImage } from 'expo-image';
import {
  FontFamily,
  FontSize,
  Radius,
  Space,
  Stroke,
  Control,
} from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { withAlpha } from '../../../utils/color';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { CreatorSlider } from '../../controls/CreatorSlider';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  evaluateMotionEffect,
  MOTION_EFFECT_IDS,
  type MotionEffectId,
} from '../../../../modules/thryft-media-export/src/motionEffects';
import {
  GRID_ZOOM_SIZE,
  gridZoomPatternScale,
} from '../../../../modules/thryft-media-export/src/gridLayout';

// ── Catalog ─────────────────────────────────────────────────────────

export interface MotionEffectPreset {
  id: MotionEffectId;
  name: string;
  /** i18n key (creator.effects.motion.preset.*.name) resolved at render. */
  nameKey: string;
  accessibilityLabel: string;
  /** i18n key (creator.effects.motion.preset.*.desc) resolved at render. */
  a11yKey: string;
}

/** Display order — still-photo-friendly ken-burns leads, then the video
 *  grammar in IG's signature order. `name`/`accessibilityLabel` stay
 *  English catalog data; the keys carry the chrome copy. */
export const MOTION_EFFECT_PRESETS: MotionEffectPreset[] = [
  { id: 'handheld', name: 'Handheld', nameKey: 'effects.motion.preset.handheld.name', accessibilityLabel: 'Handheld camera wobble', a11yKey: 'effects.motion.preset.handheld.desc' },
  { id: 'ken-burns', name: 'Ken Burns', nameKey: 'effects.motion.preset.kenBurns.name', accessibilityLabel: 'Slow drift and zoom', a11yKey: 'effects.motion.preset.kenBurns.desc' },
  { id: 'zoom-blur', name: 'Zoom Burst', nameKey: 'effects.motion.preset.zoomBlur.name', accessibilityLabel: 'Beat-synced zoom pulses', a11yKey: 'effects.motion.preset.zoomBlur.desc' },
  { id: 'swerve', name: 'Swerve', nameKey: 'effects.motion.preset.swerve.name', accessibilityLabel: 'Swaying sweep with rotation', a11yKey: 'effects.motion.preset.swerve.desc' },
  { id: 'roulette', name: 'Roulette', nameKey: 'effects.motion.preset.roulette.name', accessibilityLabel: 'Oscillating spin that settles', a11yKey: 'effects.motion.preset.roulette.desc' },
  { id: 'grid-zoom', name: 'Grid Zoom', nameKey: 'effects.motion.preset.gridZoom.name', accessibilityLabel: 'Opens as a 3x3 grid and zooms into the centre cell', a11yKey: 'effects.motion.preset.gridZoom.desc' },
];

/** Loop window for swatch playback — long enough to read each curve,
 *  short enough to compare across tiles. */
const PREVIEW_LOOP_MS = 2400;
/** Swatch edge length in pt (the Lightroom rail grammar). */
const THUMB_SIZE = 56;

// ── Animated swatch ─────────────────────────────────────────────────

interface MotionEffectThumbProps {
  sourceUri: string;
  effectId: MotionEffectId;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  name: string;
}

function MotionEffectThumb({
  sourceUri,
  effectId,
  selected,
  onPress,
  accessibilityLabel,
  name,
}: MotionEffectThumbProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const reducedMotion = useReducedMotion();
  const [progressMs, setProgressMs] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);

  // JS-thread RAF loop: evaluates the shared curve per frame. Honours the
  // OS reduce-motion flag — the swatch freezes at its rest pose (which is
  // what reduced-motion export consumers show anyway).
  useEffect(() => {
    if (reducedMotion) return;
    lastTickRef.current = performance.now();
    const tick = () => {
      const now = performance.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      setProgressMs((prev) => (prev + delta) % PREVIEW_LOOP_MS);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [reducedMotion]);

  const motion = evaluateMotionEffect(
    { id: effectId, intensity: 1 },
    progressMs,
    PREVIEW_LOOP_MS,
    `preview_${effectId}`,
  );

  // grid-zoom is a LAYOUT, not a transform — the transform overlay is
  // identity by design (evaluateMotionEffect returns rest). The swatch
  // plays the real iglu beat instead: the media tiles into a 3×3 grid
  // and zooms into the centre cell over the fixedIntro's 750 ms —
  // the same view-grid + centre-zoom grammar the editor's poster-frame
  // degrade uses (`gridZoomPatternScale`, size·s container zoom).
  const isGridZoom = effectId === 'grid-zoom';
  const gzZoom = isGridZoom
    ? GRID_ZOOM_SIZE * gridZoomPatternScale(progressMs)
    : 1;
  const gzCell = THUMB_SIZE / GRID_ZOOM_SIZE;

  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={selected ? t('effects.appliedHint') : t('effects.motion.selectHint', { name })}
      style={styles.touch}
    >
      <View
        style={[
          styles.thumbWrap,
          {
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            borderRadius: Radius.md,
            borderColor: selected ? colors.brand : 'transparent',
            borderWidth: selected ? Stroke.emphasis : 0,
            backgroundColor: selected ? withAlpha(colors.brand, 0.15) : colors.surfaceAlt,
          },
        ]}
      >
        {isGridZoom ? (
          <View
            style={{
              position: 'absolute',
              left: THUMB_SIZE / 2 - (THUMB_SIZE * gzZoom) / 2,
              top: THUMB_SIZE / 2 - (THUMB_SIZE * gzZoom) / 2,
              width: THUMB_SIZE * gzZoom,
              height: THUMB_SIZE * gzZoom,
            }}
          >
            {Array.from({ length: GRID_ZOOM_SIZE * GRID_ZOOM_SIZE }, (_, i) => (
              sourceUri ? (
                <ExpoImage
                  key={i}
                  source={{ uri: sourceUri }}
                  style={{
                    position: 'absolute',
                    left: (i % GRID_ZOOM_SIZE) * gzCell * gzZoom,
                    top: Math.floor(i / GRID_ZOOM_SIZE) * gzCell * gzZoom,
                    width: gzCell * gzZoom + 0.5,
                    height: gzCell * gzZoom + 0.5,
                  }}
                  contentFit="cover"
                />
              ) : (
                <View
                  key={i}
                  style={{
                    position: 'absolute',
                    left: (i % GRID_ZOOM_SIZE) * gzCell * gzZoom,
                    top: Math.floor(i / GRID_ZOOM_SIZE) * gzCell * gzZoom,
                    width: gzCell * gzZoom + 0.5,
                    height: gzCell * gzZoom + 0.5,
                    backgroundColor: colors.surfaceAlt,
                  }}
                />
              )
            ))}
          </View>
        ) : (
          <View
            style={{
              width: '100%',
              height: '100%',
              transform: [
                { translateX: motion.dx * THUMB_SIZE },
                { translateY: motion.dy * THUMB_SIZE },
                { rotate: `${motion.rotationDeg}deg` },
                { scale: motion.scale },
              ],
            }}
          >
            {sourceUri ? (
              <ExpoImage
                source={{ uri: sourceUri }}
                style={{ width: '100%', height: '100%' }}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.placeholder, { backgroundColor: colors.surfaceAlt }]} />
            )}
          </View>
        )}
      </View>
      <Text
        style={[
          styles.label,
          {
            color: selected ? colors.textSecondary : colors.textMuted,
            fontFamily: FontFamily.regular,
          },
        ]}
        numberOfLines={1}
      >
        {name}
      </Text>
    </AnimatedPressable>
  );
}

// ── Picker rail ─────────────────────────────────────────────────────

export interface MotionEffectPickerProps {
  /** Media thumbnail for the swatches — poster frame for video, the
   *  image itself for photos (empty string renders a flat tile). */
  sourceUri: string;
  /** Currently applied effect id, or null for none. */
  selectedId: MotionEffectId | null;
  /** Applied intensity 0..1 (defaults to 1). */
  intensity: number;
  /** Commits a selection; null clears the effect. */
  onSelect: (id: MotionEffectId | null) => void;
  /** Live intensity change (no history entry). */
  onIntensityChange?: (value: number) => void;
  /** Committed intensity change (one history entry). */
  onIntensityCommit?: (value: number) => void;
}

export function MotionEffectPicker({
  sourceUri,
  selectedId,
  intensity,
  onSelect,
  onIntensityChange,
  onIntensityCommit,
}: MotionEffectPickerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const handleSelect = useCallback(
    (id: MotionEffectId | null) => {
      if (!reducedMotion) haptic.light();
      onSelect(id);
    },
    [haptic, onSelect, reducedMotion],
  );

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        style={styles.scroll}
        accessibilityLabel={t('effects.motion.railA11y')}
        accessibilityHint={t('effects.motion.railHint')}
      >
        {/* "None" — Lightroom crossed-circle grammar, same as the filter rail. */}
        <AnimatedPressable
          onPress={() => handleSelect(null)}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedId === null }}
          accessibilityLabel={t('effects.motion.noneA11y')}
          accessibilityHint={t('effects.motion.noneHint')}
          style={styles.touch}
        >
          <View
            style={[
              styles.thumbWrap,
              {
                width: THUMB_SIZE,
                height: THUMB_SIZE,
                borderRadius: Radius.md,
                borderColor: selectedId === null ? colors.brand : 'transparent',
                borderWidth: selectedId === null ? Stroke.emphasis : 0,
                backgroundColor: selectedId === null ? withAlpha(colors.brand, 0.15) : 'transparent',
              },
            ]}
          >
            <View style={styles.noneGlyph}>
              <AppIcon
                name="closeCircle"
                size={IconSize.xl}
                color={selectedId === null ? 'brand' : 'textMuted'}
                opticalCenter={true}
                accessible={false}
              />
            </View>
          </View>
          <Text
            style={[
              styles.label,
              {
                color: selectedId === null ? colors.textSecondary : colors.textMuted,
                fontFamily: FontFamily.regular,
              },
            ]}
            numberOfLines={1}
          >
            {t('effects.motion.none')}
          </Text>
        </AnimatedPressable>
        {MOTION_EFFECT_PRESETS.map((preset) => (
          <MotionEffectThumb
            key={preset.id}
            sourceUri={sourceUri}
            effectId={preset.id}
            selected={selectedId === preset.id}
            onPress={() => handleSelect(preset.id)}
            accessibilityLabel={t(preset.a11yKey)}
            name={t(preset.nameKey)}
          />
        ))}
      </ScrollView>

      {/* Intensity slider — same grammar as the filter rail. */}
      {selectedId && onIntensityChange && (
        <View style={styles.sliderWrap}>
          <CreatorSlider
            value={intensity}
            min={0}
            max={1}
            step={0.01}
            onValueChange={onIntensityChange}
            onCommit={onIntensityCommit ?? (() => {})}
            accessibilityLabel={t('effects.motion.sliderA11y')}
            accessibilityHint={t('effects.motion.sliderHint')}
            hapticAtNeutral
          />
        </View>
      )}
    </View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flexGrow: 0,
    backgroundColor: 'transparent',
  },
  scroll: {
    flexGrow: 0,
    backgroundColor: 'transparent',
  },
  content: {
    paddingHorizontal: Space.md,
    gap: Space.xs,
    alignItems: 'flex-start',
  },
  touch: {
    alignItems: 'center',
    minWidth: Control.hit,
    minHeight: Control.row,
    justifyContent: 'center',
  },
  thumbWrap: {
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  noneGlyph: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    flex: 1,
  },
  label: {
    fontSize: FontSize.micro + 1,
    lineHeight: FontSize.micro + 4,
    textAlign: 'center',
    marginTop: Space.xs,
  },
  sliderWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
});
