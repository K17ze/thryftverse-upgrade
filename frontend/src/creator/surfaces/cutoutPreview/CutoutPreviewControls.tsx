/**
 * CutoutPreviewControls — the controls section of CutoutPreviewSheet:
 * Reset / hold-to-Compare / Invert row, the brush-mode tab row with
 * spring underline, the Edge Softness slider and the hint text.
 * Extracted verbatim from CutoutPreviewSheet.tsx.
 */
import React from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import Reanimated, { type SharedValue, type AnimatedStyle } from 'react-native-reanimated';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CreatorSlider } from '../../controls/CreatorSlider';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';
import type { BrushMode, ModeId, ModeButton } from './cutoutPreviewShared';
import { styles } from './cutoutPreviewStyles';

interface CutoutPreviewControlsProps {
  colors: ThemeColors;
  canRefine: boolean;
  strokesCount: number;
  invert: boolean;
  /** True while the guided edge-refinement pass is running. */
  refining: boolean;
  /** Whether guided edge refinement is available in this build. */
  canRefineEdges: boolean;
  brushMode: BrushMode | null;
  featherPx: number;
  modeButtons: ModeButton[];
  modeTabLayouts: React.MutableRefObject<Map<BrushMode, { x: number; width: number }>>;
  modeUnderlineXSV: SharedValue<number>;
  modeUnderlineWSV: SharedValue<number>;
  modeUnderlineOpacitySV: SharedValue<number>;
  modeUnderlineStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  onResetMask: () => void;
  onCompareIn: () => void;
  onCompareOut: () => void;
  onInvertToggle: () => void;
  onModeSelect: (mode: ModeId) => void;
  onFeatherChange: (value: number) => void;
  onRefineEdges: () => void;
}

