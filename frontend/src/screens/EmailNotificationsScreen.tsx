/**
 * EmailNotificationsScreen — per-category email notification preferences.
 *
 * Separate from push notifications, this screen lets users control which
 * categories of events trigger email notifications. All categories default
 * to sensible values (security alerts on, marketing off).
 *
 * Categories are grouped into sections (Essential, Shopping, Co-Own, Marketing).
 * Flat composition per AGENTS.md §4: hairline separators, no decorative icon
 * chrome, one-line rows.
 */
import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import type { IoniconsGlyphName } from '../theme/iconTokens';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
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
        locked: true,
      },
      {
        key: 'orderUpdates',
        icon: 'bag',
        defaultEnabled: true,
      },
      {
        key: 'messageNotifications',
        icon: 'mail',
        defaultEnabled: true,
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
      },
      {
        key: 'newListingsFromFollowing',
        icon: 'person-add',
        defaultEnabled: true,
      },
      {
        key: 'auctionAlerts',
        icon: 'trophy-outline',
        defaultEnabled: true,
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
      },
      {
        key: 'corporateActionNotices',
        icon: 'briefcase',
        defaultEnabled: true,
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

  // Currently unreachable — every row is disabled while email delivery does
  // not exist (G1). Kept wired so re-enabling is a one-line change once a
  // real sender gate reads user_email_preferences.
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
            {/* RN-report G1: user_email_preferences is a dead store — no
                notification producer reads it and no email sender exists for
                notification mail (only authEmail for auth flows). The toggles
                stay visible so users can see their saved choices, but they
                are disabled and the banner says plainly that nothing is
                delivered. When a real sender gate ships, remove the banner
                and re-enable the rows. */}
            <View style={styles.unavailableNotice} accessibilityLiveRegion="polite">
              <AppIcon name="mail-outline" size="sm" color="textSecondary" decorative />
              <View style={styles.unavailableNoticeText}>
                <Text style={styles.unavailableTitle}>{t('email.unavailableTitle')}</Text>
                <Text style={styles.unavailableBody}>{t('email.unavailableBody')}</Text>
              </View>
            </View>
            {GROUPS.map((group) => (
              <SettingsSection key={group.titleKey} title={t(`email.groups.${group.titleKey}`)} noCard>
                {group.categories.map((category, idx) => (
                  <SettingsRow
                    key={category.key}
                    icon={category.icon}
                    title={t(`email.categories.${category.key}`)}
                    value={category.locked ? t('email.alwaysOn') : undefined}
                    toggleValue={preferences?.[category.key] ?? category.defaultEnabled}
                    onToggle={(v) => handleToggle(category, v)}
                    // Email delivery does not exist — every toggle is inert
                    // until a real sender gate reads these preferences.
                    disabled
                    isFirst={idx === 0}
                    isLast={idx === group.categories.length - 1}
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
    unavailableNotice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      marginBottom: Space.md,
      borderRadius: Radius.lg,
      backgroundColor: colors.surfaceAlt ?? colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    unavailableNoticeText: { flex: 1 },
    unavailableTitle: {
      // Service-unavailable notice: title/body pair on the body +
      // captionElevated rungs they already rendered at.
      fontSize: TypographyV2.body.size,
      fontWeight: '600',
      color: colors.textPrimary },
    unavailableBody: {
      fontSize: TypographyV2.captionElevated.size,
      color: colors.textSecondary,
      marginTop: Space.xxs },
  });
}
