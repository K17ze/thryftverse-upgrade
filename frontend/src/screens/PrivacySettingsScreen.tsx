import React from 'react';
import { Text, StyleSheet, Linking, Pressable } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { isSellerAwayNow } from '../components/myprofile/awayMode';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { classifyMutationFailure } from '../lib/requestOutcome';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AppDatePicker } from '../components/primitives/AppDatePicker';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { formatShortDate } from '../utils/dateFormat';
import { fetchPrivacyPreferences, updateActivityStatus, updateSearchVisibility } from '../services/accountApi';

type Props = NativeStackScreenProps<RootStackParamList, 'PrivacySettings'>;

// Safety guidance is content, not a control: no row here asserts a state the
// app tracks. The copy lives in the catalogue like everything else the reader
// sees, and the glyph is a neutral shield rather than a green checkmark that
// would read as "you have already done this".
const SAFETY_TIPS = [
  'privacySettings.safety.paymentsInApp',
  'privacySettings.safety.checkTheSeller',
  'privacySettings.safety.reportSuspicious',
] as const;

export default function PrivacySettingsScreen({ navigation }: Props) {
  const { show } = useToast();
  const { t } = useAppTranslation('settings');
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(), []);
  const accountPreferences = useStore((s) => s.accountPreferences);
  const updateAccountPreferences = useStore((s) => s.updateAccountPreferences);
  const blockedCount = useStore((s) => s.blockedUsers.length);

  // Two controls on this screen are properties of the account, not of this
  // device: activity status and search visibility. They are read from the
  // server on mount so the screen never shows a local guess as if it were the
  // account's state, and the write path keeps the same truth afterwards.
  const [activityStatusVisible, setActivityStatusVisible] = React.useState<boolean | null>(null);
  const [searchVisibility, setSearchVisibility] = React.useState<'visible' | 'hidden' | null>(null);
  const [fetchError, setFetchError] = React.useState(false);
  // The row says "this is talking to the server" while a write is in flight,
  // which is the state the user is actually waiting for.
  const [activityStatusSyncing, setActivityStatusSyncing] = React.useState(false);
  const [searchVisibilitySyncing, setSearchVisibilitySyncing] = React.useState(false);
  const mountedRef = React.useRef(true);

  // Draft position for the return-date wheel — initialised from the stored
  // return date when one exists, otherwise a week out so the picker opens
  // somewhere sensible. The draft is display-only until the seller picks a
  // date; nothing is persisted or shown to buyers before that.
  const [returnDateDraft, setReturnDateDraft] = React.useState<Date>(() => {
    const stored = accountPreferences.holidayModeUntil;
    const parsed = stored ? new Date(stored) : null;
    return parsed && !Number.isNaN(parsed.getTime())
      ? parsed
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  });

  const loadPrivacyPrefs = React.useCallback(() => {
    setFetchError(false);
    setActivityStatusVisible(null);
    setSearchVisibility(null);
    fetchPrivacyPreferences()
      .then((prefs) => {
        if (!mountedRef.current) return;
        setActivityStatusVisible(prefs.activityStatusVisible);
        setSearchVisibility(prefs.searchVisibility);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setFetchError(true);
      });
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    loadPrivacyPrefs();
    return () => { mountedRef.current = false; };
  }, [loadPrivacyPrefs]);

  // Effective-away mirrors backend lib/sellerAway.ts — a past return date
  // already expired the pause buyers see at read time, so the toggle must
  // not claim a stale "paused" while the shop is live. Same predicate as
  // AwayModeSheet / MyProfileScreen.
  const awayActive = isSellerAwayNow(
    accountPreferences.holidayMode,
    accountPreferences.holidayModeUntil ?? null);
  // Flag still on but the published return date already passed — the row
  // owns the honest explanation instead of quoting a stale pause.
  const awayEnded = accountPreferences.holidayMode === true && !awayActive;

  const awaitingServer = activityStatusVisible === null || searchVisibility === null;

  const handleOpenExternal = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      show(t('toast.unableOpenLink'), 'error');
    }
  };

  const handleActivityStatusToggle = async (next: boolean) => {
    setActivityStatusVisible(next);
    setActivityStatusSyncing(true);
    try {
      await updateActivityStatus(next);
      show(next ? t('privacySettings.toast.activityStatusOn') : t('privacySettings.toast.activityStatusOff'), 'success');
    } catch {
      setActivityStatusVisible(!next);
      show(t('privacySettings.toast.activityStatusFailed'), 'error');
    } finally {
      setActivityStatusSyncing(false);
    }
  };

  const handleSearchVisibilityToggle = async (next: boolean) => {
    setSearchVisibility(next ? 'visible' : 'hidden');
    setSearchVisibilitySyncing(true);
    try {
      await updateSearchVisibility(next ? 'visible' : 'hidden');
      show(next ? t('privacySettings.toast.searchVisibilityOn') : t('privacySettings.toast.searchVisibilityOff'), 'success');
    } catch {
      setSearchVisibility(next ? 'hidden' : 'visible');
      show(t('privacySettings.toast.searchVisibilityFailed'), 'error');
    } finally {
      setSearchVisibilitySyncing(false);
    }
  };

  // Account-backed preferences roll back inside the store when the server
  // rejects the write. The screen reports that instead of letting a switch
  // quietly slide back to where it started — and names which kind of failure
  // it was, because "nothing changed" and "we never heard back" are different
  // things for the reader to act on.
  const reportAccountPreferenceFailure = (error: unknown, refusalCopy: string) => {
    const outcome = classifyMutationFailure(error);
    show(
      outcome === 'not_sent'
        ? t('privacySettings.mutation.offline')
        : outcome === 'unknown'
          ? t('privacySettings.mutation.unconfirmed')
          : refusalCopy,
      'error',
    );
  };

  // Holiday-mode writes are the same three outcomes, but the promise they
  // break is the shop's, not the profile's, so they keep their own words —
  // the same owner MyProfileScreen uses for the same setting.
  const reportHolidayFailure = (error: unknown) => {
    const outcome = classifyMutationFailure(error);
    show(
      outcome === 'not_sent'
        ? t('myProfile:holiday.mutation.offline')
        : outcome === 'unknown'
          ? t('myProfile:holiday.mutation.unconfirmed')
          : t('myProfile:holiday.saveFailed'),
      'error',
    );
  };

  const persistPrivateProfile = async (privateProfile: boolean) => {
    try {
      await updateAccountPreferences({ privateProfile });
    } catch (error) {
      reportAccountPreferenceFailure(error, t('privacySettings.toast.privateProfileFailed'));
    }
  };

  const persistShopPause = async (paused: boolean) => {
    // Turning holiday mode off always clears the stored return date — the
    // backend does the same, and a stale "until" can never resurrect an away
    // state later. Turning it on after an expired return clears the stale
    // "until" too, otherwise the flag would stay on while buyers keep seeing a
    // live shop and the toggle would snap straight back off.
    try {
      await updateAccountPreferences(paused
        ? { holidayMode: true, holidayModeUntil: null }
        : { holidayMode: false, holidayModeUntil: null, awayMessage: null });
    } catch (error) {
      reportHolidayFailure(error);
    }
  };

  // One write, not two: moving the return date must not first clear the date
  // it is being asked to store.
  const persistReturnDate = async (date: Date) => {
    try {
      await updateAccountPreferences({ holidayModeUntil: date.toISOString() });
    } catch (error) {
      reportHolidayFailure(error);
    }
  };

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('rows.privacySafety')} onBack={() => navigation.goBack()} />}>
      {/* Visibility. Activity status and search visibility are read from the
          account, so the failure and the in-flight states belong to this group
          and not to a separate summary section: what cannot be shown is stated
          where it would have been. */}
      <SettingsSection title={t('privacySettings.sections.visibility')}>
        {fetchError ? (
          <SettingsRow
            icon="cloud-offline-outline"
            iconColor={colors.dangerText}
            title={t('privacySettings.rows.unavailableTitle')}
            subtitle={t('privacySettings.rows.unavailableDetail')}
            isFirst
          >
            <Pressable
              style={[styles.retryBtn, { borderColor: colors.brand }]}
              onPress={loadPrivacyPrefs}
              accessibilityRole="button"
              accessibilityLabel={t('common:buttons.retry')}
              accessibilityHint={t('privacySettings.a11y.retryVisibilityHint')}
            >
              <Text style={[styles.retryBtnText, { color: colors.brand }]}>{t('common:buttons.retry')}</Text>
            </Pressable>
          </SettingsRow>
        ) : null}
        <SettingsRow
          icon="eye-outline"
          title={t('privacySettings.rows.privateProfile')}
          subtitle={accountPreferences.privateProfile
            ? t('privacySettings.rows.privateProfileEnabled')
            : t('privacySettings.rows.privateProfileDisabled')}
          toggleValue={accountPreferences.privateProfile}
          onToggle={(v) => void persistPrivateProfile(v)}
          isFirst={!fetchError}
        />
        <SettingsRow
          icon="radio-button-on-outline"
          title={t('privacySettings.rows.activityStatus')}
          subtitle={activityStatusVisible === null
            ? undefined
            : activityStatusVisible
              ? t('privacySettings.rows.activityStatusEnabled')
              : t('privacySettings.rows.activityStatusDisabled')}
          toggleValue={activityStatusVisible === true}
          onToggle={handleActivityStatusToggle}
          syncing={activityStatusSyncing || awaitingServer}
          disabled={fetchError}
        />
        <SettingsRow
          icon="search-outline"
          title={t('privacySettings.rows.searchVisibility')}
          subtitle={searchVisibility === null
            ? undefined
            : searchVisibility === 'visible'
              ? t('privacySettings.rows.searchVisibilityEnabled')
              : t('privacySettings.rows.searchVisibilityDisabled')}
          toggleValue={searchVisibility === 'visible'}
          onToggle={handleSearchVisibilityToggle}
          syncing={searchVisibilitySyncing || awaitingServer}
          disabled={fetchError}
          isLast
        />
      </SettingsSection>

      {/* Shop availability — whether buyers can reach this seller at all. The
          pause itself is described by the same sentences the away controls use
          elsewhere, so a seller reading this row and a seller reading the sheet
          are reading one description. */}
      <SettingsSection title={t('privacySettings.sections.shopAvailability')}>
        <SettingsRow
          icon="bag-outline"
          title={t('myProfile:holiday.sheet.title')}
          subtitle={
            awayEnded
              ? t('myProfile:holiday.sheet.statusEnded')
              : accountPreferences.holidayMode
                ? (accountPreferences.holidayModeUntil
                  ? t('myProfile:holiday.sheet.statusPausedUntil', { date: formatShortDate(accountPreferences.holidayModeUntil) })
                  : t('myProfile:holiday.sheet.statusPaused'))
                : t('privacySettings.rows.holidayModeDisabled')
          }
          toggleValue={awayActive}
          onToggle={(v) => void persistShopPause(v)}
          isFirst
          isLast={!accountPreferences.holidayMode}
        />
        {accountPreferences.holidayMode ? (
          <SettingsRow
            icon="calendar-outline"
            title={t('myProfile:holiday.sheet.returnDate')}
            subtitle={
              awayEnded
                ? t('myProfile:holiday.sheet.statusEnded')
                : accountPreferences.holidayModeUntil
                  ? t('myProfile:holiday.sheet.statusPausedUntil', { date: formatShortDate(accountPreferences.holidayModeUntil) })
                  : t('myProfile:holiday.sheet.returnDateEmpty')
            }
            isLast
          >
            <AppDatePicker
              value={returnDateDraft}
              mode="date"
              minDate={new Date(Date.now() + 24 * 60 * 60 * 1000)}
              label={t('myProfile:holiday.sheet.returnDate')}
              onChange={(date) => {
                setReturnDateDraft(date);
                void persistReturnDate(date);
              }}
            />
          </SettingsRow>
        ) : null}
      </SettingsSection>

      {/* Both message-side controls in one group: who may write to you, and who
          you have stopped. Each is a destination, so the group lists them and
          the counts that make them legible. */}
      <SettingsSection title={t('privacySettings.sections.messagesAndBlocks')}>
        <SettingsRow
          icon="chatbubble-ellipses-outline"
          title={t('rows.chatPrivacy')}
          subtitle={t('rows.chatPrivacySubtitle')}
          onPress={() => navigation.navigate('ChatSettings')}
          isFirst
        />
        <SettingsRow
          icon="ban-outline"
          title={t('rows.blockedUsers')}
          subtitle={blockedCount > 0 ? t('rows.blockedCount', { count: blockedCount }) : t('privacySettings.rows.noneBlocked')}
          onPress={() => navigation.navigate('BlockedUsers')}
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('privacySettings.sections.tradingSafely')}>
        {SAFETY_TIPS.map((tipKey, i) => (
          <SettingsRow
            key={tipKey}
            icon="protection"
            iconColor={colors.textSecondary}
            title={t(tipKey)}
            isFirst={i === 0}
            isLast={i === SAFETY_TIPS.length - 1}
          />
        ))}
      </SettingsSection>

      {/* Analytics consent is owned by DataPrivacyScreen — link, don't
          duplicate the toggle (single canonical consent surface). The legal
          documents are reachable from the same place their titles live. */}
      <SettingsSection title={t('privacySettings.sections.dataAndLegal')}>
        <SettingsRow
          icon="analytics-outline"
          title={t('rows.dataPrivacy')}
          subtitle={t('rows.dataPrivacySubtitle')}
          onPress={() => navigation.navigate('DataPrivacy')}
          isFirst
        />
        <SettingsRow
          icon="document-text-outline"
          title={t('rows.privacyPolicy')}
          onPress={() => void handleOpenExternal('https://thryftverse.com/privacy')}
        />
        <SettingsRow
          icon="document-text-outline"
          title={t('rows.termsOfService')}
          onPress={() => void handleOpenExternal('https://thryftverse.com/terms')}
          isLast
        />
      </SettingsSection>
    </FlagshipScreen>
  );
}

function createStyles() {
  return StyleSheet.create({
    retryBtn: {
      borderWidth: StyleSheet.hairlineWidth + 0.5,
      borderRadius: Radius.full,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs },
    retryBtnText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
  });
}
