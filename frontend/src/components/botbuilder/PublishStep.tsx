import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { BotBuilderValidationResult } from './botBuilderTypes';
import type { BotBuilderStyles } from './botBuilderStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Step 5: Publish (shown when all required fields are filled) ──

export function PublishStep({
  canPublish,
  canSaveDraft,
  validating,
  validationResult,
  onValidate,
  isSaving,
  publishTitle,
  onSaveDraft,
  onPublish,
  colors,
  styles }: {
  canPublish: boolean;
  canSaveDraft: boolean;
  validating: boolean;
  validationResult: BotBuilderValidationResult | null;
  onValidate: () => void;
  isSaving: boolean;
  publishTitle: string;
  onSaveDraft: () => void;
  onPublish: () => void;
  colors: ThemeColors;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <View style={styles.publishSection}>
      <View style={[styles.publishHeader, { borderBottomColor: colors.border }]}>
        <AppIcon
          name={canPublish ? 'checkmark-circle' : 'ellipse-outline'}
          size={IconSize.md}
          color={canPublish ? 'successText' : 'textMuted'}
          opticalCenter
          accessible={false}
        />
        <Text style={[styles.publishTitle, { color: colors.textPrimary }]}>
          {canPublish ? t('builder.publish.ready') : t('builder.publish.saveDraftOnly')}
        </Text>
      </View>

      {/* Validation status */}
      {canPublish ? (
        <View style={styles.validationRow}>
          <Pressable
            style={({ pressed }) => [
              styles.validateBtn,
              { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
            ]}
            onPress={onValidate}
            disabled={validating}
            accessibilityRole="button"
            accessibilityLabel={t('builder.publish.validateA11y')}
          >
            {validating ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <Text style={[styles.validateBtnText, { color: colors.textSecondary }]}>
                {validationResult ? t('builder.publish.revalidate') : t('builder.publish.validate')}
              </Text>
            )}
          </Pressable>
          {validationResult ? (
            <View style={styles.validationResult}>
              <Text
                style={[
                  styles.validationStatus,
                  { color: validationResult.valid ? colors.successText : colors.dangerText },
                ]}
              >
                {validationResult.valid ? t('builder.publish.valid') : t('builder.publish.issuesFound')}
              </Text>
              {validationResult.validationError ? (
                <Text style={[styles.validationError, { color: colors.dangerText }]}>
                  {validationResult.validationError}
                </Text>
              ) : null}
              {validationResult.runtimeReady === false && validationResult.runtimeReadinessReason ? (
                <Text style={[styles.validationError, { color: colors.warningText }]}>
                  {validationResult.runtimeReadinessReason}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={[styles.publishHint, { color: colors.textMuted }]}>
          {canSaveDraft
            ? t('builder.publish.missingForPublish')
            : t('builder.publish.missingForDraft')}
        </Text>
      )}

      <View style={styles.actions}>
        <AppButton
          title={t('builder.publish.saveDraft')}
          variant="secondary"
          size="md"
          onPress={onSaveDraft}
          disabled={!canSaveDraft}
          loading={isSaving}
          style={styles.action}
        />
        <AppButton
          title={publishTitle}
          variant="primary"
          size="md"
          onPress={onPublish}
          disabled={!canPublish || (validationResult !== null && !validationResult.valid)}
          loading={isSaving}
          style={styles.action}
        />
      </View>
    </View>
  );
}
