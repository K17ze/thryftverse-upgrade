/**
 * CreatorColorPicker — the shared professional color picker for the
 * Thryftverse creator editor.
 *
 * Per spec 04_COLOR_SYSTEM_ZERO_GAP §2:
 *
 * Compact row mode:
 * - current color well;
 * - recent/project swatches;
 * - eyedropper;
 * - exact HEX field.
 *
 * Expanded panel mode:
 * - two-dimensional saturation/value plane;
 * - hue slider;
 * - alpha slider;
 * - HEX;
 * - RGB values;
 * - HSL/HSV under Advanced;
 * - recents;
 * - project palette;
 * - palette extracted from current media.
 *
 * History semantics (spec §12):
 * - Dragging hue/SV/alpha = transient preview. One history entry on gesture end.
 * - Typing HEX = commit on valid submit/blur.
 *
 * Quality requirements (AGENTS.md §4, §13):
 * - 44pt minimum touch targets on all interactive elements.
 * - Press feedback (scale 0.97 + opacity).
 * - Haptic on commit.
 * - Accessibility labels on all controls.
 * - Smooth 60fps gestures via Reanimated worklets.
 * - No PanResponder — use RNGH.
 * - Deterministic color serialization.
 * - Invalid colors never enter persisted state.
 * - One undo entry per committed color choice.
 */
import React, { useState, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  useWindowDimensions,
  ViewStyle } from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { SVPlane } from './SVPlane';
import { HueSlider } from './HueSlider';
import { AlphaSlider } from './AlphaSlider';
import { HexColorField } from './HexColorField';
import { NumericColorFields } from './NumericColorFields';
import { Eyedropper } from './Eyedropper';
import { RecentColors } from './RecentColors';
import { ProjectPalette } from './ProjectPalette';
import {
  rgbToHsv,
  hsvToRgb,
  withAlpha,
  normalize,
  toHexString,
  toRgbaString } from './ColorMath';
import type {
  CreatorColor,
  HSV,
  RecentColor,
  ProjectPaletteEntry } from './ColorTypes';



// ── Props ────────────────────────────────────────────────────────────
export interface CreatorColorPickerProps {
  /** Current color value (controlled) */
  color: CreatorColor;
  /** Transient change — does NOT create an undo entry */
  onChange: (color: CreatorColor) => void;
  /** Commit — creates one undo entry */
  onCommit: (color: CreatorColor) => void;
  /** Display mode: 'compact' row or 'expanded' panel */
  mode?: 'compact' | 'expanded';
  /**
   * Controlled inline expansion. The Look colour sheet uses this so the
   * sheet host, rather than the picker, owns the open/closed decision.
   * When omitted, compact callers retain their existing inline behaviour.
   */
  expanded?: boolean;
  /** Called when an uncontrolled compact picker requests expansion changes. */
  onExpandedChange?: (expanded: boolean) => void;
  /** Recent colors from useCreatorColorHistory */
  recents?: RecentColor[];
  /** Project palette derived from the composition document */
  projectPalette?: ProjectPaletteEntry[];
  /** Media URIs for eyedropper and media palette */
  mediaUris?: string[];
  /**
   * The composition media for the spatial eyedropper. When provided (and
   * Skia is available) the eyedropper trigger opens a full-screen pixel
   * sampler over this media; when absent the eyedropper keeps its
   * palette-swatch behaviour. `frameMs` is the currently displayed frame
   * time for video sources.
   */
  samplingSource?: import('./Eyedropper').SamplingSource;
  /** Called when a color is committed and should be added to recents */
  onCommitRecent?: (color: CreatorColor) => void;
  /** Style override */
  style?: ViewStyle | ViewStyle[];
  /** Accessibility label for the picker */
  accessibilityLabel?: string;
  /** Accessibility hint for the picker */
  accessibilityHint?: string;
}

