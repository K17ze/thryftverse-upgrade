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
 * bordered chips. Per AGENTS.md §11 (truthful UI): the effects resolve
 * to the canonical NAMED_FILTER_RECIPES (cameraEffectMap) — no stubs.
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
import { Space, FontFamily, FontSize, Control } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CameraLensPreview } from './CameraLensPreview';

// ── Effect type ──────────────────────────────────────────────────────

/**
 * The set of camera preview effects. Each maps to a named recipe in
 * `colorPipeline.NAMED_FILTER_RECIPES` (see cameraEffectMap.ts). 'none'
 * is the identity (no effect).
 */
export type CameraEffectId =
  | 'none'
  | 'vintage'
  | 'noir'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'fade'
  | 'clarendon'
  | 'moon'
  | 'gingham';

/** Literal union of the `creator.camera.effects*` label keys — keeps the
 *  `t()` template key literal so the return type stays `string`. */
export type CameraEffectLabelKey =
  | 'effectsNone'
  | 'effectsVintage'
  | 'effectsNoir'
  | 'effectsVivid'
  | 'effectsWarm'
  | 'effectsCool'
  | 'effectsFade'
  | 'effectsClarendon'
  | 'effectsMoon'
  | 'effectsGingham';

export interface CameraEffectDef {
  id: CameraEffectId;
  /** i18n key under `creator.camera.*` (e.g. 'effectsVintage'). */
  labelKey: CameraEffectLabelKey;
  /** Legacy glyph metadata — tiles now render real effect previews
   *  (CameraLensPreview) instead of an icon; kept on the def so the
   *  exported record shape is unchanged. */
  icon: string;
}

/**
 * The canonical camera effect set. Each effect resolves to a named
 * recipe via `EFFECT_TO_FILTER` (cameraEffectMap) — the same recipes the
 * editor/export bake to a LUT. The icon names are legacy glyph metadata
 * retained on the record shape.
 */
export const CAMERA_EFFECTS: CameraEffectDef[] = [
  { id: 'none', labelKey: 'effectsNone', icon: 'close-circle-outline' },
  { id: 'vintage', labelKey: 'effectsVintage', icon: 'color-filter-outline' },
  { id: 'noir', labelKey: 'effectsNoir', icon: 'contrast-outline' },
  { id: 'vivid', labelKey: 'effectsVivid', icon: 'sunny-outline' },
  { id: 'warm', labelKey: 'effectsWarm', icon: 'sunny-outline' },
  { id: 'cool', labelKey: 'effectsCool', icon: 'snow-outline' },
  { id: 'fade', labelKey: 'effectsFade', icon: 'cloud-outline' },
  // IG classic catalog ports — same NAMED_FILTER_RECIPES ids.
  { id: 'clarendon', labelKey: 'effectsClarendon', icon: 'contrast-outline' },
  { id: 'moon', labelKey: 'effectsMoon', icon: 'moon-outline' },
  { id: 'gingham', labelKey: 'effectsGingham', icon: 'color-filter-outline' },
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
  const styles = React.useMemo(() => createStyles(), []);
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
              {/* Disc slot — fixed LENS-size square so the 48 and 56
                  discs share one midline across tiles. Real look preview:
                  the same CameraLensPreview disc the per-shutter lens
                  strip renders; the sheet surface keeps its brand ring +
                  text label grammar. */}
              <View style={[styles.tileSlot, disabled && styles.tileDisabled]}>
                <CameraLensPreview
                  effect={effect.id}
                  size={selected ? TILE_SIZE_SELECTED : TILE_SIZE}
                  ringColor={selected ? colors.brand : undefined}
                />
              </View>
              {/* Selected-only label — Snap carousel shows the name under
                  the centered lens ("Original Lens"), never under every
                  tile. Unselected tiles render no text; the fixed touch
                  height reserves the slot so the midline never moves. */}
              {selected && (
                <Text
                  style={[styles.tileLabel, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

function createStyles() {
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
      // ≥44pt touch target. Fixed height: the label slot is always
      // reserved so only the selected tile needs to draw text and every
      // disc shares one midline.
      minWidth: Control.hit + Space.sm,
      height: TILE_SIZE_SELECTED + FontSize.micro + Space.xs,
      alignItems: 'center' },
    tileSlot: {
      width: TILE_SIZE_SELECTED,
      height: TILE_SIZE_SELECTED,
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
