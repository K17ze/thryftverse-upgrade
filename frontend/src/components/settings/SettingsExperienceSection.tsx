import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { CURRENCIES, SupportedCurrencyCode } from '../../constants/currencies';
import {
  SupportedLanguageOption,
  getLanguageEndonym } from '../../preferences/settingsPreferences';
import {
  getThemePreferenceLabel,
  ThemePreference } from '../../theme/themePreference';
import {
  getAccentPresetLabel,
  type AccentPreset } from '../../theme/accentPreference';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { useCommandPaletteStore } from '../../hooks/useCommandPalette';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface SettingsExperienceSectionProps {
  themePreference: ThemePreference;
  accentPreset: AccentPreset;
  displayModeLabel: string;
  currencyCode: SupportedCurrencyCode;
  selectedLanguage: SupportedLanguageOption;
  onOpenThemePicker: () => void;
  onOpenAccentPicker: () => void;
  onCycleDisplayMode: () => void;
  onOpenCurrencyPicker: () => void;
  onOpenLanguagePicker: () => void;
  onClearSearchHistory: () => void;
}

/** EXPERIENCE — appearance, language, currency, accessibility,
 *  recommendations. */
export function SettingsExperienceSection({
  themePreference,
  accentPreset,
  displayModeLabel,
  currencyCode,
  selectedLanguage,
  onOpenThemePicker,
  onOpenAccentPicker,
  onCycleDisplayMode,
  onOpenCurrencyPicker,
  onOpenLanguagePicker,
  onClearSearchHistory }: SettingsExperienceSectionProps) {
  const navigation = useNavigation<NavT>();
  const { t: ts } = useAppTranslation('settings');
  const { analyticsOptOut, setAnalyticsOptOut } = useSettingsPreferences();
  const openCommandPalette = useCommandPaletteStore((s) => s.open);

  return (
    <SettingsSection title={ts('sections.experience')}>
      <SettingsRow
        glyph="theme-palette"
        title={ts('rows.theme')}
        value={getThemePreferenceLabel(themePreference)}
        onPress={onOpenThemePicker}
        isFirst
      />
      <SettingsRow
        icon="color-palette-outline"
        title={ts('rows.accentColour')}
        value={getAccentPresetLabel(accentPreset)}
        onPress={onOpenAccentPicker}
      />
      <SettingsRow
        icon="repeat"
        title={ts('rows.currencyDisplay')}
        value={displayModeLabel}
        onPress={onCycleDisplayMode}
      />
      <SettingsRow
        glyph="currency-local"
        title={ts('rows.localCurrency')}
        value={`${currencyCode} (${CURRENCIES[currencyCode].symbol})`}
        onPress={onOpenCurrencyPicker}
      />
      <SettingsRow
        glyph="language-globe"
        title={ts('rows.language')}
        value={getLanguageEndonym(selectedLanguage)}
        onPress={onOpenLanguagePicker}
      />
      <SettingsRow
        glyph="content-sliders"
        title={ts('rows.contentPreferences')}
        subtitle={ts('rows.contentPreferencesSubtitle')}
        onPress={() => navigation.navigate('Personalisation')}
      />
      <SettingsRow
        glyph="ai-smart"
        title={ts('rows.recommendations')}
        subtitle={ts('rows.recommendationsSubtitle')}
        onPress={() => navigation.navigate('AIPreferences')}
      />
      <SettingsRow
        glyph="feed-list"
        title={ts('rows.yourFeed')}
        subtitle={ts('rows.yourFeedSubtitle')}
        onPress={() => navigation.navigate('YourAlgorithm')}
      />
      {/* Sustainability — registered route with real backend prefs; the row
          was the missing entry point (destination existed, no way to reach
          it from the settings hub). */}
      <SettingsRow
        icon="leaf-outline"
        title={ts('rows.sustainability')}
        subtitle={ts('rows.sustainabilitySubtitle')}
        onPress={() => navigation.navigate('SustainabilityPreferences')}
      />
      {/* Poster archive — the user's saved poster library lives in
          settings, not the profile utility rail (posters, not "stories"). */}
      <SettingsRow
        icon="albums-outline"
        title={ts('rows.posterArchive')}
        subtitle={ts('rows.posterArchiveSubtitle')}
        onPress={() => navigation.navigate('PosterArchive')}
      />
      <SettingsRow
        icon="accessibility"
        title={ts('rows.accessibility')}
        subtitle={ts('rows.accessibilitySubtitle')}
        onPress={() => navigation.navigate('AccessibilitySettings')}
      />
      <SettingsRow
        glyph="history-clock"
        title={ts('rows.searchHistory')}
        subtitle={ts('rows.searchHistorySubtitle')}
        onPress={() => void onClearSearchHistory()}
      />
      {/* Command palette — the labelled, discoverable entry point for the
          global search/navigation surface (also reachable by long-pressing
          the Home header search button). */}
      <SettingsRow
        icon="search-outline"
        title={ts('rows.searchCommands')}
        subtitle={ts('rows.searchCommandsSubtitle')}
        onPress={openCommandPalette}
      />
      <SettingsRow
        glyph="connection-link"
        title={ts('rows.dataSharing')}
        subtitle={ts('rows.dataSharingSubtitle')}
        toggleValue={!analyticsOptOut}
        onToggle={(v) => setAnalyticsOptOut(!v)}
        isLast
      />
    </SettingsSection>
  );
}
