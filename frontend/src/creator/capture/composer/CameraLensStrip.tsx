import React, { useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Space,
  FontFamily,
  FontSize,
  Control } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CAMERA_EFFECTS, cameraEffectLabelKey } from './../camera/CameraEffectBar';
import type { CameraEffectId } from '../../core/camera/cameraEffects';
import { CameraLensPreview } from './../camera/CameraLensPreview';
import { SHUTTER_SIZE } from './../camera/ShutterButton';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── CameraLensStrip ──────────────────────────────────────────────────
// The per-shutter effect strip (Snap 01-launch.xml: lenses_camera_carousel
// tiles run from the shutter's right edge off-screen — [694,1931]→[1034,
// 2088] beside a centered shutter). It renders the same canonical effect
// set (CAMERA_EFFECTS) and the same selection handler as the effects row
// inside CaptureToolsSheet — one selection, two surfaces — so nothing
// here is a second source of truth.
//
// Tiles are real effect previews (CameraLensPreview — the swatch graded
// through the canonical LUT pipeline), not icon glyphs: Snap's carousel
// shows the look itself. Selected tile enlarges with a scrim-white ring
// and carries the only label. 44pt+ touch targets per AGENTS.md §4.

// Snap's strip tiles measure ~48dp beside a ~78dp shutter; the selected
// tile enlarges to ~56dp — kept one step under the shutter so the shutter
// stays the dominant control.
const LENS_TILE = 48;
const LENS_TILE_SELECTED = 56;
// Room reserved under the disc for the selected tile's label — counted
// into every tile's fixed touch height so unselected tiles stay on the
// same disc midline without drawing invisible text.
const LABEL_SLOT = FontSize.micro + Space.xs;
const TILE_TOUCH_HEIGHT = LENS_TILE_SELECTED + LABEL_SLOT;

/** Leading-edge gap between the shutter's right edge and the first tile
 *  (the spec'd ≥8dp clearance). */
export const LENS_STRIP_GAP = Space.sm;

/**
 * The strip's left inset in dp, measured from the screen's left edge:
 * screen centre + half the shutter + the gap.
 *
 * Why a numeric anchor: Yoga resolves `left: '50%'` on an absolute child
 * against the parent's *inner* (content-box) size under the
 * AbsolutePercentAgainstInnerSize errata — on the measured 411.4dp-wide
 * bar that placed the strip's first tile at 603px instead of the intended
 * 666px, overlapping the shutter. A numeric `left` is applied from the
 * containing block's border edge (AbsoluteLayout.cpp) regardless of the
 * bottom bar's paddingHorizontal, so this value is stable across devices.
 */
export function lensStripLeft(
  screenWidthDp: number,
  shutterSizeDp: number = SHUTTER_SIZE,
  gapDp: number = LENS_STRIP_GAP,
): number {
  return screenWidthDp / 2 + shutterSizeDp / 2 + gapDp;
}

export interface CameraLensStripProps {
  /** The currently active effect. */
  activeEffect: CameraEffectId;
  /** Called when the user selects an effect. */
  onSelectEffect: (effect: CameraEffectId) => void;
  /** Whether the strip is disabled (e.g. during recording). */
  disabled?: boolean;
}

export function CameraLensStrip({
  activeEffect,
  onSelectEffect,
  disabled = false }: CameraLensStripProps): React.ReactElement {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = React.useMemo(() => createStyles(), []);

  const handleSelect = useCallback(
    (effect: CameraEffectId) => {
      haptic.selection();
      onSelectEffect(effect);
    },
    [haptic, onSelectEffect],
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      {CAMERA_EFFECTS.map((effect) => {
        const selected = activeEffect === effect.id;
        const label = t(`camera.${cameraEffectLabelKey(effect.id)}`);
        return (
          <AnimatedPressable
            key={effect.id}
            onPress={() => handleSelect(effect.id)}
            disabled={disabled}
            style={[
              styles.tileTouch,
              disabled && styles.tileDisabled,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={t('camera.effectA11y', { name: label })}
            accessibilityHint={
              selected
                ? t('camera.effectActiveHint')
                : t('camera.effectHint', { name: label })
            }
            testID={`camera-lens-${effect.id}`}
          >
            {/* Disc slot — fixed LENS_TILE_SELECTED so the 48 and 56 discs
                share one midline across selected and unselected tiles. */}
            <View style={styles.discSlot}>
              <CameraLensPreview
                effect={effect.id}
                size={selected ? LENS_TILE_SELECTED : LENS_TILE}
                ringColor={selected ? colors.scrimTextPrimary : undefined}
              />
            </View>
            {/* Selected-only label — Snap's strip shows the active lens
                name ("Original Lens"), never a label under every tile.
                Unselected tiles render no text at all; the fixed touch
                height reserves the slot so the midline never moves. */}
            {selected && (
              <Text
                style={[
                  styles.tileLabel,
                  { color: colors.scrimTextPrimary },
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
            )}
          </AnimatedPressable>
        );
      })}
    </ScrollView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

function createStyles() {
  return StyleSheet.create({
    scrollContent: {
      // Content starts flush against the strip's leading edge — the
      // container is positioned so the first tile sits beside the shutter
      // (Snap geometry), and the row clips off the screen's right edge.
      gap: Space.smMd,
      paddingRight: Space.smMd,
      alignItems: 'center' },
    tileTouch: {
      // Fixed height for every tile — the label slot is always reserved
      // so only the selected tile needs to draw text, and every disc
      // shares one vertical midline.
      height: TILE_TOUCH_HEIGHT,
      minWidth: Control.hit,
      alignItems: 'center' },
    discSlot: {
      width: LENS_TILE_SELECTED,
      height: LENS_TILE_SELECTED,
      alignItems: 'center',
      justifyContent: 'center' },
    tileDisabled: {
      opacity: 0.4 },
    tileLabel: {
      marginTop: Space.xxs,
      fontFamily: FontFamily.medium,
      fontSize: FontSize.micro + 1,
      textAlign: 'center' },
  });
}