// ── Component ────────────────────────────────────────────────────────
export function CreatorColorPicker({
  color,
  onChange,
  onCommit,
  mode = 'compact',
  expanded,
  onExpandedChange,
  recents = [],
  projectPalette = [],
  mediaUris = [],
  samplingSource,
  onCommitRecent,
  style,
  accessibilityLabel,
  accessibilityHint }: CreatorColorPickerProps) {
  const { t } = useAppTranslation('creator');
  const resolvedLabel = accessibilityLabel ?? t('color.picker');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const SV_PLANE_SIZE = Math.min(screenWidth - Space.xl, 280);
  const SLIDER_WIDTH = SV_PLANE_SIZE;
  const styles = usePickerStyles(colors);

  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(mode === 'expanded');
  const isExpansionControlled = expanded !== undefined;
  const isExpanded = expanded ?? uncontrolledExpanded;
  const setExpanded = useCallback((next: boolean) => {
    if (!isExpansionControlled) {
      setUncontrolledExpanded(next);
    }
    onExpandedChange?.(next);
  }, [isExpansionControlled, onExpandedChange]);
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(color));

  // Sync HSV when color changes externally (e.g. from recents, HEX, or project palette)
  useEffect(() => {
    const newHsv = rgbToHsv(color);
    setHsv(newHsv);
  }, [color]);

  // ── Commit helpers ─────────────────────────────────────────────────

  const commitColor = useCallback((newColor: CreatorColor) => {
    const normalized = normalize(newColor);
    haptic.light();
    onCommit(normalized);
    onCommitRecent?.(normalized);
  }, [haptic, onCommit, onCommitRecent]);

  // ── SV plane handlers ──────────────────────────────────────────────

  const handleSVChange = useCallback((newHsv: HSV) => {
    setHsv(newHsv);
    const rgb = hsvToRgb(newHsv, color.a);
    onChange(rgb);
  }, [color.a, onChange]);

  const handleSVCommit = useCallback((newHsv: HSV) => {
    setHsv(newHsv);
    const rgb = hsvToRgb(newHsv, color.a);
    commitColor(rgb);
  }, [color.a, commitColor]);

  // ── Hue slider handlers ────────────────────────────────────────────

  const handleHueChange = useCallback((hue: number) => {
    const newHsv = { ...hsv, h: hue };
    setHsv(newHsv);
    const rgb = hsvToRgb(newHsv, color.a);
    onChange(rgb);
  }, [hsv, color.a, onChange]);

  const handleHueCommit = useCallback((hue: number) => {
    const newHsv = { ...hsv, h: hue };
    setHsv(newHsv);
    const rgb = hsvToRgb(newHsv, color.a);
    commitColor(rgb);
  }, [hsv, color.a, commitColor]);

  // ── Alpha slider handlers ──────────────────────────────────────────

  const handleAlphaChange = useCallback((alpha: number) => {
    const newColor = withAlpha(color, alpha);
    onChange(newColor);
  }, [color, onChange]);

  const handleAlphaCommit = useCallback((alpha: number) => {
    const newColor = withAlpha(color, alpha);
    commitColor(newColor);
  }, [color, commitColor]);

  // ── HEX field handler ──────────────────────────────────────────────

  const handleHexCommit = useCallback((newColor: CreatorColor) => {
    commitColor(newColor);
  }, [commitColor]);

  // ── Numeric field handler ──────────────────────────────────────────

  const handleNumericCommit = useCallback((newColor: CreatorColor) => {
    commitColor(newColor);
  }, [commitColor]);

  // ── Swatch pick handlers ───────────────────────────────────────────

  const handlePickColor = useCallback((picked: CreatorColor) => {
    commitColor(picked);
  }, [commitColor]);

  // ── Eyedropper handler ─────────────────────────────────────────────

  const handleEyedropperPick = useCallback((picked: CreatorColor) => {
    commitColor(picked);
  }, [commitColor]);

  // ── Current color display ──────────────────────────────────────────

  const currentHex = toHexString(color).toUpperCase();
  const currentColorRgba = toRgbaString(color);

  // ── Compact mode ───────────────────────────────────────────────────

  if (!isExpanded) {
    return (
      <View style={[styles.compactContainer, style]}>
        {/* Color well + expand button */}
        <View style={styles.compactRow}>
          <AnimatedPressable
            onPress={() => {
              haptic.selection();
              setExpanded(true);
            }}
            style={[
              styles.colorWell,
              { backgroundColor: currentColorRgba },
            ]}
            accessibilityLabel={t('color.currentColor', { hex: currentHex })}
            accessibilityHint={t('color.showPickerHint')}
            accessibilityRole="button"
          >
            <View />
          </AnimatedPressable>

          <HexColorField
            color={color}
            onCommit={handleHexCommit}
            style={styles.compactHexField}
          />

          <Eyedropper
            mediaUris={mediaUris}
            onPick={handleEyedropperPick}
            samplingSource={samplingSource}
            style={styles.compactEyedropper}
          />

          <AnimatedPressable
            onPress={() => {
              haptic.selection();
              setExpanded(true);
            }}
            style={styles.expandBtn}
            accessibilityLabel={t('color.expandPicker')}
            accessibilityHint={t('color.showPickerHint')}
            accessibilityRole="button"
          >
            <AppIcon name="chevron-down-outline" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
        </View>

        {/* Recents row */}
        {recents.length > 0 && (
          <RecentColors
            recents={recents}
            onPick={handlePickColor}
          />
        )}

        {/* Project palette row */}
        {projectPalette.length > 0 && (
          <ProjectPalette
            palette={projectPalette}
            onPick={handlePickColor}
          />
        )}
      </View>
    );
  }

  // ── Expanded mode ──────────────────────────────────────────────────

  return (
    <View style={[styles.expandedContainer, style]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.expandedContent}
        accessibilityLabel={resolvedLabel}
        accessibilityHint={accessibilityHint}
      >
        {/* SV plane */}
        <SVPlane
          hsv={hsv}
          size={SV_PLANE_SIZE}
          onChange={handleSVChange}
          onCommit={handleSVCommit}
        />

        {/* Hue slider */}
        <HueSlider
          hue={hsv.h}
          width={SLIDER_WIDTH}
          onChange={handleHueChange}
          onCommit={handleHueCommit}
        />

        {/* Alpha slider */}
        <AlphaSlider
          alpha={color.a}
          color={color}
          width={SLIDER_WIDTH}
          onChange={handleAlphaChange}
          onCommit={handleAlphaCommit}
        />

        {/* HEX + RGB fields */}
        <View style={styles.fieldsRow}>
          <HexColorField
            color={color}
            onCommit={handleHexCommit}
            style={styles.hexField}
          />
        </View>

        <NumericColorFields
          color={color}
          onCommit={handleNumericCommit}
        />

        {/* Eyedropper */}
        <Eyedropper
          mediaUris={mediaUris}
          onPick={handleEyedropperPick}
          samplingSource={samplingSource}
        />

        {/* Recents */}
        {recents.length > 0 && (
          <RecentColors
            recents={recents}
            onPick={handlePickColor}
          />
        )}

        {/* Project palette */}
        {projectPalette.length > 0 && (
          <ProjectPalette
            palette={projectPalette}
            onPick={handlePickColor}
          />
        )}

        {/* Inline callers can collapse the picker. A controlled host supplies
            its own labelled surface close control instead. */}
        {!isExpansionControlled && (
          <AnimatedPressable
            onPress={() => {
              haptic.selection();
              setExpanded(false);
            }}
            style={styles.collapseBtn}
            accessibilityLabel={t('color.collapsePicker')}
            accessibilityHint={t('color.hidePickerHint')}
            accessibilityRole="button"
          >
            <AppIcon name="chevron-up-outline" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
        )}
      </ScrollView>
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
function usePickerStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        compactContainer: {
          gap: Space.sm },
        compactRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          minHeight: Control.row },
        colorWell: {
          width: 44,
          height: 44,
          borderRadius: Radius.md,
          borderWidth: Stroke.hairline,
          borderColor: colors.borderSubtle,
          overflow: 'hidden' },
        compactHexField: {
          flex: 1 },
        compactEyedropper: {},
        expandBtn: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        expandedContainer: {
          gap: Space.sm },
        expandedContent: {
          gap: Space.sm,
          paddingVertical: Space.xs },
        fieldsRow: {
          flexDirection: 'row',
          gap: Space.sm,
          alignItems: 'flex-end' },
        hexField: {
          flex: 1 },
        collapseBtn: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'center' } }),
    [colors],
  );
}
