/**
 * drawingToolbar — primary tool row and brush-style pills for the drawing
 * workspace.
 *
 * Extracted from DrawingWorkspace.tsx (pure extraction, zero behavior change):
 *   - `DrawingToolBar`: brush / eraser / color / undo / redo / overflow icon
 *     buttons (44pt targets, no labels)
 *   - `DrawingBrushPills`: horizontal scroll of brush-style pills
 */
import React, { useMemo } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Space,
  Radius,
  FontFamily,
  Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CreatorIconButton } from '../../controls';
import { IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';
import { SELECTABLE_BRUSHES } from './DrawingBrushes';
import { DoodleBrushSwatch } from './doodleBrushSwatch';
import { skiaAvailable } from '../../core/drawing/drawingSkia';
import { DoodleClockContext, useCanvasDoodleClock } from '../../core/drawing/useDoodleClock';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ─────────────────────────────────────────────────────────────────────────────
// Tool bar — primary tools, 44pt targets, no labels
// ─────────────────────────────────────────────────────────────────────────────
export interface DrawingToolBarProps {
  isDrawBrush: boolean;
  eraserSelected: boolean;
  colorPickerSelected: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
  overflowSelected: boolean;
  onBrushTool: () => void;
  onEraserTool: () => void;
  onColorTool: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleOverflow: () => void;
}

export function DrawingToolBar({
  isDrawBrush,
  eraserSelected,
  colorPickerSelected,
  undoDisabled,
  redoDisabled,
  overflowSelected,
  onBrushTool,
  onEraserTool,
  onColorTool,
  onUndo,
  onRedo,
  onToggleOverflow,
}: DrawingToolBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.toolBar}>
      <CreatorIconButton
        glyph="drawing"
        size={IconSize.lg}
        hitTarget={Control.hit}
        strokeWidth={IONICONS_MATCH_STROKE}
        selected={isDrawBrush}
        onPress={onBrushTool}
        accessibilityLabel={t('drawing.toolbar.brushTool')}
        accessibilityHint={t('drawing.toolbar.brushToolHint')}
      />
      <CreatorIconButton
        glyph="eraser"
        size={IconSize.lg}
        hitTarget={Control.hit}
        strokeWidth={IONICONS_MATCH_STROKE}
        selected={eraserSelected}
        onPress={onEraserTool}
        accessibilityLabel={t('drawing.toolbar.eraserTool')}
        accessibilityHint={t('drawing.toolbar.eraserToolHint')}
      />
      <CreatorIconButton
        glyph="palette"
        size={IconSize.lg}
        hitTarget={Control.hit}
        strokeWidth={IONICONS_MATCH_STROKE}
        selected={colorPickerSelected}
        onPress={onColorTool}
        accessibilityLabel={t('drawing.toolbar.colorPicker')}
        accessibilityHint={t('drawing.toolbar.colorPickerHint')}
      />
      <CreatorIconButton
        glyph="undo"
        size={IconSize.md}
        hitTarget={Control.hit}
        strokeWidth={IONICONS_MATCH_STROKE}
        color={colors.textPrimary}
        disabled={undoDisabled}
        onPress={onUndo}
        accessibilityLabel={t('drawing.toolbar.undo')}
        accessibilityHint={t('drawing.toolbar.undoHint')}
      />
      <CreatorIconButton
        glyph="redo"
        size={IconSize.md}
        hitTarget={Control.hit}
        strokeWidth={IONICONS_MATCH_STROKE}
        color={colors.textPrimary}
        disabled={redoDisabled}
        onPress={onRedo}
        accessibilityLabel={t('drawing.toolbar.redo')}
        accessibilityHint={t('drawing.toolbar.redoHint')}
      />
      <CreatorIconButton
        icon="ellipsis-horizontal"
        size={IconSize.lg}
        hitTarget={Control.hit}
        selected={overflowSelected}
        onPress={onToggleOverflow}
        accessibilityLabel={t('drawing.toolbar.moreOptions')}
        accessibilityHint={t('drawing.toolbar.overflowHint')}
      />
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Brush picker — horizontal scroll of 36pt pills
// ─────────────────────────────────────────────────────────────────────────────
export interface DrawingBrushPillsProps {
  brushType: BrushType;
  onSelectBrush: (t: BrushType) => void;
}

export function DrawingBrushPills({ brushType, onSelectBrush }: DrawingBrushPillsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  // One doodle clock for the whole pills row — every animated swatch
  // subscribes to the same instant, and Reduce Motion pins them at t = 0.
  const hasDoodlePills = SELECTABLE_BRUSHES.some((spec) => spec.animated);
  const doodleClock = useCanvasDoodleClock(hasDoodlePills && !reducedMotion);

  return (
    <DoodleClockContext.Provider value={doodleClock}>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.brushPillsContent}
    >
      {SELECTABLE_BRUSHES.map((spec) => {
        const selected = spec.type === brushType;
        return (
          <AnimatedPressable
            key={spec.type}
            onPress={() => onSelectBrush(spec.type)}
            accessibilityLabel={t('drawing.brushA11y', { name: t(spec.labelKey) })}
            accessibilityHint={t('drawing.brushHint')}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[
              styles.brushPill,
              {
                backgroundColor: selected ? colors.surfaceAlt : 'transparent' },
            ]}
          >
            {spec.animated && skiaAvailable ? (
              <DoodleBrushSwatch
                brushType={spec.type}
                color={selected ? colors.textPrimary : colors.textSecondary}
              />
            ) : (
              <Text
                style={[
                  styles.brushPillText,
                  { color: selected ? colors.textPrimary : colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {t(spec.labelKey)}
              </Text>
            )}
          </AnimatedPressable>
        );
      })}
    </ScrollView>
    </DoodleClockContext.Provider>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Tool bar ──
    toolBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    // ── Brush picker pills ──
    brushPillsContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.xxs },
    brushPill: {
      height: Control.chrome,
      paddingHorizontal: Space.md,
      borderRadius: Radius.sm,
      alignItems: 'center',
      justifyContent: 'center' },
    brushPillText: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      color: colors.textSecondary } });
}
