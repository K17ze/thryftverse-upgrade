/**
 * DataPrivacyScreen — the entry point of the privacy journey.
 *
 * What changed here, and why it matters more than the wording:
 *
 * This screen used to describe retention in prose it wrote for itself — "removed within 30 days", "tax
 * records for 7 years", "open dispute plus 90 days". The application has a real retention regime:
 * `retention_policy` rows with a period, an outcome (anonymise or delete) and a legal basis, read daily
 * by the sweep in backend/api/src/lib/retentionEngine.ts and logged for Art. 30. Those rules run from 1
 * day to 730 days depending on what the data is, and lib/countryCapabilities.ts holds different commerce
 * retention per jurisdiction (2555 days for the US and UK, 2190 for the EU, 1825 for India, China and the
 * Middle East). The screen's paragraph matched none of it, which means a legal claim was being invented
 * in three places and shown in every market.
 *
 * So the retention section now renders the schedule the server enforces, through
 * GET /users/me/data-retention, with the same loading and failure discipline as every other real read on
 * this screen. If the schedule cannot be fetched, the screen says so and offers a retry; it does not fall
 * back to a paragraph someone typed here.
 *
 * Two other claims were checked against the code before being rewritten: the toggle controls really are
 * stored server-side (user_privacy_consents, via /users/me/consent), which is what makes the "applies on
 * every device" line true; and "anonymous usage data" was not — analytics_events carries actor_user_id, so
 * usage records are attributed to an account and the copy now says that.
 *
 * The category list is no longer this screen's own. It is the same eight groups the export screen shows,
 * from frontend/src/lib/dataExportGroups.ts, so the journey says one thing about a person's data.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useSettingsPreferences } from '../context/SettingsPreferencesContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AppButton } from '../components/ui/AppButton';
import { DATA_EXPORT_GROUPS } from '../lib/dataExportGroups';
import {
  fetchDataRetentionSchedule,
  type DataRetentionItem,
  type DataRetentionSchedule,
} from '../services/retentionApi';
import { Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'DataPrivacy'>;

type Translate = ReturnType<typeof useAppTranslation>['t'];

type ScheduleState = 'loading' | 'ready' | 'error';

/**
 * The retention schedule, read from the server as it is configured.
 *
 * Kept in its own component so this screen stays inside the house limit for one component, and so the
 * rules about what a person may be told live in one place: a rule the app has no name for is still
 * shown, a rule with an unusable period is reported, and nothing is filled in when the fetch fails.
 */