export function CutoutPreviewControls({
  colors,
  canRefine,
  strokesCount,
  invert,
  refining,
  canRefineEdges,
  brushMode,
  featherPx,
  modeButtons,
  modeTabLayouts,
  modeUnderlineXSV,
  modeUnderlineWSV,
  modeUnderlineOpacitySV,
  modeUnderlineStyle,
  onResetMask,
  onCompareIn,
  onCompareOut,
  onInvertToggle,
  onModeSelect,
  onFeatherChange,
  onRefineEdges }: CutoutPreviewControlsProps) {
  const { t } = useAppTranslation('cutout');
  return (
    <>
      {/* ── Compare / reset / invert controls ── */}
      <View style={styles.controlRow}>
        {/* Reset — clears all strokes and recreates the mask */}
        <AnimatedPressable
          onPress={onResetMask}
          disabled={!canRefine || strokesCount === 0}
          style={[
            styles.controlBtn,
            {
              backgroundColor: 'transparent',
              borderColor: colors.border,
              opacity: canRefine && strokesCount > 0 ? 1 : 0.4 },
          ]}
          accessibilityLabel={t('controls.reset')}
          accessibilityHint={t('controls.resetHint')}
          accessibilityRole="button"
        >
          <AppIcon
            name="refresh"
            size={IconSize.sm}
            color="textSecondary"
            opticalCenter={true}
            accessible={false}
          />
          <Text
            style={[
              styles.controlBtnLabel,
              { color: colors.textSecondary },
            ]}
          >
            {t('controls.reset')}
          </Text>
        </AnimatedPressable>

        {/* Hold to compare — shows the original image. Reduce Motion-safe:
            instant swap, no animation. */}
        <AnimatedPressable
          onPressIn={onCompareIn}
          onPressOut={onCompareOut}
          disabled={!canRefine}
          style={[
            styles.controlBtn,
            {
              backgroundColor: 'transparent',
              borderColor: colors.border },
          ]}
          accessibilityLabel={t('controls.compare')}
          accessibilityHint={t('controls.compareHint')}
          accessibilityRole="button"
        >
          {/* Compare shows the cut as a preview: the creator family already draws this noun
              (glyphs/toolGlyphs.tsx PreviewGlyph — “An eye — preview.”). Drawing it here as an
              Ionicon while the same row draws its authored noun is the same concept twice. */}
          <CreatorGlyph name="preview" size={IconSize.sm} color={colors.textSecondary} />
          <Text style={[styles.controlBtnLabel, { color: colors.textSecondary }]}>
            {t('controls.compare')}
          </Text>
        </AnimatedPressable>

        {/* Invert toggle */}
        <AnimatedPressable
          onPress={onInvertToggle}
          disabled={!canRefine}
          style={[
            styles.controlBtn,
            {
              backgroundColor: invert ? colors.brand : 'transparent',
              borderColor: invert ? colors.brand : colors.border,
              opacity: canRefine ? 1 : 0.4 },
          ]}
          accessibilityLabel={t('controls.invert')}
          accessibilityHint={t('controls.invertHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: invert }}
        >
          <AppIcon
            name="swap-horizontal-outline"
            size={IconSize.sm}
            color={invert ? 'textInverse' : 'textSecondary'}
            opticalCenter={true}
            accessible={false}
          />
          <Text
            style={[
              styles.controlBtnLabel,
              { color: invert ? colors.textInverse : colors.textSecondary },
            ]}
          >
            {t('controls.invert')}
          </Text>
        </AnimatedPressable>

        {/* Refine edges — guided re-fit of the mask boundary to the
            source image's edges. Disabled until at least one stroke
            exists; re-runnable while refining is not in flight. */}
        <AnimatedPressable
          onPress={onRefineEdges}
          disabled={!canRefine || !canRefineEdges || strokesCount === 0 || refining}
          style={[
            styles.controlBtn,
            {
              backgroundColor: 'transparent',
              borderColor: colors.border,
              opacity: canRefine && canRefineEdges && strokesCount > 0 && !refining ? 1 : 0.4 },
          ]}
          accessibilityLabel={t('controls.refine')}
          accessibilityHint={t('controls.refineHint')}
          accessibilityRole="button"
          accessibilityState={{ busy: refining }}
        >
          {/* One family of control at one optical size. The nouns this product draws are drawn
              here; the row keeps its weight consistent across them (AGENTS.md §4 stroke grammar,
              §29). */}
          <CreatorGlyph
            name="enhance"
            size={IconSize.sm}
            color={colors.textSecondary}
            strokeWidth={IONICONS_MATCH_STROKE}
          />
          <Text
            style={[
              styles.controlBtnLabel,
              { color: colors.textSecondary },
            ]}
          >
            {refining ? t('controls.refining') : t('controls.refine')}
          </Text>
        </AnimatedPressable>
      </View>

      {/* ── Mode selector — text-only tabs with spring underline ── */}
      <View style={styles.modeRow}>
        {modeButtons.map((btn) => {
          const isRestore = btn.id === 'restore';
          const selected = !isRestore && brushMode === btn.id;
          return (
            <AnimatedPressable
              key={btn.id}
              onPress={() => onModeSelect(btn.id)}
              disabled={!canRefine}
              onLayout={!isRestore ? (e) => {
                modeTabLayouts.current.set(btn.id as BrushMode, {
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width });
                if (brushMode === btn.id) {
                  modeUnderlineXSV.value = e.nativeEvent.layout.x;
                  modeUnderlineWSV.value = e.nativeEvent.layout.width;
                  modeUnderlineOpacitySV.value = 1;
                }
              } : undefined}
              style={styles.modeTab}
              accessibilityLabel={btn.label}
              accessibilityHint={t('controls.modeHint')}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.modeTabText,
                  {
                    color: selected ? colors.brand : colors.textSecondary,
                    opacity: !canRefine ? 0.4 : 1 },
                ]}
                numberOfLines={1}
              >
                {btn.label}
              </Text>
            </AnimatedPressable>
          );
        })}
        {/* Spring-animated underline indicator (brand color, 2pt) */}
        <Reanimated.View
          style={[styles.modeUnderline, modeUnderlineStyle, { backgroundColor: colors.brand }]}
          pointerEvents="none"
        />
      </View>

      {/* ── Edge Softness slider ── */}
      <View style={styles.sliderRow}>
        <View style={styles.sliderHeader}>
          <Text style={[styles.sliderLabel, { color: colors.textPrimary }]}>
            {t('controls.edgeSoftness')}
          </Text>
          <Text style={[styles.sliderValue, { color: colors.textMuted }]}>
            {featherPx}px
          </Text>
        </View>
        <CreatorSlider
          value={featherPx}
          min={0}
          max={10}
          step={1}
          onValueChange={onFeatherChange}
          onCommit={onFeatherChange}
          accessibilityLabel={t('controls.edgeSoftness')}
          accessibilityHint={t('controls.edgeSoftnessHint')}
        />
      </View>

      {/* ── Hint ── */}
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        {brushMode
          ? t(brushMode === 'erase' ? 'controls.drawToErase' : 'controls.drawToKeep')
          : t('controls.selectMode')}
      </Text>
    </>
  );
}
