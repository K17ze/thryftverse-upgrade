/**
 * AdjustPanel — slider panel for fine-tuning image adjustments.
 * Uses CreatorSlider (RNGH + Reanimated) for 60fps dragging.
 *
 * Every control name, the reset control and both screen-reader hints are read
 * from the `creator` i18n namespace. The panel used to render the English
 * strings carried by `ADJUST_PARAMETERS`, so the seven adjustment sliders and
 * the reset beside them appeared in English in the twelve other locales this
 * app ships.
 */
import React, { useCallback } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import {
  Space,
  FontSize,
  FontFamily,
  Control,
  HitSlop } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { CreatorSlider } from '../../controls';
import { ADJUST_PARAMETERS } from './EffectPresets';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { AdjustNode } from '../../../../../packages/domain/creatorEffectTypes';

export interface AdjustPanelProps {
  /** Current adjustment values (partial — missing keys default to 0). */
  values: Partial<AdjustNode>;
  /** Live callback while dragging (no history commit). */
  onChange: (parameter: string, value: number) => void;
  /** Commit callback on slider release (one history entry). */
  onCommit?: (parameter: string, value: number) => void;
  /** Reset all adjustments to defaults. */
  onReset: () => void;
  /** Called when any slider drag state changes (Lightroom chrome-fade pattern). */
  onDragStateChange?: (dragging: boolean) => void;
}

/**
 * Render one slider row per adjustment parameter.
 */export function AdjustPanel({ values, onChange, onCommit, onReset, onDragStateChange }: AdjustPanelProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const handleReset = useCallback(() => {
    if (!reducedMotion) haptic.light();
    onReset();
  }, [haptic, onReset, reducedMotion]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <AnimatedPressable
          onPress={handleReset}
          hitSlop={HitSlop.around(Control.hit)}
          accessibilityRole="button"
          accessibilityLabel={t('adjust.resetControl')}
          accessibilityHint={t('adjust.resetControlHint')}
          style={[
            styles.resetButton,
            { minHeight: Control.hit, minWidth: Control.hit },
          ]}
        >
          <Text
            style={[styles.resetLabel, { color: colors.textSecondary, fontFamily: FontFamily.medium }]}
          >
            {t('adjust.reset')}
          </Text>
        </AnimatedPressable>
      </View>

      {ADJUST_PARAMETERS.map((param) => {
        const raw = values?.[param.id as keyof Omit<AdjustNode, 'type'>];
        const value = raw ?? param.default;
        const isBidirectional = param.min < 0 && param.max > 0;
        const label = t(param.titleKey);
        return (
          <AdjustSliderRow
            key={param.id}
            label={label}
            hint={t('adjust.sliderHint', { label })}
            min={param.min}
            max={param.max}
            value={value}
            labelColor={colors.textSecondary}
            valueColor={colors.textMuted}
            onChange={(v) => onChange(param.id, v)}
            onCommit={onCommit ? (v) => onCommit(param.id, v) : undefined}
            onDragStateChange={onDragStateChange}
            isBidirectional={isBidirectional}
          />
        );
      })}
    </View>
  );
}

// ── Internal slider row ────────────────────────────────────────────────

interface AdjustSliderRowProps {
  label: string;
  /** Screen-reader hint for this row, already resolved to the reader's language. */
  hint: string;
  min: number;
  max: number;
  value: number;
  labelColor: string;
  valueColor: string;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
  isBidirectional: boolean;
}

function AdjustSliderRow({
  label,
  hint,
  min,
  max,
  value,
  labelColor,
  valueColor,
  onChange,
  onCommit,
  onDragStateChange,
  isBidirectional,
}: AdjustSliderRowProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const displayValue = formatValue(clamped);

  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <Text style={[styles.rowLabel, { color: labelColor, fontFamily: FontFamily.regular }]}>
          {label}
        </Text>
        <Text style={[styles.rowValue, { color: valueColor, fontFamily: FontFamily.medium }]}>
          {displayValue}
        </Text>
      </View>
      <CreatorSlider
        value={value}
        min={min}
        max={max}
        step={0.001}
        neutral={isBidirectional ? 0 : min}
        onValueChange={onChange}
        onCommit={onCommit}
        onDragStateChange={onDragStateChange}
        accessibilityLabel={label}
        accessibilityHint={hint}
        hapticAtNeutral={isBidirectional}
        showNeutralTick={isBidirectional}
      />
    </View>
  );
}

function formatValue(v: number): string {
  if (v === 0) return '0';
  const rounded = Math.round(v * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

// ── Styles ─────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.xs,
  },
  resetButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.sm,
  },
  resetLabel: {
    fontSize: FontSize.caption + 1,
  },
  row: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.xs,
  },
  rowLabel: {
    fontSize: FontSize.caption + 1,
  },
  rowValue: {
    fontSize: FontSize.caption,
    fontVariant: ['tabular-nums'],
    minWidth: 32,
    textAlign: 'right',
  },
});
