import React from 'react';
import { View, Text, TextInput, Pressable, ScrollView } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { SettingsSection } from '../settings/SettingsSection';
import { SettingsRow } from '../settings/SettingsRow';
import { SettingsInfoBanner } from '../settings/SettingsInfoBanner';
import { VerificationFlowCard } from './VerificationFlowCard';
import { VerificationFlowNav } from './VerificationFlowNav';
import { createVerificationScreenStyles } from './verificationScreenStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  TAX_RESIDENCE_COUNTRIES,
  dac7StepKey,
  resolveDac7RowSubtitleKey } from '../../domain/verification';
import type { UseDac7FlowResult } from '../../hooks/verification/useDac7Flow';

export interface Dac7SectionProps {
  /** The DAC7 flow hook result — step machine, fields, submit wiring. */
  flow: UseDac7FlowResult;
  /** Backend-authoritative: tax info has been provided. */
  completed: boolean;
  /** Persisted tax-residence country from the backend record, when present. */
  savedCountry: string | null | undefined;
}

/**
 * The DAC7 tax-information surface: the status row plus the in-screen
 * details form (TIN, country of tax residence, self-declaration).
 */
export function Dac7Section({ flow, completed, savedCountry }: Dac7SectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');
  const styles = React.useMemo(() => createVerificationScreenStyles(colors), [colors]);
  return (
    <>
      <SettingsSection title={t('dac7.sectionTitle')}>
        <SettingsRow
          icon="document-text-outline"
          iconColor={completed ? colors.brand : colors.textMuted}
          title={t('dac7.rowTitle')}
          subtitle={t(resolveDac7RowSubtitleKey(completed), {
            country: savedCountry ?? flow.country })}
          onPress={flow.toggleOpen}
          isFirst
          isLast
        />
      </SettingsSection>

      {flow.step !== 'status' ? (
        <VerificationFlowCard
          title={t(dac7StepKey(flow.step))}
          onClose={flow.cancel}
          closeAccessibilityLabel={t('dac7.cancelA11y')}
          closeAccessibilityHint={t('dac7.cancelA11yHint')}
        >
          {flow.step === 'details' ? (
            <>
              <SettingsInfoBanner
                icon="information-circle-outline"
                text={t('dac7.infoBanner')}
              />
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dac7.tinLabel')}</Text>
              <TextInput
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                value={flow.tin}
                onChangeText={flow.setTin}
                placeholder={t('dac7.tinPlaceholder')}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="characters"
                returnKeyType="done"
              />
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dac7.countryLabel')}</Text>
              <ScrollView keyboardShouldPersistTaps="handled"
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.countryScroll}
                contentContainerStyle={styles.countryScrollContent}
              >
                {TAX_RESIDENCE_COUNTRIES.map((code) => (
                  <Pressable
                    key={code}
                    style={[
                      styles.countryChip,
                      {
                        borderColor: flow.country === code ? colors.brand : colors.border,
                        backgroundColor: flow.country === code ? colors.brandSubtle : colors.surfaceAlt },
                    ]}
                    onPress={() => flow.selectCountry(code)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: flow.country === code }}
                    accessibilityLabel={t('dac7.countrySelectA11y', { code })}
                  >
                    <Text style={[styles.countryChipText, { color: flow.country === code ? colors.brand : colors.textPrimary }]}>
                      {code}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable
                style={styles.checkboxRow}
                onPress={flow.toggleSelfDeclared}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: flow.selfDeclared }}
                accessibilityLabel={t('dac7.confirmA11y')}
              >
                <AppIcon
                  name={flow.selfDeclared ? 'checkbox-outline' : 'square-outline'}
                  size="md"
                  color={flow.selfDeclared ? 'brand' : 'textMuted'}
                  decorative
                />
                <Text style={[styles.checkboxText, { color: colors.textSecondary }]}>
                  {t('dac7.confirmLabel')}
                </Text>
              </Pressable>
              <VerificationFlowNav
                onBack={flow.cancel}
                backLabel={t('dac7.cancel')}
                backAccessibilityLabel={t('dac7.cancelActionA11y')}
                onPrimary={flow.submit}
                primaryLabel={t('dac7.save')}
                primaryAccessibilityLabel={t('dac7.saveA11y')}
                primaryLoading={flow.isSubmitting}
              />
            </>
          ) : null}
        </VerificationFlowCard>
      ) : null}
    </>
  );
}
