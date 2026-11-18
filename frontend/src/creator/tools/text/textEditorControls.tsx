/**
 * textEditorControls — control building blocks for TextEditorSheet.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change):
 *   - MiniSlider: labeled CreatorSlider row
 *   - EffectSectionHeader: section label + enable/disable toggle (stroke,
 *     shadow, background sections)
 *   - EffectColorRow: color well toggle + expandable CreatorColorPicker
 *   - EmphasisRow: bold / italic / underline glyph toggles
 */
import React from 'react';
import { Text, View } from 'react-native';
import { CreatorSlider } from '../../controls/CreatorSlider';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../../controls/CreatorGlyph';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { Control, HitSlop, IconGrammar } from '../../../theme/designTokens';
import { useHaptic } from '../../../hooks/useHaptic';
import {
  CreatorColorPicker,
  toHexString,
  type CreatorColor,
  type RecentColor } from '../../color';
import { clamp, colorToRgba } from './textEditorShared';
import { useEditorStyles } from './textEditorStyles';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── MiniSlider (delegates to shared CreatorSlider) ──────────────────

export interface MiniSliderProps {
  label: string;
  /** Screen-reader name for the slider itself; defaults to "<label> slider". */
  accessibilityLabel?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  valueFormatter: (v: number) => string;
  onChange: (v: number) => void;
  colors: ThemeColors;
}

export function MiniSlider({
  label,
  accessibilityLabel,
  value,
  min,
  max,
  step,
  valueFormatter,
  onChange,
  colors }: MiniSliderProps) {
  const styles = useEditorStyles(colors);
  const { t } = useAppTranslation('creator');
  const clamped = clamp(value, min, max);

  return (
    <View style={styles.sliderRow}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderLabel, { color: colors.textSecondary }]}>
          {label}
        </Text>
        <Text style={[styles.sliderValue, { color: colors.textMuted }]}>
          {valueFormatter(clamped)}
        </Text>
      </View>
      <CreatorSlider
        value={clamped}
        min={min}
        max={max}
        step={step}
        onValueChange={onChange}
        accessibilityLabel={accessibilityLabel ?? t('text.sliderA11y', { label })}
        accessibilityHint={t('text.sliderHint')}
      />
    </View>
  );
}

// ── EffectSectionHeader (section label + enable toggle) ───────────────

export interface EffectSectionHeaderProps {
  /** Display label, e.g. t('text.sectionStroke') — the visible section name. */
  label: string;
  /** Lowercase subject for the derived accessibility strings, e.g.
      t('text.subjectStroke') — a translated label cannot be lowercased
      reliably across locales, so the citation form is passed explicitly. */
  subject: string;
  enabled: boolean;
  onToggle: () => void;
  colors: ThemeColors;
}

export function EffectSectionHeader({
  label,
  subject,
  enabled,
  onToggle,
  colors }: EffectSectionHeaderProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const styles = useEditorStyles(colors);

  return (
    <View style={styles.effectSectionHeader}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <AnimatedPressable
        onPress={() => { haptic.selection(); onToggle(); }}
        style={[styles.enableToggle, enabled && styles.enableToggleActive]}
        accessibilityLabel={enabled ? t('text.effectDisable', { subject }) : t('text.effectEnable', { subject })}
        accessibilityHint={t('text.effectToggleHint', { subject })}
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled }}
        hitSlop={HitSlop.around(IconSize.hero)}
      >
        <AppIcon
          name={enabled ? 'checkmarkCircle' : 'ellipse-outline'}
          size={IconSize.hero}
          color={enabled ? 'brand' : 'textMuted'}
          opticalCenter={true}
          accessible={false}
        />
      </AnimatedPressable>
    </View>
  );
}

// ── EmphasisRow (bold / italic / underline toggles) ───────────────────

export interface EmphasisRowProps {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** False when the active face bundles no heavier weight — the toggle is
      disabled so a flag that renders nothing is never authored. */
  boldAvailable: boolean;
  italicAvailable: boolean;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onToggleUnderline: () => void;
  colors: ThemeColors;
}