function DataRetentionSection({ ts, styles }: { ts: Translate; styles: ReturnType<typeof createStyles> }) {
  const [state, setState] = useState<ScheduleState>('loading');
  const [schedule, setSchedule] = useState<DataRetentionSchedule | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const result = await fetchDataRetentionSchedule();
      if (!mountedRef.current) return;
      setSchedule(result);
      setState('ready');
    } catch {
      if (!mountedRef.current) return;
      setSchedule(null);
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const labelled = useMemo(() => {
    if (!schedule) return [];
    return schedule.items.map((item: DataRetentionItem) => {
      const title = ts(`dataRetention.classes.${item.dataClass}.title`, { defaultValue: '' });
      const detail = ts(`dataRetention.classes.${item.dataClass}.detail`, { defaultValue: '' });
      const named = title.length > 0;
      const sentence =
        item.action === 'anonymise'
          ? ts('dataRetention.keptThenAnonymised', { count: item.ttlDays })
          : ts('dataRetention.keptThenDeleted', { count: item.ttlDays });

      return {
        item,
        named,
        title: named ? title : ts('dataRetention.unnamedTitle'),
        detail: named ? detail : ts('dataRetention.unnamedDetail', { name: item.dataClass }),
        sentence,
        legalBasis: item.legalBasis ?? ts('dataRetention.noLegalBasis'),
      };
    });
  }, [schedule, ts]);

  const warnings = schedule?.warnings ?? [];

  const rows = labelled.map((row, index) => (
    <SettingsRow
      key={row.item.dataClass}
      icon="clock"
      title={row.title}
      subtitle={`${row.detail} ${row.sentence}`}
      isFirst={index === 0}
      isLast={index === labelled.length - 1 && warnings.length === 0}
      accessibilityLabel={`${row.title}. ${row.detail} ${row.sentence} ${row.legalBasis}`}
      accessibilityHint={ts('dataRetention.rowHint')}
    />
  ));

  const warningRows = warnings.map((warning, index) => (
    <SettingsRow
      key={`warning-${warning.dataClass}-${warning.reason}`}
      icon="alert-circle-outline"
      title={ts('dataRetention.invalidTitle')}
      subtitle={ts('dataRetention.invalidDetail', { name: warning.dataClass })}
      isFirst={labelled.length === 0 && index === 0}
      isLast={index === warnings.length - 1}
    />
  ));

  const backupUsable = typeof schedule?.backupRetentionDays === 'number' && schedule.backupRetentionDays > 0;
  const scheduleIsTrustworthy = schedule !== null && schedule.source === 'retention_policy';

  return (
    <View>
      <SettingsSection title={ts('dataRetention.title')} description={ts('dataRetention.intro')} noCard>
        {state === 'loading' ? (
          <FlagshipState variant="loading" title={ts('dataRetention.loadingTitle')} />
        ) : null}

        {state === 'error' || (state === 'ready' && !scheduleIsTrustworthy) ? (
          <>
            <FlagshipState
              variant="error"
              title={ts('dataRetention.errorTitle')}
              subtitle={ts('dataRetention.errorBody')}
            />
            <View style={styles.retryWrap}>
              <AppButton
                title={ts('common:buttons.retry')}
                variant="secondary"
                size="sm"
                onPress={() => void load()}
                accessibilityHint={ts('dataRetention.retryHint')}
              />
            </View>
          </>
        ) : null}

        {state === 'ready' && scheduleIsTrustworthy ? (
          <>
            {rows}
            {warningRows}
            {labelled.length === 0 && warnings.length === 0 ? (
              <SettingsRow
                icon="clock"
                title={ts('dataRetention.emptyTitle')}
                subtitle={ts('dataRetention.emptyDetail')}
                isFirst
                isLast
              />
            ) : null}
            {backupUsable ? (
              <SettingsRow
                icon="clock"
                title={ts('dataRetention.backupTitle')}
                subtitle={ts('dataRetention.backupDetail', { count: schedule.backupRetentionDays })}
                isFirst={labelled.length === 0 && warnings.length === 0}
                isLast
                accessibilityLabel={`${ts('dataRetention.backupTitle')}. ${ts('dataRetention.backupDetail', {
                  count: schedule.backupRetentionDays,
                })}`}
                accessibilityHint={ts('dataRetention.backupHint')}
              />
            ) : null}
          </>
        ) : null}
      </SettingsSection>
    </View>
  );
}

