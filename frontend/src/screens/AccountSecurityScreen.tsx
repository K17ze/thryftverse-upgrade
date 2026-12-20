import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { parseApiError } from '../lib/apiClient';
import { FlagshipScreen, FlagshipHeader, FlagshipState, FlagshipNavigationRow } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { Control, Space, Radius, Stroke, IconGrammar } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize, type SemanticIconName } from '../theme/iconTokens';
import { haptics } from '../utils/haptics';
import {
  fetchInterventionState,
  fetchSecuritySessions,
  revokeSecuritySession,
  revokeOtherSecuritySessions,
  declareCompromise,
  type UserSafeInterventionState,
  type SecuritySessionInfo } from '../services/accountSecurityApi';
import {
  registerPasskey,
  isPasskeySupported,
  listUserPasskeys,
  removeUserPasskey,
  type PasskeyInfo } from '../services/passkeyApi';
import { SettingsSection } from '../components/settings/SettingsSection';
import { formatShortDate } from '../utils/dateFormat';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'AccountSecurity'>;

type SecurityTranslate = (key: string, options?: Record<string, unknown>) => string;

function formatLastActive(iso: string | null, t: SecurityTranslate): string {
  if (!iso) return t('security.time.unknown');
  const date = new Date(iso);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return t('security.time.activeNow');
  if (diffMin < 60) return t('security.time.minutesAgo', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('security.time.hoursAgo', { count: diffHr });
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return t('security.time.daysAgo', { count: diffDay });
  return formatShortDate(date);
}

function platformIcon(platform: string): SemanticIconName {
  if (platform === 'iOS' || platform === 'Android') return 'phone';
  if (platform === 'Web') return 'desktop';
  return 'desktop';
}

/**
 * AccountSecurityScreen — the security center for Thryftverse.
 *
 * Design (AGENTS.md §4 — Anti-AI design policy):
 * - A focused surface with clear next actions, NOT a dashboard of cards.
 * - No card-on-card composition, no decorative warning gradient, no giant
 *   empty "danger zone", no pulsing shields, no animated risk meters, no
 *   gamified "security score."
 * - One dominant next action when intervention is needed; recovery and
 *   support are restrained secondary rows.
 * - Red is for confirmed destructive consequence; amber for unresolved
 *   checks; neutral for routine verification.
 * - Sessions are redacted: no token hashes, no raw device fingerprints.
 * - The user sees plain-language state and a clear next action — never
 *   numeric risk scores, model labels, or surveillance-like device details.
 */
export default function AccountSecurityScreen({ navigation }: Props) {
  const { show } = useToast();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('settings');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [intervention, setIntervention] = useState<UserSafeInterventionState | null>(null);
  const [sessions, setSessions] = useState<SecuritySessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [declaring, setDeclaring] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [registeringPasskey, setRegisteringPasskey] = useState(false);
  const [removingPasskeyId, setRemovingPasskeyId] = useState<string | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [interventionState, sessionList, passkeyList] = await Promise.all([
        fetchInterventionState(),
        fetchSecuritySessions(),
        listUserPasskeys().catch(() => [] as PasskeyInfo[]),
      ]);
      setIntervention(interventionState);
      setSessions(sessionList);
      setPasskeys(passkeyList);
    } catch (err) {
      const parsed = parseApiError(err, t('security.loadError'));
      setError(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = useCallback(() => {
    haptics.tap();
    setRefreshing(true);
    void loadData();
  }, [loadData]);

  const handleRevokeSession = useCallback(async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await revokeSecuritySession(sessionId);
      haptic.medium();
      show(t('security.sessions.revokedToast'), 'success');
      setSessions((prev) => prev.map((s) => s.id === sessionId ? { ...s, isRevoked: true } : s));
    } catch (err) {
      const parsed = parseApiError(err, t('security.sessions.revokeError'));
      show(parsed.message, 'error');
    } finally {
      setRevokingId(null);
    }
  }, [haptic, show, t]);

  const handleRevokeOthers = useCallback(async () => {
    setConfirmSheet({
      visible: true,
      title: t('security.sessions.revokeSheet.title'),
      message: t('security.sessions.revokeSheet.message'),
      confirmLabel: t('security.sessions.revokeSheet.confirm'),
      variant: 'danger',
      onConfirm: async () => {
        setRevokingOthers(true);
        try {
          const result = await revokeOtherSecuritySessions();
          haptic.heavy();
          show(t('security.sessions.revokedCount', { count: result.revokedCount }), 'success');
          setSessions((prev) => prev.map((s) => s.isCurrent ? s : { ...s, isRevoked: true }));
        } catch (err) {
          const parsed = parseApiError(err, t('security.sessions.revokeOthersError'));
          show(parsed.message, 'error');
        } finally {
          setRevokingOthers(false);
        }
      } });
  }, [haptic, show, t]);

  const handleRegisterPasskey = useCallback(async () => {
    setRegisteringPasskey(true);
    try {
      const result = await registerPasskey();
      haptic.medium();
      show(t('security.passkeys.addedToast'), 'success');
      // Reload passkeys
      const updated = await listUserPasskeys();
      setPasskeys(updated);
    } catch (err) {
      const parsed = parseApiError(err, t('security.passkeys.addError'));
      show(parsed.message, 'error');
    } finally {
      setRegisteringPasskey(false);
    }
  }, [haptic, show, t]);

  const handleRemovePasskey = useCallback(async (credentialId: string) => {
    setConfirmSheet({
      visible: true,
      title: t('security.passkeys.removeSheet.title'),
      message: t('security.passkeys.removeSheet.message'),
      confirmLabel: t('security.passkeys.removeSheet.confirm'),
      variant: 'danger',
      onConfirm: async () => {
        setRemovingPasskeyId(credentialId);
        try {
          await removeUserPasskey(credentialId);
          haptic.medium();
          show(t('security.passkeys.removedToast'), 'success');
          setPasskeys((prev) => prev.filter((p) => p.credentialId !== credentialId));
        } catch (err) {
          const parsed = parseApiError(err, t('security.passkeys.removeError'));
          show(parsed.message, 'error');
        } finally {
          setRemovingPasskeyId(null);
        }
      } });
  }, [haptic, show, t]);

  // Resolve a real caseId for the recovery surface. POST /incidents is
  // idempotent — when a compromise case is already active it returns the
  // existing caseId instead of creating a duplicate, so this is the honest
  // way to reach AccountSecurityRecovery (which requires a caseId param).
  const openRecoveryCase = useCallback(async () => {
    try {
      const result = await declareCompromise({});
      navigation.navigate('AccountSecurityRecovery', { caseId: result.caseId });
    } catch (err) {
      const parsed = parseApiError(err, t('security.recovery.openError'));
      show(parsed.message, 'error');
    }
  }, [navigation, show, t]);

  const handleDeclareCompromise = useCallback(async () => {
    setConfirmSheet({
      visible: true,
      title: t('security.recovery.sheet.title'),
      message: t('security.recovery.sheet.message'),
      confirmLabel: t('security.recovery.sheet.confirm'),
      variant: 'danger',
      onConfirm: async () => {
        setDeclaring(true);
        try {
          const result = await declareCompromise({});
          haptic.heavy();
          navigation.navigate('AccountSecurityRecovery', { caseId: result.caseId });
        } catch (err) {
          const parsed = parseApiError(err, t('security.recovery.startError'));
          show(parsed.message, 'error');
        } finally {
          setDeclaring(false);
        }
      } });
  }, [haptic, show, navigation, t]);

  // ── Loading state ──────────────────────────────────────────────────
  if (loading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState variant="loading" title={t('security.loading')} />
      </FlagshipScreen>
    );
  }

  // ── Error state ────────────────────────────────────────────────────
  if (error && !intervention) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="error"
          actionLabel={t('security.retry')}
          onAction={() => {
            setLoading(true);
            void loadData();
          }}
        />
      </FlagshipScreen>
    );
  }

  const hasIntervention = intervention && intervention.state !== 'normal';
  const isAmber = intervention?.state === 'review_in_progress' || intervention?.state === 'verification_required';
  const isRed = intervention?.state === 'access_limited';
  const activeSessions = sessions.filter((s) => !s.isRevoked);
  const otherSessions = activeSessions.filter((s) => !s.isCurrent);

  return (
    <FlagshipScreen
      // The inner ScrollView owns scrolling + pull-to-refresh; without this
      // the content sits in a second nested vertical ScrollView.
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={t('security.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: Space.sm, paddingBottom: Space.xl }}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
          />
        }
        showsVerticalScrollIndicator={false}
      >
      {/* ── Intervention banner (only when non-normal) ─────────────── */}
      {hasIntervention && intervention && (
        <View
          style={[
            styles.interventionBanner,
            { borderLeftColor: isRed ? colors.danger : isAmber ? colors.warning : colors.textMuted },
          ]}
        >
          <Text style={[styles.interventionText, { color: colors.textPrimary }]}>
            {intervention.reasonFamily}
          </Text>
          {intervention.impactedCapabilities.length > 0 && (
            <Text style={[styles.interventionCaps, { color: colors.textSecondary }]}>
              {intervention.impactedCapabilities.map((cap) => capabilityLabel(cap, t)).join(' · ')}
            </Text>
          )}
          {intervention.nextAction.label && intervention.nextAction.route && (
            <AppButton
              title={intervention.nextAction.label}
              variant={isRed ? 'danger' : 'primary'}
              size="md"
              onPress={() => {
                haptic.medium();
                if (intervention.nextAction.route === '/account-security/recovery') {
                  // The intervention payload carries a generic route, not a
                  // caseId — resolve the active (or new) case idempotently
                  // and land on the real recovery flow.
                  void openRecoveryCase();
                } else if (intervention.nextAction.route === '/account-security/sessions') {
                  // Scroll to sessions section — they're already on screen
                  haptic.light();
                } else if (intervention.nextAction.route === '/support') {
                  navigation.navigate('HelpSupport');
                }
              }}
              style={styles.interventionAction}
            />
          )}
        </View>
      )}

      {/* ── Security check — the run-on-demand action. One row, one
          destination: the result surface evaluates the evidenced posture
          and points at the screens that fix findings. ────────────────── */}
      <SettingsSection title={t('security.check.sectionTitle')}>
        <FlagshipNavigationRow
          title={t('security.check.runAction')}
          subtitle={t('security.check.runHint')}
          icon="shield-outline"
          onPress={() => navigation.navigate('AccountSecurityCheck')}
          separator={false}
          accessibilityLabel={t('security.check.runA11y')}
          accessibilityHint={t('security.check.runHintA11y')}
        />
      </SettingsSection>

      {/* ── Sessions section — the locked settings grammar (grouped card +
          compact uppercase header), inherited from SettingsSection rather
          than hand-rolled here. ─────────────────────────────────────── */}
      <SettingsSection
        title={activeSessions.length === 0 ? t('security.sessions.emptyTitle') : t('security.sessions.title')}
      >
        {otherSessions.length > 0 && (
          <FlagshipNavigationRow
            title={t('security.sessions.revokeOthers')}
            subtitle={t('security.sessions.otherCount', { count: otherSessions.length })}
            icon="log-out-outline"
            iconColor={colors.dangerText}
            danger
            onPress={handleRevokeOthers}
            separator={false}
            accessibilityLabel={t('security.sessions.revokeOthersA11y')}
            accessibilityHint={t('security.sessions.revokeOthersHint')}
          />
        )}
        {activeSessions.map((session, index) => (
          <SessionRow
            key={session.id}
            session={session}
            isRevoking={revokingId === session.id}
            onRevoke={() => handleRevokeSession(session.id)}
            isLast={index === activeSessions.length - 1}
            colors={colors}
            styles={styles}
          />
        ))}
        {activeSessions.length === 0 && (
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {t('security.sessions.empty')}
          </Text>
        )}
      </SettingsSection>

      {/* ── Recovery section (restrained, no decorative danger zone) ── */}
      <SettingsSection title={t('security.accountAccess')}>
        <FlagshipNavigationRow
          title={t('security.passkeys.add')}
          disabled={!isPasskeySupported() || registeringPasskey}
          subtitle={!isPasskeySupported() ? t('security.passkeys.websiteOnly') : passkeys.length > 0
            ? t('security.passkeys.count', { count: passkeys.length })
            : t('security.passkeys.emptyHint')}
          icon="key-outline"
          onPress={handleRegisterPasskey}
          separator={passkeys.length > 0}
          accessibilityLabel={t('security.passkeys.addA11y')}
          accessibilityHint={t('security.passkeys.addHint')}
        />
        {passkeys.map((passkey, index) => (
          <PasskeyRow
            key={passkey.credentialId}
            passkey={passkey}
            isRemoving={removingPasskeyId === passkey.credentialId}
            onRemove={() => handleRemovePasskey(passkey.credentialId)}
            isLast={index === passkeys.length - 1}
            colors={colors}
            styles={styles}
          />
        ))}
        <FlagshipNavigationRow
          title={t('security.recovery.rowTitle')}
          subtitle={t('security.recovery.rowSubtitle')}
          icon="lock-closed-outline"
          onPress={handleDeclareCompromise}
          separator={false}
          accessibilityLabel={t('security.recovery.rowA11y')}
          accessibilityHint={t('security.recovery.rowHint')}
        />
      </SettingsSection>

      {/* ── Support (restrained secondary) ──────────────────────────── */}
      <SettingsSection title={t('security.support.sectionTitle')}>
        <FlagshipNavigationRow
          title={t('security.support.title')}
          icon="chatbubble-outline"
          onPress={() => navigation.navigate('HelpSupport')}
          separator={false}
          accessibilityLabel={t('security.support.a11y')}
          accessibilityHint={t('security.support.hint')}
        />
      </SettingsSection>
      </ScrollView>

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

// ── Session row ────────────────────────────────────────────────────────

function SessionRow({
  session,
  isRevoking,
  onRevoke,
  isLast,
  colors,
  styles }: {
  session: SecuritySessionInfo;
  isRevoking: boolean;
  onRevoke: () => void;
  isLast: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('settings');
  const icon = platformIcon(session.platform);
  return (
    <View style={[styles.sessionRow, !isLast && { borderBottomColor: colors.borderSubtle }]}>
      <View style={styles.sessionIconWrap}>
        <AppIcon name={icon} size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
      </View>
      <View style={styles.sessionContent}>
        <Text style={[styles.sessionDevice, { color: colors.textPrimary }]}>
          {session.deviceName || session.platform || t('security.sessions.unknownDevice')}
          {session.isCurrent && (
            <Text style={[styles.sessionCurrent, { color: colors.successText }]}>  · {t('security.sessions.thisDevice')}</Text>
          )}
        </Text>
        <Text style={[styles.sessionMeta, { color: colors.textSecondary }]}>
          {formatLastActive(session.lastSeenAt, t)}
          {session.ipAddress ? `  · ${session.ipAddress}` : ''}
        </Text>
      </View>
      {!session.isCurrent && !session.isRevoked && (
        <AppButton
          title={isRevoking ? '…' : t('security.sessions.revoke')}
          variant="ghost"
          size="sm"
          onPress={onRevoke}
          disabled={isRevoking}
          style={styles.revokeBtn}
        />
      )}
      {session.isRevoked && !session.isCurrent && (
        <Text style={[styles.revokedLabel, { color: colors.textMuted }]}>
          {t('security.sessions.revoked')}
        </Text>
      )}
    </View>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────

function capabilityLabel(cap: string, t: SecurityTranslate): string {
  const keys: Record<string, string> = {
    payout_changes: 'security.capabilities.payout_changes',
    withdrawals: 'security.capabilities.withdrawals',
    protected_field_changes: 'security.capabilities.protected_field_changes' };
  const key = keys[cap];
  return key ? t(key) : cap;
}

// ── Styles ─────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    interventionBanner: {
      borderLeftWidth: Stroke.emphasis,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      marginHorizontal: Space.md,
      marginTop: Space.sm,
      marginBottom: Space.lg,
      gap: Space.xs },
    interventionText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing },
    interventionCaps: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight },
    interventionAction: {
      marginTop: Space.xs,
      alignSelf: 'flex-start' },
    // Section geometry now belongs to SettingsSection (the locked settings
    // grammar) — the hand-rolled section/sectionTitle pair this screen used
    // to carry is gone.
    sessionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.md,
      borderBottomWidth: Stroke.hairline,
      minHeight: Control.row },
    sessionIconWrap: {
      marginRight: Space.md },
    sessionContent: {
      flex: 1,
      gap: Space.xxs },
    sessionDevice: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    sessionCurrent: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    sessionMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    revokeBtn: {
      minWidth: 60 },
    revokedLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    emptyText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md } });
}