export function EmphasisRow({
  bold,
  italic,
  underline,
  boldAvailable,
  italicAvailable,
  onToggleBold,
  onToggleItalic,
  onToggleUnderline,
  colors }: EmphasisRowProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const styles = useEditorStyles(colors);
  const items: Array<{ key: string; glyph: CreatorGlyphName; label: string;
    selected: boolean; enabled: boolean; onToggle: () => void }> = [
    { key: 'bold', glyph: 'bold', label: String(t('text.bold')), selected: bold, enabled: boldAvailable, onToggle: onToggleBold },
    { key: 'italic', glyph: 'italic', label: String(t('text.italic')), selected: italic, enabled: italicAvailable, onToggle: onToggleItalic },
    { key: 'underline', glyph: 'underline', label: String(t('text.underline')), selected: underline, enabled: true, onToggle: onToggleUnderline },
  ];

  return (
    <View style={styles.tabBar}>
      {items.map((item) => (
        <AnimatedPressable
          key={item.key}
          onPress={() => { haptic.selection(); item.onToggle(); }}
          disabled={!item.enabled}
          style={styles.tabItem}
          accessibilityLabel={item.label}
          accessibilityHint={item.enabled
            ? t('text.emphasisHint', { name: item.label.toLowerCase() })
            : t('text.emphasisUnavailable', { name: item.label })}
          accessibilityRole="button"
          accessibilityState={{ selected: item.enabled && item.selected, disabled: !item.enabled }}
          hitSlop={HitSlop.around(Control.row)}
        >
          <CreatorGlyph
            name={item.glyph}
            size={IconGrammar.metadata}
            color={!item.enabled ? colors.textMuted : item.selected ? colors.brand : colors.textSecondary}
            selected={item.enabled && item.selected}
            strokeWidth={IONICONS_MATCH_STROKE}
          />
        </AnimatedPressable>
      ))}
    </View>
  );
}

// ── EffectColorRow (color well toggle + expandable picker) ────────────

export interface EffectColorRowProps {
  /** Display label, e.g. t('text.sectionStroke') — the visible section name. */
  label: string;
  /** Lowercase subject for the derived accessibility strings — see
      EffectSectionHeader.subject. */
  subject: string;
  color: CreatorColor;
  expanded: boolean;
  onToggle: () => void;
  onChange: (c: CreatorColor) => void;
  onCommit: (c: CreatorColor) => void;
  recents: RecentColor[];
  onCommitRecent: (c: CreatorColor) => void;
  colors: ThemeColors;
}

export function EffectColorRow({
  label,
  subject,
  color,
  expanded,
  onToggle,
  onChange,
  onCommit,
  recents,
  onCommitRecent,
  colors }: EffectColorRowProps) {
  const styles = useEditorStyles(colors);
  const { t } = useAppTranslation('creator');

  return (
    <>
      <AnimatedPressable
        onPress={onToggle}
        style={styles.colorSectionToggle}
        accessibilityLabel={t('text.colorToggleA11y', { label })}
        accessibilityHint={t('text.colorWellHint', { subject })}
        accessibilityRole="button"
      >
        <View style={[styles.colorWell, { backgroundColor: colorToRgba(color) }]} />
        <Text style={[styles.colorWellLabel, { color: colors.textSecondary }]}>
          {toHexString(color).toUpperCase()}
        </Text>
        <AppIcon
          name={expanded ? 'up' : 'down'}
          size={IconSize.xs}
          color="textSecondary"
          opticalCenter={true}
          accessible={false}
        />
      </AnimatedPressable>
      {expanded && (
        <CreatorColorPicker
          color={color}
          onChange={onChange}
          onCommit={onCommit}
          mode="expanded"
          recents={recents}
          onCommitRecent={onCommitRecent}
          accessibilityLabel={t('text.colorPickerA11y', { label })}
          accessibilityHint={t('text.colorPickerChooseHint', { subject })}
          style={styles.colorPicker}
        />
      )}
    </>
  );
}