export default function DataPrivacyScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { show } = useToast();
  const { t: ts } = useAppTranslation('settings');
  const {
    analyticsOptOut,
    setAnalyticsOptOut,
    personalizedAds,
    setPersonalizedAds,
    recommendationPersonalization,
    setRecommendationPersonalization,
    thirdPartySharing,
    setThirdPartySharing } = useSettingsPreferences();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const handleOpenExternal = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      show(ts('toast.unableOpenLink'), 'error');
    }
  }, [show, ts]);

  const toggleWithHaptic = useCallback((setter: (value: boolean) => void) => (value: boolean) => {
    haptic.selection();
    setter(value);
  }, [haptic]);

  return (
    <FlagshipScreen
      respectBottomInset
      header={
        <FlagshipHeader
          title={ts('dataPrivacy.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── What these controls actually do across devices (AGENTS.md §11: truthful UI) ── */}
      <View style={[styles.syncBanner, { backgroundColor: colors.surfaceAlt }]}>
        <AppIcon name="info" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
        <Text style={styles.syncBannerText}>{ts('dataPrivacy.syncBanner')}</Text>
      </View>

      {/* ── Your data — the same groups the export screen describes ── */}
      <SettingsSection
        title={ts('dataPrivacy.yourDataTitle')}
        description={ts('dataPrivacy.yourDataDescription')}
        noCard
      >
        {DATA_EXPORT_GROUPS.map((group, i) => (
          <SettingsRow
            key={group.key}
            icon={group.icon}
            title={ts(group.titleKey)}
            subtitle={ts(group.detailKey)}
            isFirst={i === 0}
            isLast={i === DATA_EXPORT_GROUPS.length - 1}
          />
        ))}
      </SettingsSection>

      {/* ── Data actions — the canonical export flow, not a duplicate of it ── */}
      <View>
        <SettingsSection title={ts('dataPrivacy.rightsTitle')} noCard>
          <SettingsRow
            icon="download"
            title={ts('dataPrivacy.downloadTitle')}
            subtitle={ts('dataPrivacy.downloadDetail')}
            onPress={() => navigation.navigate('DataExport')}
            isFirst
            isLast
          />
        </SettingsSection>
      </View>

      {/* ── Privacy controls — purpose-first wording, stored with the account ── */}
      <View>
        <SettingsSection
          title={ts('dataPrivacy.controlsTitle')}
          description={ts('dataPrivacy.controlsDescription')}
          noCard
        >
          <SettingsRow
            icon="megaphone-outline"
            title={ts('dataPrivacy.adsTitle')}
            subtitle={ts('dataPrivacy.adsDetail')}
            toggleValue={personalizedAds}
            onToggle={toggleWithHaptic(setPersonalizedAds)}
            isFirst
          />
          <SettingsRow
            icon="stats-chart-outline"
            title={ts('dataPrivacy.analyticsTitle')}
            subtitle={ts('dataPrivacy.analyticsDetail')}
            toggleValue={!analyticsOptOut}
            onToggle={(value) => {
              haptic.selection();
              setAnalyticsOptOut(!value);
            }}
          />
          <SettingsRow
            icon="bulb-outline"
            title={ts('dataPrivacy.recommendationsTitle')}
            subtitle={ts('dataPrivacy.recommendationsDetail')}
            toggleValue={recommendationPersonalization}
            onToggle={toggleWithHaptic(setRecommendationPersonalization)}
          />
          <SettingsRow
            icon="share"
            title={ts('dataPrivacy.sharingTitle')}
            subtitle={ts('dataPrivacy.sharingDetail')}
            toggleValue={thirdPartySharing}
            onToggle={toggleWithHaptic(setThirdPartySharing)}
            isLast
          />
        </SettingsSection>
        <View style={styles.infoBlock}>
          <Text style={[styles.infoBody, { color: colors.textSecondary }]}>{ts('dataPrivacy.sharingNote')}</Text>
        </View>
      </View>

      {/* ── Data retention — read from the schedule the server enforces ── */}
      <DataRetentionSection ts={ts} styles={styles} />

      {/* ── Cookie preferences ── */}
      <View>
        <SettingsSection title={ts('dataPrivacy.cookiePreferencesTitle')} noCard>
          <SettingsRow
            icon="document-text-outline"
            title={ts('dataPrivacy.cookiePolicyTitle')}
            subtitle={ts('dataPrivacy.cookiePolicyDetail')}
            onPress={() => void handleOpenExternal('https://thryftverse.com/cookies')}
            isFirst
            isLast
          />
        </SettingsSection>
      </View>

      {/* Account deletion is a quiet, deliberate hand-off to the dedicated confirmation flow. It is
          separated with a hairline rather than a warning card so this utility screen does not visually
          dramatise or duplicate the irreversible action before the person opts into it. */}
      <SettingsSection
        title={ts('dataPrivacy.accountTitle')}
        description={ts('dataPrivacy.accountDescription')}
        noCard
      >
        <View style={[styles.destructiveDivider, { borderTopColor: colors.dangerBorder }]}>
          <SettingsRow
            icon="trash"
            title={ts('rows.deleteAccount')}
            subtitle={ts('dataPrivacy.deleteDetail')}
            danger
            onPress={() => navigation.navigate('DeleteAccount')}
            accessibilityLabel={ts('rows.deleteAccount')}
            accessibilityHint={ts('accessibility.deleteAccountHint')}
            isFirst
            isLast
          />
        </View>
      </SettingsSection>

      {/* ── Legal ── */}
      <View>
        <SettingsSection title={ts('dataPrivacy.legalTitle')} noCard>
          <SettingsRow
            icon="lock"
            title={ts('rows.privacyPolicy')}
            onPress={() => void handleOpenExternal('https://thryftverse.com/privacy')}
            isFirst
          />
          <SettingsRow
            icon="document-text-outline"
            title={ts('rows.termsOfService')}
            onPress={() => void handleOpenExternal('https://thryftverse.com/terms')}
            isLast
          />
        </SettingsSection>
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    syncBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      marginBottom: Space.md },
    syncBannerText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textSecondary,
      flex: 1 },
    infoBlock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      marginBottom: Space.md },
    infoBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing },
    retryWrap: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    destructiveDivider: {
      borderTopWidth: StyleSheet.hairlineWidth } });
}
