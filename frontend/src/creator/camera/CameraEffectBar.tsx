/**
 * CameraEffectBar — horizontal carousel of live camera effects.
 *
 * Renders one circular tile per effect in the camera effect set
 * ('none', 'vintage', 'noir', 'vivid', 'warm', 'cool', 'fade').
 *
 * Grammar follows the Snapchat lens carousel (oct13 capture 04 —
 * `capture-review.xml`): circular tiles, the selected tile is enlarged
 * and carries the only label ("Original Lens"), flanking tiles are
 * smaller and unlabeled. The rail auto-scrolls so the active tile
 * settles near the center of the visible strip.
 *
 * Per AGENTS.md §4 (Separate hit area from visible shape): each tile is
 * a 44pt+ transparent target showing a circular glyph plate — no
 * bordered chips. Per AGENTS.md §11 (truthful UI): the effects are real
 * ColorMatrix definitions reused from the filter system — no stubs.
 * Per AGENTS.md §4 (label discipline): only the selected tile shows a
 * text label — labeling every circular tile is label-everything disease.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import {
  StyleSheet,
  ScrollView,
  View,
  Text,
  Pressable,
  type LayoutChangeEvent,
  type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Space, Radius, FontFamily, FontSize, Control, Stroke } from '../../theme/designTokens';
import { IconGrammar } from '../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Effect type ──────────────────────────────────────────────────────

/**
 * The set of camera preview effects. Each maps to a ColorMatrix from the
 * filter system (see filterConfig.ts). 'none' is the identity (no effect).
 */
export type CameraEffectId =
  | 'none'
  | 'vintage'
  | 'noir'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'fade';

/** Literal union of the `creator.camera.effects*` label keys — keeps the
 *  `t()` template key literal so the return type stays `string`. */
export type CameraEffectLabelKey =
  | 'effectsNone'
  | 'effectsVintage'
  | 'effectsNoir'
  | 'effectsVivid'
  | 'effectsWarm'
  | 'effectsCool'
  | 'effectsFade';

export interface CameraEffectDef {
  id: CameraEffectId;
  /** i18n key under `creator.camera.*` (e.g. 'effectsVintage'). */
  labelKey: CameraEffectLabelKey;
  /** Ionicons icon name for the effect. */
  icon: string;
}

/**
 * The canonical camera effect set. The ColorMatrix for each effect is
 * resolved at render time via `resolveColorMatrix` from filterConfig.
 * The icon names are chosen to communicate the effect's character:
 *   none     → close-circle-outline (the "Original" no-lens signal)
 *   vintage  → color-filter-outline (warm, faded, nostalgic)
 *   noir     → contrast-outline (high-contrast B&W)
 *   vivid    → sunny-outline (punchy, saturated)
 *   warm     → sunny-outline (warm tone)
 *   cool     → snow-outline (cool tone)
 *   fade     → cloud-outline (muted, lifted blacks)
 */
export const CAMERA_EFFECTS: CameraEffectDef[] = [
  { id: 'none', labelKey: 'effectsNone', icon: 'close-circle-outline' },
  { id: 'vintage', labelKey: 'effectsVintage', icon: 'color-filter-outline' },
  { id: 'noir', labelKey: 'effectsNoir', icon: 'contrast-outline' },
  { id: 'vivid', labelKey: 'effectsVivid', icon: 'sunny-outline' },
  { id: 'warm', labelKey: 'effectsWarm', icon: 'sunny-outline' },
  { id: 'cool', labelKey: 'effectsCool', icon: 'snow-outline' },
  { id: 'fade', labelKey: 'effectsFade', icon: 'cloud-outline' },
];

/**
 * Resolves the localized display label for an effect id.
 * Shared by the bar and by CaptureToolsSheet's "Effects" row value.
 */
export function cameraEffectLabelKey(id: CameraEffectId): CameraEffectLabelKey {
  return CAMERA_EFFECTS.find((e) => e.id === id)?.labelKey ?? 'effectsNone';
}

// ── Tile geometry ────────────────────────────────────────────────────
// Snap's live-camera lens strip (oct13 capture 01) renders ~42dp tiles
// flanking a ~56dp selected tile. Sheet variant keeps the same ratio.
const TILE_SIZE = 48;
const TILE_SIZE_SELECTED = 56;

// ── Component ────────────────────────────────────────────────────────

