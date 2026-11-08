/**
 * AccessibilitySettingsScreen — text size, reduced motion, high contrast.
 *
 * Integrates with React Native's Accessibility API and the app's theme
 * system to provide user-controlled accessibility preferences.
 *
 * Per AGENTS.md §4: flat canvas with hairline separators. Toggle rows use
 * SettingsRow with transparent icon hit targets. Text size uses a visual
 * segmented selector with live preview.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Typography, LetterSpacing } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { RootStackParamList } from '../navigation/types';
import { useAccessibilityPreferences } from '../context/AccessibilityPreferencesContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { TextSize } from '../preferences/accessibilityPreferences';

type Props = NativeStackScreenProps<RootStackParamList, 'AccessibilitySettings'>;

/** Label is an i18n key under settings.accessibilitySettings — resolved at
 *  render time so the selector follows the active locale. */
type SizeLabelKey = 'sizeSmall' | 'sizeMedium' | 'sizeLarge' | 'sizeXlarge';
// `sample` is the on-screen preview size for each stop and mirrors
// TEXT_SIZE_SCALE against the 15pt medium base, so the preview the person taps
// is the size they will actually get.
const TEXT_SIZES: { value: TextSize; labelKey: SizeLabelKey; sample: number }[] = [
  { value: 'small', labelKey: 'sizeSmall', sample: 13 },
  { value: 'medium', labelKey: 'sizeMedium', sample: 15 },
  { value: 'large', labelKey: 'sizeLarge', sample: 17 },
  { value: 'xlarge', labelKey: 'sizeXlarge', sample: 22 },
];

interface ToggleConfig {
  key: string;
  label: string;
  description: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  value: boolean;
  onToggle: (v: boolean) => void;
}

export default function AccessibilitySettingsScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t: ts } = useAppTranslation('settings');
  const {
    textSize,
    reducedMotion,
    highContrast,
    setTextSize: setContextTextSize,
    setReducedMotion: setContextReducedMotion,
    setHighContrast: setContextHighContrast } = useAccessibilityPreferences();

  // Live preview text — shows the user exactly how their selected text size
  // will look in context. Immediate feedback on settings reduces uncertainty
  // and builds confidence that the change is real.
  const previewFontSize = TEXT_SIZES.find((t) => t.value === textSize)?.sample ?? TypographyV2.body.size;

  const motionToggles: ToggleConfig[] = [
    {
      key: 'reducedMotion',
      label: ts('accessibilitySettings.reduceMotion'),
      description: ts('accessibilitySettings.reduceMotionDesc'),
      icon: 'pause-outline',
      iconColor: colors.commerceTrust,
      value: reducedMotion,
      onToggle: (v) => { haptic.selection(); setContextReducedMotion(v); } },
  ];

  // Only preferences with real global consumers are surfaced as toggles.
  // "Bold text" and "screen reader hints" were removed (audit M4): font
  // weight and per-element hints cannot be applied to raw <Text> nodes
  // app-wide, so the toggles were decorative — a Truthful UI violation.
  const displayToggles: ToggleConfig[] = [
    {
      key: 'highContrast',
      label: ts('accessibilitySettings.highContrast'),
      description: ts('accessibilitySettings.highContrastDesc'),
      icon: 'contrast-outline',
      iconColor: colors.antiqueGold,
      value: highContrast,
      onToggle: (v) => { haptic.selection(); setContextHighContrast(v); } },
  ];

  const renderToggleRow = (config: ToggleConfig, index: number, total: number) => (
    <SettingsRow
      key={config.key}
      icon={config.icon}
      iconColor={config.iconColor}
      title={config.label}
      subtitle={config.description}
      toggleValue={config.value}
      onToggle={config.onToggle}
      isFirst={index === 0}
      isLast={index === total - 1}
    />
  );

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={<FlagshipHeader title={ts('accessibilitySettings.title')} onBack={() => navigation.goBack()} />}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Text Size — visual segmented selector with live preview */}
        <SettingsSection title={ts('accessibilitySettings.textSizeTitle')} description={ts('accessibilitySettings.textSizeDescription')}>
          <View style={styles.textSizeOptions}>
            {TEXT_SIZES.map((option, index) => {
              const isSelected = textSize === option.value;
              return (
                <AnimatedPressable
                  key={option.value}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  style={[
                    styles.textSizeOption,
                    index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
                    isSelected && { backgroundColor: colors.brand },
                  ]}
                  onPress={() => { haptic.selection(); setContextTextSize(option.value); }}
                  accessibilityRole="button"
                  accessibilityLabel={ts('accessibilitySettings.sizeOptionA11y', { label: ts(`accessibilitySettings.${option.labelKey}`) })}
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
                    style={[
                      styles.textSizeSample,
                      { fontSize: option.sample },
                      isSelected && { color: colors.textInverse },
                    ]}
                  >
                    Aa
                  </Text>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
                    style={[
                      styles.textSizeLabel,
                      isSelected && { color: colors.textInverse },
                    ]}
                  >
                    {ts(`accessibilitySettings.${option.labelKey}`)}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </View>

          {/* Live preview — flat text block, no card wrapper.
              Shows how body text will look at the selected size. */}
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={styles.previewLabel}>{ts('accessibilitySettings.preview')}</Text>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
            style={[
              styles.previewText,
              {
                fontSize: previewFontSize,
                fontFamily: Typography.family.regular,
                color: colors.textPrimary,
                lineHeight: previewFontSize + 6 },
            ]}
          >
            {ts('accessibilitySettings.previewText')}
          </Text>
        </SettingsSection>

        {/* Motion */}
        <SettingsSection title={ts('accessibilitySettings.motionSection')}>
          {motionToggles.map((cfg, i) => renderToggleRow(cfg, i, motionToggles.length))}
        </SettingsSection>

        {/* Display */}
        <SettingsSection title={ts('accessibilitySettings.displaySection')}>
          {displayToggles.map((cfg, i) => renderToggleRow(cfg, i, displayToggles.length))}
        </SettingsSection>

        {/* Info note — flat row, no card wrapper */}
        <SettingsSection title={ts('accessibilitySettings.deviceSection')}>
          <SettingsRow
            icon="information-circle-outline"
            title={ts('accessibilitySettings.deviceNote')}
            subtitle={ts('accessibilitySettings.deviceNoteDesc')}
            isFirst
            isLast
          />
        </SettingsSection>

        <View style={{ height: Space.xxl }} />
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: { paddingHorizontal: Space.md, paddingBottom: ChromeGeometry.screenBottomInset },

    // Text size selector
    textSizeOptions: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      overflow: 'hidden' },
    textSizeOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      paddingVertical: Space.md },
    textSizeSample: {
      fontFamily: Typography.family.bold,
      color: colors.textPrimary },
    textSizeLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    previewLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: LetterSpacing.caps,
      marginTop: Space.md,
      marginBottom: Space.sm },
    previewText: {} });
}
