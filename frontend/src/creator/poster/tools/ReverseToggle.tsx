/**
 * ReverseToggle — pressable toggle for reversing a video clip.
 *
 * A compact, self-contained button that flips the media layer's `reversed`
 * flag (composition.ts MediaLayerPayloadSchema). When active, the button
 * adopts the brand fill so the state is immediately legible; when inactive
 * it is a flat, transparent 44pt target with a 22pt glyph (AGENTS.md §4:
 * separate hit area from visible shape).
 *
 * Design references:
 *   - AGENTS.md §11: every control performs a real mutation via onToggle.
 *   - AGENTS.md §13 / §27.9: haptic `selection` on toggle.
 *   - designTokens Control.hit (44pt), Stroke.emphasis for the active border.
 */
import React, { useCallback } from 'react';
import { Text, StyleSheet, ViewStyle } from 'react-native';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  Space,
  Radius,
  Stroke,
  Control,
  FontFamily,
  FontSize,
  LetterSpacing,
  IconGrammar,
} from '../../../theme/designTokens';

export interface ReverseToggleProps {
  /** Current reversed state of the clip. */
  reversed: boolean;
  /** Invoked with the next reversed value on press. */
  onToggle: (reversed: boolean) => void;
  /** Optional accessibility hint override. */
  accessibilityHint?: string;
}

export function ReverseToggle({
  reversed,
  onToggle,
  accessibilityHint,
}: ReverseToggleProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  const handlePress = useCallback(() => {
    haptic.selection();
    onToggle(!reversed);
  }, [haptic, reversed, onToggle]);

  return (
    <AnimatedPressable
      onPress={handlePress}
      style={[
        styles.container,
        {
          backgroundColor: reversed ? colors.brand : colors.surfaceAlt,
          borderColor: reversed ? colors.brand : colors.borderSubtle,
        },
      ]}
      accessibilityLabel={t('poster.tools.reverseA11y', { state: reversed ? t('common:on') : t('common:off') })}
      accessibilityHint={accessibilityHint ?? t('poster.toolRail.reverseHint')}
      accessibilityRole="button"
    >
      <CreatorGlyph
        name="reverse"
        size={IconGrammar.standard}
        color={reversed ? colors.textInverse : colors.textPrimary}
        selected={reversed}
      />
      <Text
        style={[
          styles.label,
          { color: reversed ? colors.textInverse : colors.textSecondary },
        ]}
        numberOfLines={1}
      >
        Reverse
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    minHeight: Control.row,
    borderRadius: Radius.sm,
    // Hairline edge — a chip inside a sheet is a subtle boundary, not a
    // field outline (Stroke.standard is reserved for fields/focus rings).
    borderWidth: Stroke.hairline,
  },
  label: {
    fontFamily: FontFamily.medium,
    fontSize: FontSize.caption,
    letterSpacing: LetterSpacing.normal,
  },
});

// Keep ViewStyle referenced for typed style composition without unused-import
// errors at compile time.
export type ReverseToggleViewStyle = ViewStyle;
