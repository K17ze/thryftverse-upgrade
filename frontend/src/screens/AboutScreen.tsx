import React, { useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Linking,
  Share } from 'react-native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useSettingsPreferences } from '../context/SettingsPreferencesContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AnimatedPressable } from '../components/AnimatedPressable';
import * as StoreReview from 'expo-store-review';
import Constants from 'expo-constants';
import { Control, HitSlop, Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { DRAWING_EMOJI_ATTRIBUTION, DRAWING_EMOJI_CREDIT_TITLE, DRAWING_EMOJI_LICENSE_URL, DRAWING_EMOJI_SOURCE_URL } from '../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { useAppTranslation } from '../i18n/useAppTranslation';
type Props = NativeStackScreenProps<RootStackParamList, 'About'>;

// Number of taps on the version row required to toggle developer mode.
const DEVELOPER_MODE_TAP_THRESHOLD = 7;
// Reset the tap counter after this many milliseconds of inactivity.
const DEVELOPER_MODE_TAP_RESET_MS = 1500;

export default function AboutScreen({ navigation }: Props) {
  const { t } = useAppTranslation('settings');
  const { show } = useToast();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { developerMode, setDeveloperMode } = useSettingsPreferences();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const versionTapCountRef = useRef(0);
  const lastVersionTapRef = useRef(0);

  const handleVersionTap = () => {
    const now = Date.now();
    // Reset the counter if too much time has passed since the last tap.
    if (now - lastVersionTapRef.current > DEVELOPER_MODE_TAP_RESET_MS) {
      versionTapCountRef.current = 0;
    }
    lastVersionTapRef.current = now;
    versionTapCountRef.current += 1;

    // Light haptic on each tap toward the threshold for tactile feedback.
    haptic.light();

    if (versionTapCountRef.current >= DEVELOPER_MODE_TAP_THRESHOLD) {
      versionTapCountRef.current = 0;
      const nextMode = !developerMode;
      setDeveloperMode(nextMode);
      haptic.medium();
      show(
        nextMode
          ? 'Developer mode enabled — Advanced & developer settings are now visible.'
          : 'Developer mode disabled.',
        nextMode ? 'success' : 'info',
      );
    }
  };

  const handleOpenExternal = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      show('Unable to open link', 'error');
    }
  };

  const handleShareApp = async () => {
    haptic.light();
    try {
      await Share.share({
        message: 'Check out Thryftverse — the marketplace for second-hand fashion. https://thryftverse.com',
        title: 'Thryftverse' });
    } catch {}
  };

  const handleRateApp = () => {
    haptic.light();
    // Native in-app review prompt first — no store URL needed. If unavailable
    // (e.g. Expo Go, or the OS quota is exhausted), fall back to the store
    // listing URL built from the real app identifiers — never a placeholder.
    void (async () => {
      try {
        if (await StoreReview.isAvailableAsync()) {
          await StoreReview.requestReview();
          return;
        }
        const url = StoreReview.storeUrl();
        if (url) {
          await handleOpenExternal(url);
        } else {
          show('Ratings open once the app is listed on the store', 'info');
        }
      } catch {
        show('Unable to open link', 'error');
      }
    })();
  };

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('sections.about')} subtitle="Thryftverse app information" onBack={() => navigation.goBack()} />}>
        {/* Hero summary — brand identity. Tapping the version row 7 times
            toggles developer mode, which reveals the "Advanced & developer"
            section in Settings. The tap target is intentionally undiscoverable
            so ordinary consumers never encounter developer tooling. */}
        <View style={styles.heroCard}>
          <View style={styles.heroRow}>
            <View style={styles.brandIcon}>
              <AppIcon name="storefront" size={IconSize.hero} color="brand" opticalCenter accessible={false} />
            </View>
            <View style={styles.heroText}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE.utility} style={styles.brandName}>Thryftverse</Text>
              <AnimatedPressable
                scaleValue={0.98}
                hapticFeedback="light"
                onPress={handleVersionTap}
                accessibilityRole="text"
                accessibilityLabel="Thryftverse version"
                hitSlop={HitSlop.around(Control.iconCompact)}
              >
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={styles.brandVersion}>
                  {`Version ${Constants.expoConfig?.version ?? '1.0.0'} (Build ${Constants.expoConfig?.ios?.buildNumber ?? Constants.expoConfig?.android?.versionCode ?? 'dev'})`}
                  {developerMode ? ' · Developer' : ''}
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>

        <SettingsSection title="Legal">
          <SettingsRow icon="document" title={t('rows.termsOfService')} onPress={() => void handleOpenExternal('https://thryftverse.com/terms')} />
          <SettingsRow icon="lock" title={t('rows.privacyPolicy')} onPress={() => void handleOpenExternal('https://thryftverse.com/privacy')} />
          <SettingsRow icon="document" title="Cookie Policy" onPress={() => void handleOpenExternal('https://thryftverse.com/cookies')} isLast />
        </SettingsSection>

        <SettingsSection title={t('sections.support')}>
          <SettingsRow icon="help" title={t('rows.helpCentre')} onPress={() => navigation.navigate('HelpSupport')} />
          <SettingsRow icon="star" title="Rate Thryftverse" onPress={handleRateApp} />
          <SettingsRow icon="share" title="Share with friends" onPress={() => void handleShareApp()} isLast />
        </SettingsSection>

        <SettingsSection title={t('artwork.credits')}>
          <SettingsRow icon="document" title={DRAWING_EMOJI_CREDIT_TITLE} subtitle={DRAWING_EMOJI_ATTRIBUTION}
            accessibilityLabel={DRAWING_EMOJI_ATTRIBUTION}
            accessibilityHint={t('artwork.sourceHint')}
            onPress={() => void handleOpenExternal(DRAWING_EMOJI_SOURCE_URL)} />
          <SettingsRow icon="document" title={t('artwork.license')}
            accessibilityHint={t('artwork.licenseHint')}
            onPress={() => void handleOpenExternal(DRAWING_EMOJI_LICENSE_URL)} isLast />
        </SettingsSection>

        <View style={{ height: Space.xl }} />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  heroCard: {
    alignItems: 'center',
    marginVertical: Space.lg },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  heroText: {
    flex: 1 },
  brandIcon: {
    width: Space.xl + Space.xl,
    height: Space.xl + Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center' },
  brandName: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.screenTitle.letterSpacing },
  brandVersion: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs } });
}
