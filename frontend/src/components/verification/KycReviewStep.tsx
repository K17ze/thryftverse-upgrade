import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface KycReviewStepProps {
  fullName: string;
  dob: string;
  isSubmitting: boolean;
  onSubmit: () => void;
  onBack: () => void;
}

/**
 * Review the details before the provider session is created. Submission
 * errors surface through the flow's toast path (parseApiError), so this
 * step carries no local error banner — the button just stays live for a
 * real retry.
 */
export function KycReviewStep({
  fullName,
  dob,
  isSubmitting,
  onSubmit,
  onBack,
}: KycReviewStepProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');

  return (
    <View style={styles.container}>
      <View style={styles.reviewList}>
        <View
          style={[
            styles.reviewRow,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.reviewLabel, { color: colors.textMuted }]}>
            {t('kyc.reviewName')}
          </Text>
          <Text style={[styles.reviewValue, { color: colors.textPrimary }]}>
            {fullName}
          </Text>
        </View>
        <View
          style={[
            styles.reviewRow,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.reviewLabel, { color: colors.textMuted }]}>
            {t('kyc.reviewDob')}
          </Text>
          <Text style={[styles.reviewValue, { color: colors.textPrimary }]}>
            {dob}
          </Text>
        </View>
      </View>

      <View
        style={[styles.privacyNote, { borderColor: colors.borderSubtle }]}
        accessibilityLiveRegion="polite"
      >
        {/* Decorative: the privacy note text states the assurance; the glyph marks the note. */}
        <AppIcon name="lock" size="md" color={colors.textMuted} decorative />
        <Text style={[styles.privacyText, { color: colors.textMuted }]}>
          {t('kyc.privacyNote')}
        </Text>
      </View>

      <View style={styles.actions}>
        <AppButton
          title={t('kyc.back')}
          onPress={onBack}
          variant="secondary"
          accessibilityLabel={t('kyc.backToIdentityA11y')}
        />
        <AppButton
          title={t('kyc.submit')}
          onPress={onSubmit}
          variant="primary"
          loading={isSubmitting}
          accessibilityLabel={t('kyc.submitA11y')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Space.md,
  },
  reviewList: {
    gap: Space.sm,
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    minHeight: Control.row,
    gap: Space.sm,
  },
  reviewLabel: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
  },
  reviewValue: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    textAlign: 'right',
    flexShrink: 1,
  },
  privacyNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  privacyText: {
    flex: 1,
    fontFamily: TypographyV2.caption.fontFamily,
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
  },
  actions: {
    flexDirection: 'row',
    gap: Space.sm,
  },
});
