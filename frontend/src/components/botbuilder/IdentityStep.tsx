import React from 'react';
import type { ThemeColors } from '../../theme/ThemeContext';
import { AppInput } from '../ui/AppInput';
import { CollapsibleStep } from './CollapsibleStep';
import type { BotBuilderStyles } from './botBuilderStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Step 2: Identity (collapsible, shown after Step 1 has content) ──

export function IdentityStep({
  name,
  onNameChange,
  nameError,
  description,
  onDescriptionChange,
  commandHint,
  onCommandHintChange,
  complete,
  open,
  onToggle,
  colors,
  styles }: {
  name: string;
  onNameChange: (value: string) => void;
  nameError: string | undefined;
  description: string;
  onDescriptionChange: (value: string) => void;
  commandHint: string;
  onCommandHintChange: (value: string) => void;
  complete: boolean;
  open: boolean;
  onToggle: () => void;
  colors: ThemeColors;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <CollapsibleStep
      stepNumber={2}
      title={t('builder.steps.identity')}
      detail={t('builder.steps.identityDetail')}
      complete={complete}
      open={open}
      onToggle={onToggle}
      colors={colors}
      styles={styles}
    >
      <AppInput
        label={t('builder.fields.name')}
        value={name}
        onChangeText={onNameChange}
        placeholder={t('builder.fields.namePlaceholder')}
        maxLength={40}
        errorText={nameError}
        accessibilityLabel={t('builder.fields.nameA11y')}
      />
      <AppInput
        label={t('builder.fields.shortDescription')}
        value={description}
        onChangeText={onDescriptionChange}
        placeholder={t('builder.fields.descriptionPlaceholder')}
        multiline
        maxLength={240}
        inputContainerStyle={styles.multilineShort}
        inputStyle={styles.multilineInput}
        accessibilityLabel={t('builder.fields.descriptionA11y')}
      />
      <AppInput
        label={t('builder.fields.commandHint')}
        value={commandHint}
        onChangeText={onCommandHintChange}
        placeholder="/ask"
        maxLength={20}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={t('builder.fields.commandHintA11y')}
      />
    </CollapsibleStep>
  );
}
