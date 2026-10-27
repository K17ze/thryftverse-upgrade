/**
 * CutoutToolControls — the trace-toolbar controls row of
 * CreatorCutoutSheet: Preview / Undo / Clear. Extracted verbatim from
 * CreatorCutoutSheet.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconGrammar } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { PressScale } from '../../shared/CreatorAnimations';
import { styles } from './cutoutSheetStyles';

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
  return (
    /* Tool controls — flattened, no card containers */
    <View style={styles.toolRow}>
      <PressScale
        onPress={onPreviewCrop}
        style={styles.toolBtn}
        disabled={!hasEffectivePaths}
        accessibilityLabel="Preview crop"
        accessibilityHint="Shows the cutout preview"
        accessibilityRole="button"
      >
        <AppIcon
          concept="eye"
          size="standard"
          color={!hasEffectivePaths ? 'textMuted' : (previewCrop ? 'brand' : 'textPrimary')}
          decorative
        />
        <Text style={[styles.toolLabel, { color: !hasEffectivePaths ? colors.textMuted : (previewCrop ? colors.brand : colors.textSecondary) }]}>
          Preview
        </Text>
      </PressScale>

      <PressScale
        onPress={onUndo}
        style={styles.toolBtn}
        disabled={!hasPaths}
        accessibilityLabel="Undo last trace"
        accessibilityHint="Reverts the last trace"
        accessibilityRole="button"
      >
        <CreatorGlyph
          name="undo"
          size={IconGrammar.standard}
          color={!hasPaths ? colors.textMuted : colors.textPrimary}
          strokeWidth={IONICONS_MATCH_STROKE}
        />
        <Text style={[styles.toolLabel, { color: !hasPaths ? colors.textMuted : colors.textSecondary }]}>
          Undo
        </Text>
      </PressScale>
      <PressScale
        onPress={onClear}
        style={styles.toolBtn}
        disabled={!hasPaths}
        accessibilityLabel="Clear all traces"
        accessibilityHint="Removes all traces"
        accessibilityRole="button"
      >
        <AppIcon
          concept="delete"
          size="standard"
          color={!hasPaths ? 'textMuted' : 'textPrimary'}
          decorative
        />
        <Text style={[styles.toolLabel, { color: !hasPaths ? colors.textMuted : colors.textSecondary }]}>
          Clear
        </Text>
      </PressScale>
    </View>
  );
}
