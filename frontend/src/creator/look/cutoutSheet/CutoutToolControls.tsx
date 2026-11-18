/**
 * CutoutToolControls — the trace-toolbar controls row of
 * CreatorCutoutSheet: Preview / Undo / Clear. Extracted verbatim from
 * CreatorCutoutSheet.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import { IconGrammar } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { styles } from './cutoutSheetStyles';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface CutoutToolControlsProps {
  colors: ThemeColors;
  hasEffectivePaths: boolean;
  hasPaths: boolean;
  previewCrop: boolean;
  onPreviewCrop: () => void;
  onUndo: () => void;
  onClear: () => void;
}

export function CutoutToolControls({
  colors,
  hasEffectivePaths,
  hasPaths,
  previewCrop,
  onPreviewCrop,
  onUndo,
  onClear }: CutoutToolControlsProps) {
  const { t } = useAppTranslation('creator');
  return (
    /* Tool controls — flattened, no card containers */
    <View style={styles.toolRow}>
      <AnimatedPressable
        onPress={onPreviewCrop}
        style={styles.toolBtn}
        disabled={!hasEffectivePaths}
        accessibilityLabel={t('cutoutSheet.previewA11y')}
        accessibilityHint={t('cutoutSheet.previewHint')}
        accessibilityRole="button"
      >
        <CreatorGlyph
          name="preview"
          size={IconGrammar.standard}
          color={!hasEffectivePaths ? colors.textMuted : (previewCrop ? colors.brand : colors.textPrimary)}
        />
        <Text style={[styles.toolLabel, { color: !hasEffectivePaths ? colors.textMuted : (previewCrop ? colors.brand : colors.textSecondary) }]}>
          {t('cutoutSheet.preview')}
        </Text>
      </AnimatedPressable>

      <AnimatedPressable
        onPress={onUndo}
        style={styles.toolBtn}
        disabled={!hasPaths}
        accessibilityLabel={t('cutoutSheet.undoA11y')}
        accessibilityHint={t('cutoutSheet.undoHint')}
        accessibilityRole="button"
      >
        <CreatorGlyph
          name="undo"
          size={IconGrammar.standard}
          color={!hasPaths ? colors.textMuted : colors.textPrimary}
        />
        <Text style={[styles.toolLabel, { color: !hasPaths ? colors.textMuted : colors.textSecondary }]}>
          {t('cutoutSheet.undo')}
        </Text>
      </AnimatedPressable>
      <AnimatedPressable
        onPress={onClear}
        style={styles.toolBtn}
        disabled={!hasPaths}
        accessibilityLabel={t('cutoutSheet.clearA11y')}
        accessibilityHint={t('cutoutSheet.clearHint')}
        accessibilityRole="button"
      >
        <CreatorGlyph
          name="delete"
          size={IconGrammar.standard}
          color={!hasPaths ? colors.textMuted : colors.textPrimary}
        />
        <Text style={[styles.toolLabel, { color: !hasPaths ? colors.textMuted : colors.textSecondary }]}>
          {t('cutoutSheet.clear')}
        </Text>
      </AnimatedPressable>
    </View>
  );
}
