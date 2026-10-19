import React from 'react';
import { Text, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { ChatAgentConfig } from '../../domain';
import type {
  ResponseLength,
  Tone,
  TriggerMode } from '../../platform/agents/agentDefinition';
import { AppInput } from '../ui/AppInput';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CollapsibleStep } from './CollapsibleStep';
import { OptionGrid } from './OptionGrid';
import { ChoiceList } from './ChoiceList';
import { REASONING_EFFORTS, TRIGGERS } from './botBuilderTypes';
import type { BotBuilderStyles } from './botBuilderStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Step 3: Behaviour (collapsible, shown after Step 2) ──

export function BehaviorStep({
  triggerMode,
  onTriggerModeChange,
  slug,
  tone,
  onToneChange,
  responseLength,
  onResponseLengthChange,
  reasoningEffort,
  onReasoningEffortChange,
  starterOne,
  onStarterOneChange,
  starterTwo,
  onStarterTwoChange,
  complete,
  open,
  onToggle,
  colors,
  styles }: {
  triggerMode: TriggerMode;
  onTriggerModeChange: (value: TriggerMode) => void;
  slug: string;
  tone: Tone;
  onToneChange: (value: Tone) => void;
  responseLength: ResponseLength;
  onResponseLengthChange: (value: ResponseLength) => void;
  reasoningEffort: ChatAgentConfig['reasoningEffort'];
  onReasoningEffortChange: (value: ChatAgentConfig['reasoningEffort']) => void;
  starterOne: string;
  onStarterOneChange: (value: string) => void;
  starterTwo: string;
  onStarterTwoChange: (value: string) => void;
  complete: boolean;
  open: boolean;
  onToggle: () => void;
  colors: ThemeColors;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <CollapsibleStep
      stepNumber={3}
      title={t('builder.steps.behaviour')}
      detail={t('builder.steps.behaviourDetail')}
      complete={complete}
      open={open}
      onToggle={onToggle}
      colors={colors}
      styles={styles}
    >
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.triggerMode')}</Text>
      <ChoiceList
        options={TRIGGERS.map((option) => ({
          value: option.value,
          label: t(`builder.triggers.${option.value}.label`),
          detail: t(`builder.triggers.${option.value}.detail`),
        }))}
        selected={triggerMode}
        onSelect={(value) => onTriggerModeChange(value as TriggerMode)}
      />
      {triggerMode === 'mention' && slug ? (
        <View style={styles.invocationPreview}>
          <AppIcon name="at" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
          <Text style={styles.invocationText}>{t('builder.fields.mentionPreview', { slug })}</Text>
        </View>
      ) : null}
      {triggerMode === 'always' ? (
        <View style={styles.caution}>
          <AppIcon name="info" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
          <Text style={styles.cautionText}>
            {t('builder.fields.alwaysCaution')}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.tone')}</Text>
      <OptionGrid
        options={(['focused', 'warm', 'expert'] as const).map((value) => ({
          value,
          label: t(`builder.tones.${value}`),
        }))}
        selected={tone}
        onSelect={(value) => onToneChange(value as Tone)}
      />

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.responseLength')}</Text>
      <OptionGrid
        options={(['concise', 'balanced', 'detailed'] as const).map((value) => ({
          value,
          label: t(`builder.lengths.${value}`),
        }))}
        selected={responseLength}
        onSelect={(value) => onResponseLengthChange(value as ResponseLength)}
      />

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.reasoningEffort')}</Text>
      <OptionGrid
        options={REASONING_EFFORTS.map((option) => ({
          ...option,
          label: t(`builder.efforts.${option.value}`),
        }))}
        selected={reasoningEffort}
        onSelect={(value) => onReasoningEffortChange(value as ChatAgentConfig['reasoningEffort'])}
      />

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.conversationStarters')}</Text>
      <AppInput
        value={starterOne}
        onChangeText={onStarterOneChange}
        placeholder={t('builder.fields.starterOnePlaceholder')}
        maxLength={160}
        accessibilityLabel={t('builder.fields.starterOneA11y')}
      />
      <AppInput
        value={starterTwo}
        onChangeText={onStarterTwoChange}
        placeholder={t('builder.fields.starterTwoPlaceholder')}
        maxLength={160}
        accessibilityLabel={t('builder.fields.starterTwoA11y')}
      />
    </CollapsibleStep>
  );
}