// ── Passkey row ────────────────────────────────────────────────────────

function PasskeyRow({
  passkey,
  isRemoving,
  onRemove,
  isLast,
  colors,
  styles }: {
  passkey: PasskeyInfo;
  isRemoving: boolean;
  onRemove: () => void;
  isLast: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('settings');
  const label = passkey.name || (passkey.backupEligible ? t('security.passkeys.syncedPasskey') : t('security.passkeys.thisDevice'));
  return (
    <View style={[styles.sessionRow, !isLast && { borderBottomColor: colors.borderSubtle }]}>
      <View style={styles.sessionIconWrap}>
        <AppIcon name="key" size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
      </View>
      <View style={styles.sessionContent}>
        <Text style={[styles.sessionDevice, { color: colors.textPrimary }]}>
          {label}
        </Text>
        <Text style={[styles.sessionMeta, { color: colors.textSecondary }]}>
          {passkey.backupEligible ? t('security.passkeys.syncedAcross') : t('security.passkeys.singleDevice')}
          {passkey.lastUsedAt ? `  · ${t('security.passkeys.usedAgo', { time: formatLastActive(passkey.lastUsedAt, t) })}` : ''}
        </Text>
      </View>
      <AppButton
        title={isRemoving ? '…' : t('security.passkeys.remove')}
        variant="ghost"
        size="sm"
        onPress={onRemove}
        style={styles.revokeBtn}
      />
    </View>
  );
}
