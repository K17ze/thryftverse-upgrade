import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useHaptic } from '../hooks/useHaptic';
import { parseApiError } from '../lib/apiClient';
import { requestMyDataExport } from '../services/accountApi';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { Space, Radius, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
type Props = NativeStackScreenProps<RootStackParamList, 'AccountControl'>;

export default function AccountControlScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const twoFactorEnabled = useStore((state) => state.twoFactorEnabled);
  const { show } = useToast();
  const { t: ts } = useAppTranslation('settings');
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [isExporting, setIsExporting] = useState(false);

  const handleDownloadData = useCallback(async () => {
    if (!currentUser?.id) {
      show(ts('accountControl.signInRequired'), 'error');
      return;
    }
    setIsExporting(true);
    try {
      const result = await requestMyDataExport();
      const recordText = result.estimatedRecords > 0 ? ` (${result.estimatedRecords} records)` : '';
      show(ts('accountControl.exportSuccess', { records: recordText, requestId: result.requestId }), 'success');
    } catch (error) {
      const parsed = parseApiError(error, ts('accountControl.exportFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsExporting(false);
    }
  }, [currentUser?.id, show]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={ts('accountControl.title')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: insets.bottom + Space.lg }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {/* Security & sessions — the settings hub row promises "Security,
            sessions, password" for this destination (rows.accountControl
            Subtitle); these rows make the promise true by routing to the
            surfaces that already own each concern. */}
        <SettingsSection title={ts('accountControl.securityTitle')}>
          <SettingsRow
            glyph="security-lock"
            title={ts('rows.changePassword')}
            subtitle={ts('accountControl.passwordSubtitle')}
            onPress={() => navigation.navigate('ChangePassword')}
            isFirst
          />
          <SettingsRow
            glyph="security-lock"
            title={ts('accountControl.twoFactorRow')}
            subtitle={twoFactorEnabled ? ts('rows.twoFAEnabled') : ts('rows.twoFADisabled')}
            onPress={() => navigation.navigate('TwoFactorSetup')}
          />
          <SettingsRow
            glyph="history-clock"
            title={ts('rows.devicesSessions')}
            subtitle={ts('rows.devicesSessionsSubtitle')}
            onPress={() => navigation.navigate('AccountSecurity')}
            isLast
          />
        </SettingsSection>

        {/* Download data — flat section, no card wrapper or decorative icon circle */}
        <SettingsSection
          title={ts('accountControl.exportTitle')}
          description={ts('accountControl.exportDescription')}
        >
          <View style={styles.optionActionWrap}>
            <AnimatedPressable
              style={[styles.optionBtn, { borderColor: colors.border }]}
              onPress={handleDownloadData}
              disabled={isExporting}
              activeOpacity={0.8}
              scaleValue={0.98}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={ts('accountControl.requestExportA11y')}
              accessibilityState={{ disabled: isExporting }}
            >
              {isExporting ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <Text style={[styles.optionBtnText, { color: colors.textPrimary }]}>{ts('accountControl.requestExport')}</Text>
              )}
            </AnimatedPressable>
          </View>
          {/* The request above starts the export; its async lifecycle
              (processing → ready → expired) is owned by DataExport. */}
          <SettingsRow
            icon="download"
            title={ts('accountControl.exportStatusRow')}
            subtitle={ts('accountControl.exportStatusSubtitle')}
            onPress={() => navigation.navigate('DataExport')}
            isLast
          />
        </SettingsSection>

        {/* Delete account — removed from this screen. The destructive
            delete ritual lives at the bottom of the settings hub as a
            dedicated danger row (§4 destructive separation principle). */}
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  optionActionWrap: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  optionBtn: {
    borderRadius: Radius.md,
    paddingVertical: Space.smPlus,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  optionBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing } });
}
