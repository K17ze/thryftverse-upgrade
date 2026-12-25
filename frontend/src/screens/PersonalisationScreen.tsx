import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';
import { useHaptic } from '../hooks/useHaptic';
import { AudiencePreferenceGrid } from '../components/personalisation/AudiencePreferenceGrid';
import { FeedMutesSection } from '../components/personalisation/FeedMutesSection';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AppButton } from '../components/ui/AppButton';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { RootStackParamList } from '../navigation/types';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { classifyMutationFailure } from '../lib/requestOutcome';

type PreferencePickerMode = 'categories' | 'brands' | 'members' | null;
type ActivePickerMode = Exclude<PreferencePickerMode, null>;

interface PreferenceOption {
  /** Canonical value persisted to the account — never translated. */
  value: string;
  /** i18n key in the personalisation namespace for the display label. */
  labelKey: string;
}

const CATEGORY_SIZE_OPTIONS: PreferenceOption[] = [
  { value: 'Balanced', labelKey: 'options.categories.balanced' },
  { value: 'Mostly XS-S', labelKey: 'options.categories.mostlyXsS' },
  { value: 'Mostly M-L', labelKey: 'options.categories.mostlyML' },
  { value: 'All sizes', labelKey: 'options.categories.allSizes' },
];
const BRAND_OPTIONS: PreferenceOption[] = [
  { value: 'Any', labelKey: 'options.brands.any' },
  { value: 'Streetwear first', labelKey: 'options.brands.streetwear' },
  { value: 'Luxury first', labelKey: 'options.brands.luxury' },
  { value: 'Vintage first', labelKey: 'options.brands.vintage' },
];
const MEMBER_OPTIONS: PreferenceOption[] = [
  { value: 'Everyone', labelKey: 'options.members.everyone' },
  { value: 'Verified sellers first', labelKey: 'options.members.verifiedFirst' },
  { value: 'People I follow first', labelKey: 'options.members.followedFirst' },
];

const PICKER_OPTION_SETS: Record<ActivePickerMode, PreferenceOption[]> = {
  categories: CATEGORY_SIZE_OPTIONS,
  brands: BRAND_OPTIONS,
  members: MEMBER_OPTIONS,
};

const DEFAULT_GENDER_FILTER = ['Women', 'Men'];
const DEFAULT_CATEGORIES_PREF = 'Balanced';
const DEFAULT_BRANDS_PREF = 'Any';
const DEFAULT_MEMBERS_PREF = 'Everyone';

