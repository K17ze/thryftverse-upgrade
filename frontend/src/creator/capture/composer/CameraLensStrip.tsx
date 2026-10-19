import React, { useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Space,
  Radius,
  FontFamily,
  FontSize,
  Control,
  Stroke,
  IconGrammar } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  CAMERA_EFFECTS,
  cameraEffectLabelKey,
  type CameraEffectId } from '../../camera/CameraEffectBar';

// ── CameraLensStrip ──────────────────────────────────────────────────
// The per-shutter effect strip (Snap 01-launch.xml: lenses_camera_carousel
// tiles run from the shutter's right edge off-screen — [694,1931]→[1034,
// 2088] beside a centered shutter). It renders the same canonical effect
// set (CAMERA_EFFECTS) and the same selection handler as the effects row
// inside CaptureToolsSheet — one selection, two surfaces — so nothing
// here is a second source of truth.
//
// Grammar mirrors CameraEffectBar (circular tiles, selected tile enlarged
// with a ring, only the selected tile carries a label) but uses the scrim
// token family — it overlays the live viewfinder where sheet-surface
// colors would be illegible. 44pt transparent targets per AGENTS.md §4;
// the visible plate is the smaller scrim circle.

// Snap's strip tiles measure ~52dp beside a ~100dp shutter; the selected
// tile is enlarged. Kept one step under the shutter so the shutter stays
// the dominant control.
const LENS_TILE = 44;
const LENS_TILE_SELECTED = 52;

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
          <Pressable
            key={effect.id}
            onPress={() => handleSelect(effect.id)}
            disabled={disabled}
            style={styles.tileTouch}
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
            <View
              style={[
                styles.tile,
                { backgroundColor: colors.mediaOverlayScrim },
                selected && styles.tileSelected,
                selected && { borderColor: colors.scrimTextPrimary },
                disabled && styles.tileDisabled,
              ]}
            >
              <Ionicons
                name={effect.icon as React.ComponentProps<typeof Ionicons>['name']}
                size={IconGrammar.standard}
                color={colors.scrimTextPrimary}
              />
            </View>
            {/* Selected-only label — Snap's strip shows the active lens
                name ("Original Lens"), never a label under every tile. */}
            <Text
              style={[
                styles.tileLabel,
                { color: selected ? colors.scrimTextPrimary : 'transparent' },
              ]}
              numberOfLines={1}
              accessibilityElementsHidden={!selected}
            >
              {label}
            </Text>
          </Pressable>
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
      gap: Space.xs,
      paddingRight: Space.smMd,
      alignItems: 'center' },
    tileTouch: {
      // ≥44pt touch target; the visible circle is the smaller scrim plate.
      minWidth: Control.hit,
      minHeight: LENS_TILE_SELECTED + FontSize.micro + Space.xs,
      alignItems: 'center',
      justifyContent: 'center' },
    tile: {
      width: LENS_TILE,
      height: LENS_TILE,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      // Translucent scrim plate — the same fill grammar as the gallery
      // video tile and the staging order badge, legible on any preview.
    },
    tileSelected: {
      width: LENS_TILE_SELECTED,
      height: LENS_TILE_SELECTED,
      borderWidth: Stroke.emphasis },
    tileDisabled: {
      opacity: 0.4 },
    tileLabel: {
      marginTop: Space.xxs,
      fontFamily: FontFamily.medium,
      fontSize: FontSize.micro + 1,
      textAlign: 'center' },
  });
}
