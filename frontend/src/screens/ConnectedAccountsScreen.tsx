/**
 * ConnectedAccountsScreen — manage linked OAuth providers (Google, Apple).
 *
 * Shows which third-party providers are linked to the user's account,
 * allows unlinking with safety checks (must keep at least one auth method),
 * and provides education about the security implications.
 *
 * Per Design.md: utility canvas mode. Flat settings rows, no decorative
 * icon chrome, one icon family (Ionicons).
 */
import React from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space } from '../theme/designTokens';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';
import { ConnectedAccountsSkeleton } from '../components/skeletons/ConnectedAccountsSkeleton';
import { EmptyState } from '../components/EmptyState';
import {
  fetchConnectedAccounts,
  unlinkConnectedAccount,
  type ConnectedAccount,
} from '../services/accountApi';
import { RootStackParamList } from '../navigation/types';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { readerLocale } from '../utils/readerLocale';

type Props = NativeStackScreenProps<RootStackParamList, 'ConnectedAccounts'>;

function getProviderMeta(provider: string, colors: ThemeColors): { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string } {
  switch (provider.toLowerCase()) {
    case 'google':
      return { label: 'Google', icon: 'logo-google', color: colors.textPrimary };
    case 'apple':
      return { label: 'Apple', icon: 'logo-apple', color: colors.textPrimary };
    case 'facebook':
      return { label: 'Facebook', icon: 'logo-facebook', color: colors.textPrimary };
    default:
      return { label: provider, icon: 'key', color: colors.textMuted };
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(readerLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function ConnectedAccountsScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { t: ts } = useAppTranslation('settings');

  const [accounts, setAccounts] = React.useState<ConnectedAccount[]>([]);
  const [hasPassword, setHasPassword] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unlinkingId, setUnlinkingId] = React.useState<string | null>(null);
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const load = React.useCallback(async () => {
    try {
      setError(null);
      const data = await fetchConnectedAccounts();
      setAccounts(data.accounts);
      setHasPassword(data.hasPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : ts('connectedAccounts.loadFailed'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleUnlink = (account: ConnectedAccount) => {
    const meta = getProviderMeta(account.provider, colors);
    setConfirmSheet({
      visible: true,
      title: ts('connectedAccounts.unlinkConfirmTitle', { provider: meta.label }),
      message: ts('connectedAccounts.unlinkConfirmBody', { provider: meta.label }),
      confirmLabel: ts('connectedAccounts.unlink'),
      variant: 'danger',
      onConfirm: async () => {
        setUnlinkingId(account.id);
        try {
          await unlinkConnectedAccount(account.id);
          haptic.success();
          show(ts('connectedAccounts.unlinkedToast', { provider: meta.label }), 'success');
          await load();
        } catch (err) {
          haptic.error();
          show(err instanceof Error ? err.message : ts('connectedAccounts.unlinkFailed'), 'error');
        } finally {
          setUnlinkingId(null);
        }
      },
    });
  };

  if (isLoading) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={ts('connectedAccounts.title')} onBack={() => navigation.goBack()} />}
        scrollEnabled={false}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <ConnectedAccountsSkeleton />
        </ScrollView>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={ts('connectedAccounts.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); void load(); }} tintColor={colors.textSecondary} />}
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <EmptyState
            icon="offline"
            title={ts('connectedAccounts.loadErrorTitle')}
            subtitle={error}
            ctaLabel={ts('connectedAccounts.retry')}
            onCtaPress={() => { setIsLoading(true); void load(); }}
          />
        ) : (
          <SettingsSection
            title={ts('connectedAccounts.sectionTitle')}
            description={`${ts('connectedAccounts.sectionDescription')}\n${accounts.length > 0 ? ts('connectedAccounts.countConnected', { count: accounts.length }) : ts('connectedAccounts.emailAndPassword')}`}
          >
            {/* Email/password status is server-sourced (`hasPassword`). There
                is no add-password route — ChangePassword requires a current
                password — so the row renders truthful status text with no
                dead CTA. */}
            <SettingsRow
              icon="mail"
              title={ts('connectedAccounts.emailAndPassword')}
              subtitle={hasPassword ? ts('connectedAccounts.emailPasswordActive') : ts('connectedAccounts.emailPasswordNotSet')}
              isLast={accounts.length === 0}
            />
            {accounts.length === 0 ? (
              <SettingsRow
                icon="link"
                title={ts('connectedAccounts.noneConnected')}
                subtitle={ts('connectedAccounts.noneConnectedHint')}
                isLast
              />
            ) : (
              accounts.map((account, idx) => {
                const meta = getProviderMeta(account.provider, colors);
                const isUnlinking = unlinkingId === account.id;
                const isLast = idx === accounts.length - 1;
                return (
                  <SettingsRow
                    key={account.id}
                    icon={meta.icon}
                    iconColor={meta.color}
                    title={meta.label}
                    subtitle={account.providerEmail ?? ts('connectedAccounts.linkedAt', { date: formatDate(account.linkedAt) })}
                    value={account.providerEmail ? ts('connectedAccounts.linkedAt', { date: formatDate(account.linkedAt) }) : undefined}
                    isLast={isLast}
                  >
                    <AppButton
                      title={isUnlinking ? ts('connectedAccounts.unlinking') : ts('connectedAccounts.unlink')}
                      onPress={() => { haptic.light(); handleUnlink(account); }}
                      variant="secondary"
                      size="sm"
                      disabled={isUnlinking}
                    />
                  </SettingsRow>
                );
              })
            )}
          </SettingsSection>
        )}

        <SettingsInfoBanner
          tone="info"
          icon="lock"
          title={ts('connectedAccounts.safetyTitle')}
          description={ts('connectedAccounts.safetyBody')}
        />

        <View style={{ height: Space.xxl }} />
      </ScrollView>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? 'Confirm'}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: { paddingHorizontal: Space.md, paddingBottom: ChromeGeometry.screenBottomInset },
  });
}
