import React from 'react';
import { Text } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { AgentCategory } from '../../platform/agents/agentDefinition';
import { AppInput } from '../ui/AppInput';
import { CollapsibleStep } from './CollapsibleStep';
import { OptionGrid } from './OptionGrid';
import { CATEGORIES } from './botBuilderTypes';
import type { BotBuilderStyles } from './botBuilderStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Step 1: Purpose (always visible) ──

export function PurposeStep({
  instructions,
  onInstructionsChange,
  instructionError,
  category,
  onCategoryChange,
  complete,
  colors,
  styles }: {
  instructions: string;
  onInstructionsChange: (value: string) => void;
  instructionError: string | undefined;
  category: AgentCategory;
  onCategoryChange: (value: AgentCategory) => void;
  complete: boolean;
  colors: ThemeColors;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <CollapsibleStep
      stepNumber={1}
      title={t('builder.steps.purpose')}
      detail={t('builder.steps.purposeDetail')}
      complete={complete}
      alwaysOpen
      colors={colors}
      styles={styles}
    >
      <AppInput
        value={instructions}
        onChangeText={onInstructionsChange}
        placeholder={t('builder.fields.instructionsPlaceholder')}
        multiline
        maxLength={8000}
        inputContainerStyle={styles.instructionsInput}
        inputStyle={styles.multilineInput}
        errorText={instructionError}
        helperText={t('builder.fields.instructionsCounter', { count: instructions.length })}
        accessibilityLabel={t('builder.fields.instructionsA11y')}
      />
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.category')}</Text>
      <OptionGrid
        options={CATEGORIES.map((option) => ({
          ...option,
          label: t(`builder.categories.${option.value}`),
        }))}
        selected={category}
        onSelect={(value) => onCategoryChange(value as AgentCategory)}
      />
    </CollapsibleStep>
  );
}
