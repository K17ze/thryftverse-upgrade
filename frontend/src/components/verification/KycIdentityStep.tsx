import React from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatDobInput } from '../../domain/verification';

export interface KycIdentityStepProps {
  fullName: string;
  dob: string;
  onFullNameChange: (v: string) => void;
  onDobChange: (v: string) => void;
  onNext: () => void;
  canProceed: boolean;
}

/**
 * Identity details collected by Thryftverse before the provider handoff.
 * Document capture and the selfie/liveness step happen inside the hosted
 * Stripe Identity flow — we never collect ID media locally.
 */
export function KycIdentityStep({
  fullName,
  dob,
  onFullNameChange,
  onDobChange,
  onNext,
  canProceed,
}: KycIdentityStepProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');

  return (
    <View style={styles.container}>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {t('kyc.fullNameLabel')}
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
          value={fullName}
          onChangeText={onFullNameChange}
          placeholder={t('kyc.fullNamePlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
          accessibilityLabel={t('kyc.fullNameA11y')}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {t('kyc.dobLabel')}
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
          value={dob}
          onChangeText={(v) => onDobChange(formatDobInput(v))}
          placeholder={t('kyc.dobPlaceholder')}
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          maxLength={10}
          accessibilityLabel={t('kyc.dobA11y')}
          accessibilityHint={t('kyc.dobHint')}
        />
      </View>

      <View
        style={[
          styles.note,
          {
            backgroundColor: colors.brandSubtle,
            borderColor: colors.border,
          },
        ]}
        accessibilityLiveRegion="polite"
      >
        <AppIcon name="protection" variant="filled" size="md" color={colors.brand} decorative />
        <Text style={[styles.noteText, { color: colors.textSecondary }]}>
          {t('kyc.providerNote')}
        </Text>
      </View>

      <AppButton
        title={t('kyc.continueToReview')}
        onPress={onNext}
        variant="primary"
        disabled={!canProceed}
        accessibilityLabel={t('kyc.continueToReviewA11y')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Space.md,
  },
  field: {
    gap: Space.xs,
  },
  label: {
    fontFamily: TypographyV2.label.fontFamily,
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
  },
  input: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    minHeight: Control.row,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
  },
  noteText: {
    flex: 1,
    fontFamily: TypographyV2.caption.fontFamily,
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
  },
});
