import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useStore } from '../store/useStore';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Control, LetterSpacing, Radius, Space, Stroke, Typography } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import {
  fetchIncident,
  createRecoveryChallenge,
  verifyRecoveryChallenge,
  restoreAccess,
  type CompromiseIncidentDetail } from '../services/accountSecurityApi';
import { formatShortDate } from '../utils/dateFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'AccountSecurityRecovery'>;

type RecoveryPhase = 'overview' | 'verify' | 'verifying' | 'restoring' | 'done';

/** The recovery factors the backend actually accepts
 *  (POST /account-security/recovery/:id/challenges — factor enum).
 *
 *  `passkey` is deliberately absent from the native surface: the passkey
 *  credential adapter in this app is browser WebAuthn
 *  (services/passkeyApi — `isPasskeySupported()` is false on native), so a
 *  native passkey challenge could never produce an assertion. Rendering the
 *  row would be a control that cannot perform its action (§11). It stays a
 *  website-only factor, like passkey registration on AccountSecurityScreen.
 *
 *  Availability is derived from the account's real state — the email/phone
 *  on file and the 2FA flag from the profile — and the server stays the
 *  authority: a stale local view surfaces the backend's honest
 *  CHANNEL_UNAVAILABLE / TWO_FACTOR_NOT_CONFIGURED error rather than a
 *  fabricated path. */
type RecoveryFactor = 'email' | 'phone' | 'totp';

/** Mask a contact down to its recognisable shape — enough to confirm the
 *  right email/phone without re-exposing the full address on a screen that
 *  may be read over a shoulder. */
function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return '•••';
  const domain = email.slice(at);
  const name = email.slice(0, at);
  return `${name.slice(0, 1)}•••${domain}`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 3) return '•••';
  return `••• ${digits.slice(-3)}`;
}

/**
 * AccountSecurityRecoveryScreen — the account-takeover recovery checklist.
 *
 * Design (AGENTS.md §4 — Anti-AI design policy):
 * - A focused recovery checklist with the next safest action, NOT a
 *   dashboard of cards.
 * - No card-on-card composition, no decorative warning gradient, no
 *   pulsing shields, no animated risk meters.
 * - The user chooses the verification factor the backend actually supports
 *   (email / phone / authenticator) — every factor offered has a real
 *   verification flow behind it; unavailable ones are not rendered.
 * - One dominant next action; support is a restrained secondary row.
 * - The user sees plain-language state, what is protected, and what they
 *   need to do next — never internal risk scores or surveillance details.
 * - Money is NEVER auto-released on recovery. The cooldown is visible.
 */