export interface CameraEffectBarProps {
  /** The currently active effect. */
  activeEffect: CameraEffectId;
  /** Called when the user selects an effect. */
  onSelectEffect: (effect: CameraEffectId) => void;
  /** Whether the bar is disabled (e.g. during recording). */
  disabled?: boolean;
}

/**
 * Horizontal carousel of camera effect tiles.
 *
 * Circular glyph tiles in a single scroll row; the active tile is
 * enlarged with a ring and shows the only label. Selecting a tile (or an
 * external change to `activeEffect`) recenters it in the visible strip.
 */
export function CameraEffectBar({
  activeEffect,
  onSelectEffect,
  disabled = false,
}: CameraEffectBarProps): React.ReactElement {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const scrollRef = useRef<ScrollView>(null);
  // Item x-offsets measured via onLayout so the rail can center the
  // selected tile (Snap lens-carousel behavior).
  const itemOffsets = useRef<Partial<Record<CameraEffectId, number>>>({});
  const railWidth = useRef(0);
  const scrollContentWidth = useRef(0);

  const centerOnEffect = useCallback((effect: CameraEffectId) => {
    const x = itemOffsets.current[effect];
    if (x == null || railWidth.current <= 0) return;
    const target = Math.max(
      0,
      Math.min(x - (railWidth.current - TILE_SIZE_SELECTED) / 2,
        Math.max(0, scrollContentWidth.current - railWidth.current)),
    );
    scrollRef.current?.scrollTo({ x: target, animated: true });
  }, []);

  useEffect(() => {
    centerOnEffect(activeEffect);
  }, [activeEffect, centerOnEffect]);

  const handleSelect = useCallback(
    (effect: CameraEffectId) => {
      haptic.selection();
      onSelectEffect(effect);
    },
    [haptic, onSelectEffect],
  );

  const handleRailLayout = useCallback((e: LayoutChangeEvent) => {
    railWidth.current = e.nativeEvent.layout.width;
    centerOnEffect(activeEffect);
  }, [activeEffect, centerOnEffect]);

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        onLayout={handleRailLayout}
        onContentSizeChange={(w) => {
          scrollContentWidth.current = w;
          centerOnEffect(activeEffect);
        }}
      >
        {CAMERA_EFFECTS.map((effect) => {
          const selected = activeEffect === effect.id;
          const label = t(`camera.${effect.labelKey}`);
          return (
            <Pressable
              key={effect.id}
              onPress={() => handleSelect(effect.id)}
              disabled={disabled}
              onLayout={(e) => {
                itemOffsets.current[effect.id] = e.nativeEvent.layout.x;
              }}
              style={styles.tileTouch}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled }}
              accessibilityLabel={t('camera.effectA11y', { name: label })}
              accessibilityHint={
                selected
                  ? t('camera.effectActiveHint')
                  : t('camera.effectHint', { name: label })
              }
              testID={`camera-effect-${effect.id}`}
            >
              <View
                style={[
                  styles.tile,
                  selected && styles.tileSelected,
                  selected && { borderColor: colors.brand },
                  disabled && styles.tileDisabled,
                ]}
              >
                <Ionicons
                  name={effect.icon as React.ComponentProps<typeof Ionicons>['name']}
                  size={IconGrammar.standard}
                  color={selected ? colors.brand : colors.textSecondary}
                />
              </View>
              {/* Selected-only label — Snap carousel shows the name under
                  the centered lens ("Original Lens"), never under every tile. */}
              <Text
                style={[
                  styles.tileLabel,
                  { color: selected ? colors.textPrimary : 'transparent' },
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
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      // The bar sits above the bottom controls. It is a transparent
      // horizontal scroll — no card, no background — so it reads as an
      // overlay on the camera preview (AGENTS.md §4: surface budget).
      paddingVertical: Space.xs } as ViewStyle,
    scrollContent: {
      paddingHorizontal: Space.smMd,
      gap: Space.sm,
      alignItems: 'center' },
    tileTouch: {
      // ≥44pt touch target; the visible circle is the smaller glyph plate.
      minWidth: Control.hit + Space.sm,
      minHeight: TILE_SIZE_SELECTED + FontSize.micro + Space.xs,
      alignItems: 'center',
      justifyContent: 'center' },
    tile: {
      width: TILE_SIZE,
      height: TILE_SIZE,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      // Hairline plate so the glyph reads on any media — same grammar as
      // the rail's circular lens tiles.
      backgroundColor: colors.surfaceAlt },
    tileSelected: {
      width: TILE_SIZE_SELECTED,
      height: TILE_SIZE_SELECTED,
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
