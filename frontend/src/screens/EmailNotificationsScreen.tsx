/**
 * EmailNotificationsScreen — per-category email notification preferences.
 *
 * Separate from push notifications, this screen lets users control which
 * categories of events trigger email notifications. All categories default
 * to sensible values (security alerts on, marketing off).
 *
 * Delivery truth (wave 96): the ESSENTIAL group is wired — security alerts
 * (lib/securityNotifications.ts, non-optional) and order updates
 * (lib/orderEmailNotifications.ts: shipped, delivered, payout sent) send
 * through the category gate in lib/emailNotifications.ts and are recorded in
 * email_deliveries. The remaining categories keep their persisted choices
 * (the PUT contract is unchanged) but have no emitter, so their rows state
 * "Not available yet" instead of rendering an inert switch — a control that
 * cannot perform its action is removed, not disabled (AGENTS.md §11).
 *
 * Categories are grouped into sections (Essential, Shopping, Co-Own, Marketing).
 * Flat composition per AGENTS.md §4: hairline separators, no decorative icon
 * chrome, one-line rows.
 */
import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import type { IoniconsGlyphName } from '../theme/iconTokens';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space } from '../theme/designTokens';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import {
  fetchEmailPreferences,
  updateEmailPreferences,
  type EmailPreferences,
} from '../services/accountApi';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'EmailNotifications'>;

interface CategoryConfig {
  key: keyof EmailPreferences;
  /** i18n key under email.categories — same name as `key`. */
  icon: IoniconsGlyphName;
  defaultEnabled: boolean;
  /** True when a backend emitter reads this category (the wired essential
   *  group). Unwired categories render an honest "Not available yet" row
   *  with no switch — their persisted choice is kept by the API contract
   *  but nothing delivers on it today. */
  wired: boolean;
  /** Security alerts are non-optional by product policy — the row states
   *  "Always on" and offers no toggle; the emitter reads the stored column
   *  (default true) fail-closed. */
  locked?: boolean;
}

interface CategoryGroup {
  /** i18n key under email.groups. */
  titleKey: 'essential' | 'shopping' | 'coown' | 'marketing';
  categories: CategoryConfig[];
}

const GROUPS: CategoryGroup[] = [
  {
    titleKey: 'essential',
    categories: [
      {
        key: 'securityAlerts',
        icon: 'lock-closed-outline',
        defaultEnabled: true,
        wired: true,
        locked: true,
      },
      {
        key: 'orderUpdates',
        icon: 'bag',
        defaultEnabled: true,
        wired: true,
      },
      {
        key: 'messageNotifications',
        icon: 'mail',
        defaultEnabled: true,
        wired: false,
      },
    ],
  },
  {
    titleKey: 'shopping',
    categories: [
      {
        key: 'priceDropAlerts',
        icon: 'trending-down',
        defaultEnabled: true,
        wired: false,
      },
      {
        key: 'newListingsFromFollowing',
        icon: 'person-add',
        defaultEnabled: true,
        wired: false,
      },
      {
        key: 'auctionAlerts',
        icon: 'trophy-outline',
        defaultEnabled: true,
        wired: false,
      },
    ],
  },
  {
    titleKey: 'coown',
    categories: [
      {
        key: 'distributionNotices',
        icon: 'cash',
        defaultEnabled: true,
        wired: false,
      },
      {
        key: 'corporateActionNotices',
        icon: 'briefcase',
        defaultEnabled: true,
        wired: false,
      },
    ],
  },
  {
    titleKey: 'marketing',
    categories: [
      {
        key: 'marketing',
        icon: 'megaphone-outline',
        defaultEnabled: false,
        wired: false,
      },
    ],
  },
];

export default function EmailNotificationsScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();

  const [preferences, setPreferences] = React.useState<EmailPreferences | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setError(null);
      const data = await fetchEmailPreferences();
      setPreferences(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('email.loadFailed'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Reachable for the wired, unlocked categories (order updates). The
  // persisted choice gates the backend emitter — turning it off stops the
  // category's emails at the source (lib/emailNotifications.ts).
  const handleToggle = async (category: CategoryConfig, value: boolean) => {
    if (!preferences) return;
    haptic.selection();
    // Optimistic update
    setPreferences({ ...preferences, [category.key]: value });
    try {
      await updateEmailPreferences({ [category.key]: value });
    } catch {
      // Revert on failure
      setPreferences({ ...preferences, [category.key]: !value });
      show(t('email.updateFailed'), 'error');
    }
  };

  if (isLoading) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('email.title')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState variant="loading" />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('email.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void load();
            }}
            tintColor={colors.textSecondary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {error && !preferences ? (
          <EmptyState
            icon="cloud-offline-outline"
            title={t('email.loadErrorTitle')}
            ctaLabel={t('email.retry')}
            onCtaPress={() => {
              setIsLoading(true);
              void load();
            }}
          />
        ) : (
          <>
            {/* Wave 96: the essential group is wired (security alerts, order
                updates — see lib/emailNotifications.ts). The unwired
                categories state their truth per row: a saved preference with
                no emitter behind it renders no switch, because a control that
                cannot perform its action must not be shown as one (§11). */}
            {GROUPS.map((group) => (
              <SettingsSection key={group.titleKey} title={t(`email.groups.${group.titleKey}`)} noCard>
                {group.categories.map((category, idx) => (
                  <SettingsRow
                    key={category.key}
                    icon={category.icon}
                    title={t(`email.categories.${category.key}`)}
                    isFirst={idx === 0}
                    isLast={idx === group.categories.length - 1}
                    {...(category.wired
                      ? {
                          // Wired: a real control. Locked categories state
                          // "Always on" with an inert switch (non-optional by
                          // policy); unlocked categories toggle the gate the
                          // emitter reads.
                          value: category.locked ? t('email.alwaysOn') : undefined,
                          toggleValue: preferences?.[category.key] ?? category.defaultEnabled,
                          onToggle: (v: boolean) => handleToggle(category, v),
                          disabled: category.locked,
                        }
                      : {
                          // Unwired: no switch, no press — the honest state.
                          value: t('email.notAvailableYet'),
                        })}
                  />
                ))}
              </SettingsSection>
            ))}
          </>
        )}

        <View style={{ height: Space.xxl }} />
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    loadingBody: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    scrollContent: { paddingHorizontal: Space.md, paddingBottom: ChromeGeometry.screenBottomInset },
  });
}