export default function AccountSecurityRecoveryScreen({ navigation, route }: Props) {
  const caseId = route.params?.caseId;
  const { show } = useToast();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('settings');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const currentUser = useStore((state) => state.currentUser);
  const twoFactorEnabled = useStore((state) => state.twoFactorEnabled);

  const [incident, setIncident] = useState<CompromiseIncidentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<RecoveryPhase>('overview');
  const [factor, setFactor] = useState<RecoveryFactor | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [proof, setProof] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // The factors this account can actually answer — derived from the real
  // account state, each backed by a real backend verification flow.
  const availableFactors = useMemo(() => {
    const factors: RecoveryFactor[] = [];
    if (currentUser?.email) factors.push('email');
    if (currentUser?.phone) factors.push('phone');
    if (twoFactorEnabled) factors.push('totp');
    return factors;
  }, [currentUser?.email, currentUser?.phone, twoFactorEnabled]);

  const loadIncident = useCallback(async () => {
    if (!caseId) {
      setError(t('security.recoveryScreen.noCase'));
      setLoading(false);
      return;
    }
    try {
      setError(null);
      const data = await fetchIncident(caseId);
      setIncident(data);
      if (data.state === 'restored_monitored' || data.state === 'closed_genuine') {
        setPhase('done');
      }
    } catch (err) {
      const parsed = parseApiError(err, t('security.recoveryScreen.loadError'));
      setError(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [caseId, t]);

  useEffect(() => {
    void loadIncident();
  }, [loadIncident]);

  const handleRefresh = useCallback(() => {
    haptic.light();
    setRefreshing(true);
    void loadIncident();
  }, [loadIncident, haptic]);

  const handleStartVerification = useCallback(async (selected: RecoveryFactor) => {
    if (!caseId) return;
    setActionLoading(true);
    try {
      const challenge = await createRecoveryChallenge(caseId, { factor: selected });
      setChallengeId(challenge.challengeId);
      setFactor(selected);
      setPhase('verify');
      haptic.medium();
    } catch (err) {
      // The server is the authority on channel availability — a stale local
      // view surfaces its honest error (CHANNEL_UNAVAILABLE, delivery
      // failure) instead of a fabricated path.
      const parsed = parseApiError(err, t('security.recoveryScreen.toasts.startError'));
      show(parsed.message, 'error');
    } finally {
      setActionLoading(false);
    }
  }, [caseId, haptic, show, t]);

  const handleVerify = useCallback(async () => {
    if (!caseId || !challengeId || !proof.trim()) return;
    setPhase('verifying');
    try {
      const result = await verifyRecoveryChallenge(caseId, challengeId, proof.trim());
      if (result.verified) {
        haptic.heavy();
        setPhase('restoring');
        // Auto-proceed to restore — the single-use token proves the
        // challenge was verified; session possession alone is insufficient.
        try {
          const restoration = await restoreAccess(caseId, result.restoreToken);
          setIncident((prev) => prev ? {
            ...prev,
            state: restoration.state,
            cooldownUntil: restoration.cooldownUntil,
            recoveryMethod: 'trusted_channel' } : prev);
          setPhase('done');
          show(t('security.recoveryScreen.toasts.restored'), 'success');
        } catch (restoreErr) {
          const parsed = parseApiError(restoreErr, t('security.recoveryScreen.toasts.restoreFailed'));
          show(parsed.message, 'error');
          setPhase('overview');
        }
      } else {
        haptic.medium();
        show(t('security.recoveryScreen.toasts.codeMismatch'), 'error');
        setPhase('verify');
      }
    } catch (err) {
      const parsed = parseApiError(err, t('security.recoveryScreen.toasts.verifyFailed'));
      show(parsed.message, 'error');
      setPhase('verify');
    }
  }, [caseId, challengeId, proof, haptic, show, t]);

  const verifyPrompt = factor === 'totp'
    ? t('security.recoveryScreen.verify.enterTotp')
    : factor === 'phone'
      ? t('security.recoveryScreen.verify.enterPhone')
      : t('security.recoveryScreen.verify.enterEmail');

  const factorLabel = (selected: RecoveryFactor): string =>
    selected === 'totp'
      ? t('security.recoveryScreen.factors.totp.title')
      : selected === 'phone'
        ? t('security.recoveryScreen.factors.phone.title')
        : t('security.recoveryScreen.factors.email.title');

  const factorHint = (selected: RecoveryFactor): string => {
    if (selected === 'totp') return t('security.recoveryScreen.factors.totp.hint');
    if (selected === 'phone' && currentUser?.phone) {
      return t('security.recoveryScreen.factors.phone.hint', { phone: maskPhone(currentUser.phone) });
    }
    if (currentUser?.email) {
      return t('security.recoveryScreen.factors.email.hint', { email: maskEmail(currentUser.email) });
    }
    return t('security.recoveryScreen.factors.email.hintNoValue');
  };

  // ── Loading state ──────────────────────────────────────────────────
  if (loading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.recoveryScreen.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState variant="loading" title={t('security.recoveryScreen.loading')} />
      </FlagshipScreen>
    );
  }

  // ── Error state ────────────────────────────────────────────────────
  if (error && !incident) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.recoveryScreen.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="error"
          actionLabel={t('security.recoveryScreen.retry')}
          onAction={() => {
            setLoading(true);
            void loadIncident();
          }}
        />
      </FlagshipScreen>
    );
  }

  if (!incident) return null;

  const isContained = incident.state === 'contained' || incident.state === 'suspected';
  const isRecovering = incident.state === 'recovery_in_progress';
  const isRestored = incident.state === 'restored_monitored';
  const isClosed = incident.state === 'closed_genuine' || incident.state === 'closed_compromised';

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('security.recoveryScreen.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Space.xl }}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
          />
        }
        showsVerticalScrollIndicator={false}
      >
      {/* ── Status summary (plain-language, no scores) ──────────────── */}
      <View style={[styles.statusBlock, { borderLeftColor: isRestored || isClosed ? colors.success : colors.warning }]}>
        <Text style={[styles.statusText, { color: colors.textPrimary }]}>
          {isRestored && t('security.recoveryScreen.status.restored')}
          {isClosed && t('security.recoveryScreen.status.closed')}
          {isContained && t('security.recoveryScreen.status.contained')}
          {isRecovering && t('security.recoveryScreen.status.recovering')}
        </Text>
        <Text style={[styles.statusSub, { color: colors.textSecondary }]}>
          {isRestored && t('security.recoveryScreen.status.restoredSub')}
          {isClosed && t('security.recoveryScreen.status.closedSub')}
          {isContained && t('security.recoveryScreen.status.containedSub')}
          {isRecovering && t('security.recoveryScreen.status.recoveringSub')}
        </Text>
      </View>

      {/* ── What is protected (truthful, no decoration) ─────────────── */}
      {(incident.payoutHoldActive || incident.withdrawalHoldActive || incident.protectedChangeHoldActive) && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
            {t('security.recoveryScreen.protected.title')}
          </Text>
          {incident.payoutHoldActive && (
            <View style={styles.protectedRowWrap}>
              <AppIcon name="lock" size={IconSize.xs} color="textSecondary" opticalCenter accessible={false} />
              <Text style={[styles.protectedRow, { color: colors.textPrimary }]}>{t('security.recoveryScreen.protected.payouts')}</Text>
            </View>
          )}
          {incident.withdrawalHoldActive && (
            <View style={styles.protectedRowWrap}>
              <AppIcon name="lock" size={IconSize.xs} color="textSecondary" opticalCenter accessible={false} />
              <Text style={[styles.protectedRow, { color: colors.textPrimary }]}>{t('security.recoveryScreen.protected.withdrawals')}</Text>
            </View>
          )}
          {incident.protectedChangeHoldActive && (
            <View style={styles.protectedRowWrap}>
              <AppIcon name="lock" size={IconSize.xs} color="textSecondary" opticalCenter accessible={false} />
              <Text style={[styles.protectedRow, { color: colors.textPrimary }]}>{t('security.recoveryScreen.protected.profileChanges')}</Text>
            </View>
          )}
          <Text style={[styles.protectedNote, { color: colors.textMuted }]}>
            {t('security.recoveryScreen.protected.note')}
          </Text>
        </View>
      )}

      {/* ── Recovery checklist ──────────────────────────────────────── */}
      {!isRestored && !isClosed && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
            {t('security.recoveryScreen.steps.title')}
          </Text>

          {/* Step 1: Verify identity */}
          <ChecklistStep
            number={1}
            title={t('security.recoveryScreen.steps.confirmTitle')}
            description={t('security.recoveryScreen.steps.confirmDesc')}
            done={isRecovering || phase === 'verify' || phase === 'verifying'}
            colors={colors}
            styles={styles}
          />

          {phase === 'overview' && (
            <View style={styles.factorList}>
              {availableFactors.map((selected) => (
                <AnimatedPressable
                  key={selected}
                  onPress={() => void handleStartVerification(selected)}
                  disabled={actionLoading}
                  style={[styles.factorRow, { borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={factorLabel(selected)}
                  accessibilityHint={factorHint(selected)}
                >
                  <View style={styles.factorText}>
                    <Text style={[styles.factorTitle, { color: colors.textPrimary }]}>
                      {factorLabel(selected)}
                    </Text>
                    <Text style={[styles.factorHint, { color: colors.textSecondary }]}>
                      {factorHint(selected)}
                    </Text>
                  </View>
                  <AppIcon name="chevron-forward" size={IconSize.xs} color="textMuted" opticalCenter accessible={false} />
                </AnimatedPressable>
              ))}
              {availableFactors.length === 0 && (
                <Text style={[styles.factorEmpty, { color: colors.textMuted }]}>
                  {t('security.recoveryScreen.factors.empty')}
                </Text>
              )}
            </View>
          )}

          {phase === 'verify' && factor && (
            <View style={styles.verifyBlock}>
              <Text style={[styles.verifyLabel, { color: colors.textSecondary }]}>
                {verifyPrompt}
              </Text>
              <TextInput
                style={[styles.verifyInput, { color: colors.textPrimary, borderColor: colors.border }]}
                value={proof}
                onChangeText={setProof}
                placeholder={t('security.recoveryScreen.verify.placeholder')}
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                autoCapitalize="none"
                autoFocus
              />
              <AppButton
                title={t('security.recoveryScreen.verify.verifyCta')}
                variant="primary"
                size="md"
                onPress={handleVerify}
                disabled={!proof.trim() || phase !== 'verify'}
                style={styles.stepAction}
              />
              {/* A factor that fails (delivery trouble, wrong app open) must
                  not strand the user — the other enrolled factors stay one
                  tap away. */}
              <AnimatedPressable
                onPress={() => {
                  setPhase('overview');
                  setProof('');
                  setChallengeId(null);
                  setFactor(null);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('security.recoveryScreen.verify.differentMethod')}
              >
                <Text style={[styles.differentMethod, { color: colors.brand }]}>
                  {t('security.recoveryScreen.verify.differentMethod')}
                </Text>
              </AnimatedPressable>
            </View>
          )}

          {phase === 'verifying' && (
            <Text style={[styles.verifyingText, { color: colors.textMuted }]}>
              {t('security.recoveryScreen.verify.verifying')}
            </Text>
          )}

          {phase === 'restoring' && (
            <Text style={[styles.verifyingText, { color: colors.textMuted }]}>
              {t('security.recoveryScreen.verify.restoring')}
            </Text>
          )}

          {/* Step 2: Restore (happens automatically after verification) */}
          <ChecklistStep
            number={2}
            title={t('security.recoveryScreen.steps.restoreTitle')}
            description={t('security.recoveryScreen.steps.restoreDesc')}
            done={isRestored || isClosed}
            colors={colors}
            styles={styles}
          />

          {/* Step 3: Cooldown */}
          <ChecklistStep
            number={3}
            title={t('security.recoveryScreen.steps.monitorTitle')}
            description={incident.cooldownUntil
              ? t('security.recoveryScreen.steps.monitorDescDate', { date: formatShortDate(incident.cooldownUntil) })
              : t('security.recoveryScreen.steps.monitorDesc')}
            done={isClosed}
            colors={colors}
            styles={styles}
          />
        </View>
      )}

      {/* ── Done state ──────────────────────────────────────────────── */}
      {(isRestored || isClosed) && (
        <View style={styles.section}>
          <AppButton
            title={t('security.recoveryScreen.done')}
            variant="primary"
            size="md"
            onPress={() => navigation.navigate('AccountSecurity')}
            style={styles.doneAction}
          />
        </View>
      )}

      {/* ── Support (restrained secondary) ──────────────────────────── */}
      <View style={styles.section}>
        <Text style={[styles.supportText, { color: colors.textSecondary }]}>
          {t('security.recoveryScreen.needHelp')}{' '}
          <Text
            style={{ color: colors.brand }}
            onPress={() => navigation.navigate('HelpSupport')}
          >
            {t('security.recoveryScreen.contactSupport')}
          </Text>
        </Text>
      </View>
      </ScrollView>
    </FlagshipScreen>
  );
}

// ── Checklist step ─────────────────────────────────────────────────────

function ChecklistStep({
  number,
  title,
  description,
  done,
  colors,
  styles }: {
  number: number;
  title: string;
  description: string;
  done: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.stepRow}>
      <View style={[
        styles.stepNumber,
        { backgroundColor: done ? colors.success : colors.surfaceAlt, borderColor: done ? colors.success : colors.border },
      ]}>
        {done ? (
          <AppIcon name="check" size={IconSize.xs} color={colors.background} opticalCenter accessible={false} />
        ) : (
          <Text style={[styles.stepNumberText, { color: colors.textSecondary }]}>{number}</Text>
        )}
      </View>
      <View style={styles.stepContent}>
        <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>
          {title}
        </Text>
        <Text style={[styles.stepDesc, { color: colors.textSecondary }]}>
          {description}
        </Text>
      </View>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    statusBlock: {
      borderLeftWidth: Stroke.emphasis,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      marginBottom: Space.lg,
      gap: Space.xs },
    statusText: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      lineHeight: TypographyV2.sectionTitle.lineHeight },
    statusSub: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    section: {
      marginBottom: Space.lg,
      paddingHorizontal: Space.md },
    sectionTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textTransform: 'uppercase',
      marginBottom: Space.sm },
    protectedRowWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.xs,
    },
    protectedRow: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    protectedNote: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.sm },
    factorList: {
      gap: Space.sm,
      marginTop: Space.sm,
      marginBottom: Space.sm },
    factorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      minHeight: Control.row },
    factorText: {
      flex: 1,
      gap: Space.xxs },
    factorTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    factorHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    factorEmpty: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      paddingVertical: Space.sm },
    differentMethod: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      paddingVertical: Space.xs,
      alignSelf: 'center' },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingVertical: Space.sm,
      gap: Space.md },
    stepNumber: {
      width: 24,
      height: 24,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: Stroke.standard,
      marginTop: Space.xxs },
    stepNumberText: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: Typography.family.semibold },
    stepContent: {
      flex: 1,
      gap: Space.xxs },
    stepTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    stepDesc: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight },
    stepAction: {
      marginTop: Space.sm,
      marginBottom: Space.sm,
      alignSelf: 'flex-start' },
    verifyBlock: {
      marginTop: Space.sm,
      marginBottom: Space.sm,
      gap: Space.sm },
    verifyLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    verifyInput: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: LetterSpacing.caps + 1.18,
      maxWidth: 220 },
    verifyingText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      paddingVertical: Space.sm },
    doneAction: {
      alignSelf: 'stretch' },
    supportText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      textAlign: 'center',
      paddingVertical: Space.md } });
}