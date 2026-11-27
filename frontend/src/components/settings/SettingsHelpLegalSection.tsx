import React from 'react';
import { Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import Constants from 'expo-constants';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { getBuildInformation } from '../../platform/buildInformation';
import { useToast } from '../../context/ToastContext';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface SettingsHelpLegalSectionProps {
  /** Opens an external URL, showing an error toast when the link fails. */
  onOpenExternal: (url: string) => void;
}

/** HELP & LEGAL — support, terms, privacy, about (version/legal footer). */
export function SettingsHelpLegalSection({ onOpenExternal }: SettingsHelpLegalSectionProps) {
  const navigation = useNavigation<NavT>();
  const { t: ts } = useAppTranslation('settings');
  const { show } = useToast();
  const build = getBuildInformation();
  const openBuildInformation = () => {
    const unknown = ts('buildInfo.unknown');
    const lines = [
      [ts('buildInfo.revision'), build.revision],
      [ts('buildInfo.source'), ts(`buildInfo.${build.sourceState}`)],
      ...(build.fingerprint ? [[ts('buildInfo.fingerprint'), build.fingerprint]] : []),
      [ts('buildInfo.bundle'), ts(`buildInfo.${build.bundle}`)],
      [ts('buildInfo.application'), build.applicationId],
      [ts('buildInfo.version'), build.version],
      [ts('buildInfo.nativeBuild'), build.build],
      [ts('buildInfo.environment'), build.environment],
      [ts('buildInfo.dataMode'), build.dataMode],
      [ts('buildInfo.channel'), build.channel],
      [ts('buildInfo.runtime'), build.runtime],
      [ts('buildInfo.update'), build.updateId],
    ].map(([label, value]) => `${label}: ${value ?? unknown}`).join('\n');
    Alert.alert(ts('buildInfo.title'), lines, [
      { text: ts('common:buttons.close'), style: 'cancel' },
      { text: ts('buildInfo.copy'), onPress: () => {
        void Clipboard.setStringAsync(lines).then(
          copied => show(ts(copied ? 'buildInfo.copied' : 'buildInfo.copyFailed'), copied ? 'success' : 'error'),
          () => show(ts('buildInfo.copyFailed'), 'error'),
        );
      } },
    ], { cancelable: true });
  };

  return (
    <SettingsSection title={ts('sections.helpLegal')}>
      <SettingsRow
        icon="help"
        title={ts('rows.helpCentre')}
        onPress={() => navigation.navigate('HelpSupport')}
        isFirst
      />
      <SettingsRow
        icon="document"
        title={ts('rows.termsOfService')}
        onPress={() => void onOpenExternal('https://thryftverse.com/terms')}
      />
      <SettingsRow
        glyph="privacy-document"
        title={ts('rows.privacyPolicy')}
        onPress={() => void onOpenExternal('https://thryftverse.com/privacy')}
      />
      <SettingsRow
        icon="info"
        title={ts('rows.aboutThryftverse')}
        value={`v${Constants.expoConfig?.version ?? '1.0.0'}`}
        onPress={() => navigation.navigate('About')}
      />
      <SettingsRow
        icon="code-slash-outline"
        title={ts('buildInfo.title')}
        subtitle={ts(`buildInfo.${build.bundle}`)}
        value={build.revision?.slice(0, 8)}
        onPress={openBuildInformation}
        isLast
      />
    </SettingsSection>
  );
}