export default function PersonalisationScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<RootStackParamList, 'Personalisation'>>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const personalisationPreferences = useStore((state) => state.personalisationPreferences);
  const updatePersonalisationPreferences = useStore((state) => state.updatePersonalisationPreferences);
  const genderFilter = personalisationPreferences.genderFilter;
  const categoriesAndSizesPref = personalisationPreferences.categoriesAndSizesPref;
  const brandsPref = personalisationPreferences.brandsPref;
  const membersPref = personalisationPreferences.membersPref;
  const [pickerMode, setPickerMode] = useState<PreferencePickerMode>(null);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });
  const { show } = useToast();
  const haptic = useHaptic();
  const { t } = useAppTranslation('personalisation');
  const fromOnboarding = route.params?.fromOnboarding === true;

  // Browse-first exit (AppNavigator's front-door decision, 2026-12-16):
  // onboarding ends in the guest MainTabs, not a wall at AuthLanding. The
  // user browses; account-bound actions raise the signup wall, and the
  // guest header + the Profile tab's "Sign in" carry the way back to auth.
  // replace() keeps the onboarding screens out of the stack under the app.
  const handleContinue = useCallback(() => {
    haptic.medium();
    navigation.replace('MainTabs');
  }, [haptic, navigation]);

  // Every preference on this page writes the same way. Before, the audience
  // tiles wrote silently — a tile that deselected itself back explained nothing
  // — while the three rows below it toasted. One path now: the write is issued
  // once at a time, controls that cannot be honoured are visibly disabled while
  // one is in flight, and a failure is named as the kind of failure it was
  // (never sent, unconfirmed, or refused). Nothing here claims a preference was
  // saved before the answer arrives, and nothing toasts about a change the
  // reader can already see.
  const [pendingWrite, setPendingWrite] = useState(false);
  const commitPreference = useCallback(
    async (updates: Parameters<typeof updatePersonalisationPreferences>[0], refusalCopy: string) => {
      if (pendingWrite) return;
      setPendingWrite(true);
      try {
        await updatePersonalisationPreferences(updates);
      } catch (error) {
        const outcome = classifyMutationFailure(error);
        show(
          outcome === 'not_sent'
            ? t('mutation.offline')
            : outcome === 'unknown'
              ? t('mutation.unconfirmed')
              : refusalCopy,
          'error',
        );
      } finally {
        setPendingWrite(false);
      }
    },
    [pendingWrite, show, t, updatePersonalisationPreferences],
  );

  const handleSkip = useCallback(() => {
    haptic.light();
    navigation.replace('MainTabs');
  }, [haptic, navigation]);

  const handleSelectGender = useCallback(
    (gender: string) => {
      haptic.light();

      if (gender === 'All') {
        void commitPreference({ genderFilter: ['All'] }, t('mutation.failed'));
        return;
      }

      const withoutAll = genderFilter.filter((g) => g !== 'All');
      const isSelected = withoutAll.includes(gender);
      let next: string[];

      if (isSelected) {
        next = withoutAll.filter((g) => g !== gender);
        if (next.length === 0) {
          next = ['All'];
        }
      } else {
        next = [...withoutAll, gender];
      }

      void commitPreference({ genderFilter: next }, t('mutation.failed'));
    },
    [genderFilter, commitPreference, t, haptic]
  );

  // Picker options are canonical values synced to the account — the picker
  // and the settings rows display their translated labels while the stored
  // value stays the English enum the backend knows.
  const preferenceLabel = useCallback(
    (mode: ActivePickerMode, storedValue: string) => {
      const option = PICKER_OPTION_SETS[mode].find((o) => o.value === storedValue);
      return option ? t(option.labelKey) : storedValue;
    },
    [t]
  );

  const pickerTitle = pickerMode ? t(`picker.${pickerMode}Title`) : t('picker.fallbackTitle');

  const pickerOptions = pickerMode ? PICKER_OPTION_SETS[pickerMode].map((o) => t(o.labelKey)) : [];

  const selectedPickerValue =
    pickerMode === 'categories'
      ? preferenceLabel('categories', categoriesAndSizesPref)
      : pickerMode === 'brands'
      ? preferenceLabel('brands', brandsPref)
      : pickerMode === 'members'
      ? preferenceLabel('members', membersPref)
      : undefined;

  const handleSelectPreference = (label: string) => {
    if (!pickerMode) return;
    // The picker emits the translated label — resolve it back to the
    // canonical stored value before persisting.
    const option = PICKER_OPTION_SETS[pickerMode].find((o) => t(o.labelKey) === label);
    if (!option) return;
    if (pickerMode === 'categories') {
      void commitPreference({ categoriesAndSizesPref: option.value }, t('mutation.failed'));
      return;
    }
    if (pickerMode === 'brands') {
      void commitPreference({ brandsPref: option.value }, t('mutation.failed'));
      return;
    }
    if (pickerMode === 'members') {
      void commitPreference({ membersPref: option.value }, t('mutation.failed'));
    }
  };

  const handleReset = () => {
    setConfirmSheet({
      visible: true,
      title: t('reset.sheetTitle'),
      message: t('reset.sheetMessage'),
      confirmLabel: t('reset.sheetConfirm'),
      onConfirm: () => {
        haptic.medium();
        // A reset is a different promise from a preference change, so its
        // refusal keeps its own words.
        void commitPreference({
          genderFilter: DEFAULT_GENDER_FILTER,
          categoriesAndSizesPref: DEFAULT_CATEGORIES_PREF,
          brandsPref: DEFAULT_BRANDS_PREF,
          membersPref: DEFAULT_MEMBERS_PREF }, t('reset.toastFailed'));
      } });
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('title')}
          onBack={fromOnboarding ? undefined : () => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + Space.xxl + Space.lg },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Visual shopping-audience selection */}
        <SettingsSection title={t('shopFor')}>
          <AudiencePreferenceGrid
            selectedGenders={genderFilter}
            onSelect={handleSelectGender}
            disabled={pendingWrite}
          />
        </SettingsSection>

        {/* Discovery preference rows — flat, hairline-separated. Disabled
            while a write is in flight: the screen's contract is that controls
            which cannot be honoured are visibly disabled, and a row that
            opens a picker whose selection is then silently dropped by the
            pending-write guard is a control that presses and does nothing. */}
        <SettingsSection title={t('discoveryTitle')}>
          <SettingsRow
            icon="grid"
            title={t('rows.categories.title')}
            subtitle={t('rows.categories.subtitle')}
            value={preferenceLabel('categories', categoriesAndSizesPref)}
            onPress={() => { haptic.light(); setPickerMode('categories'); }}
            disabled={pendingWrite}
            isFirst
          />
          <SettingsRow
            icon="bag-handle-outline"
            title={t('rows.brands.title')}
            subtitle={t('rows.brands.subtitle')}
            value={preferenceLabel('brands', brandsPref)}
            onPress={() => { haptic.light(); setPickerMode('brands'); }}
            disabled={pendingWrite}
          />
          <SettingsRow
            icon="people"
            title={t('rows.members.title')}
            subtitle={t('rows.members.subtitle')}
            value={preferenceLabel('members', membersPref)}
            onPress={() => { haptic.light(); setPickerMode('members'); }}
            disabled={pendingWrite}
            isLast
          />
        </SettingsSection>

        {/* Optional reset action — flat, no card wrapper */}
        <View>
          <Pressable
            style={styles.resetBtn}
            onPress={handleReset}
            accessibilityRole="button"
            accessibilityLabel={t('reset.buttonA11y')}
            accessibilityState={{ disabled: pendingWrite }}
          >
            <AppIcon name="refresh" size={IconSize.sm} color="textMuted" accessible={false} />
            <Text style={[styles.resetBtnText, { color: colors.textMuted }]}>{t('reset.button')}</Text>
          </Pressable>
        </View>

        {/* Hidden from your feed — account-backed category/brand mutes
            (migration 427). The component self-gates for guests. */}
        <FeedMutesSection />
      </ScrollView>

      {fromOnboarding && (
        <View style={[styles.onboardingFooter, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <Pressable
            onPress={handleSkip}
            hitSlop={Control.hit / 2}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.skipA11y')}
          >
            <Text style={[styles.skipText, { color: colors.textSecondary }]}>{t('onboarding.skip')}</Text>
          </Pressable>
          <AppButton
            title={t('onboarding.continue')}
            onPress={handleContinue}
            variant="primary"
            size="lg"
            style={styles.continueBtn}
            accessibilityLabel={t('onboarding.continueA11y')}
          />
        </View>
      )}

      {/* 7. BottomSheetPicker */}
      <BottomSheetPicker
        visible={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        title={pickerTitle}
        options={pickerOptions}
        selectedValue={selectedPickerValue}
        onSelect={handleSelectPreference}
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common:buttons.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Scroll
    scrollContent: {
      paddingHorizontal: Space.md },

    // Reset
    resetBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      paddingVertical: Space.md,
      marginTop: Space.sm,
      minHeight: Space.xxl },
    resetBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },

    // Onboarding footer
    onboardingFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
      paddingBottom: Space.md,
      borderTopWidth: StyleSheet.hairlineWidth },
    skipText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    continueBtn: {
      flex: 1,
      marginLeft: Space.md } });
}