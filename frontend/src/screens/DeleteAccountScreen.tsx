import React, { useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Google from 'expo-auth-session/providers/google';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { ApiRequestError, parseApiError } from '../lib/apiClient';
import {
  fetchConnectedAccounts,
  requestAccountDeletion,
  type ConnectedAccount,
  type DeleteAccountOauthProof,
} from '../services/accountApi';
import { hasGoogleOAuthConfig } from '../components/login/loginViewModels';
import { logoutFromSession } from '../services/authApi';
import { clearUserScopedQueryCache } from '../platform/server';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useBiometricGate } from '../hooks/useBiometricGate';
import { BiometricGatePrompt } from '../components/security/BiometricGate';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'DeleteAccount'>;

const DELETE_CONFIRM_PHRASE = 'DELETE';

const REASON_OPTIONS: { value: string; label: string; tKey: string }[] = [
  { value: 'too_many_emails', label: 'Too many emails', tKey: 'accountDeletion.reasons.tooManyEmails' },
  { value: 'privacy_concerns', label: 'Privacy concerns', tKey: 'accountDeletion.reasons.privacyConcerns' },
  { value: 'found_another_app', label: 'Found another app', tKey: 'accountDeletion.reasons.foundAnotherApp' },
  { value: 'too_hard_to_use', label: 'Too hard to use', tKey: 'accountDeletion.reasons.tooHardToUse' },
  { value: 'other', label: 'Other', tKey: 'accountDeletion.reasons.other' },
];

// The zod schema is built inside the component (see resolvedDeleteSchema) so
// validation messages can resolve through i18n — module-level schemas cannot
// call t().

type DeleteFormValues = {
  confirmText: string;
  password?: string;
  totpCode?: string;
  reason?: string;
};

export default function DeleteAccountScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const twoFactorEnabled = useStore((state) => state.twoFactorEnabled);
  const fetchMyProfile = useStore((state) => state.fetchMyProfile);
  const logout = useStore((state) => state.logout);
  const { show } = useToast();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('settings');

  // ── Biometric gate (OWASP M5) ──
  // Account deletion is irreversible. Require biometric re-authentication
  // before showing the deletion form. The form itself still requires the
  // password (server-side verification), so this is defence-in-depth.
  const biometricGate = useBiometricGate();

  const [isDeleting, setIsDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [selectedReason, setSelectedReason] = React.useState<string | null>(null);

  // ── Credential type + OAuth re-auth (passwordless accounts) ──
  // `hasPassword === null` means "still loading" — the form fails toward the
  // passworded path, which is the common case.
  const [hasPassword, setHasPassword] = React.useState<boolean | null>(null);
  const [connectedAccounts, setConnectedAccounts] =
    React.useState<ConnectedAccount[] | null>(null);
  const [oauthProof, setOauthProof] = React.useState<DeleteAccountOauthProof | null>(null);
  const [oauthLoading, setOauthLoading] = React.useState<'google' | 'apple' | null>(null);
  const [oauthError, setOauthError] = React.useState<string | null>(null);

  const username = currentUser?.username ?? '';

  // Identity-token request only — unlike the login flow, this token is sent
  // to DELETE /users/me as re-auth proof and never creates a session.
  const [googleRequest, googleResponse, promptGoogleAuth] = Google.useIdTokenAuthRequest({
    clientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID || 'dev-client-id-placeholder',
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID,
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID || 'dev-android-client-id-placeholder',
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID });

  // A password is required only when the account actually has one; OAuth-only
  // accounts prove identity with a provider identity token instead. RHF reads
  // the resolver from its options on every validation pass, so keying the
  // schema on `hasPassword` is safe.
  const resolvedDeleteSchema = useMemo(
    () =>
      z
        .object({
          confirmText: z
            .string()
            .min(1, t('accountDeletion.validation.typeToContinue'))
            .refine(
              (v) => v.trim().toUpperCase() === DELETE_CONFIRM_PHRASE,
              t('accountDeletion.validation.typeExactly', { phrase: DELETE_CONFIRM_PHRASE }),
            ),
          // Optional at the schema level — whether a password is actually
          // required depends on the account's credential type. The
          // component-level superRefine enforces it unless the account is
          // OAuth-only (hasPassword === false).
          password: z.string().optional(),
          totpCode: z.string().optional(),
          reason: z.string().optional() })
        .superRefine((values, ctx) => {
          if (hasPassword !== false && !(values.password ?? '').trim()) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['password'],
              message: t('accountDeletion.fields.passwordRequired'),
            });
          }
        }),
    [hasPassword, t],
  );

  const {
    control,
    handleSubmit,
    watch,
    formState: { errors } } = useForm<DeleteFormValues>({
    resolver: zodResolver(resolvedDeleteSchema),
    defaultValues: {
      confirmText: '',
      password: '',
      totpCode: '',
      reason: undefined },
    mode: 'onChange' });

  const confirmTextValue = watch('confirmText');
  const passwordValue = watch('password');
  const totpCodeValue = watch('totpCode');
  // OAuth-only accounts submit a captured provider identity token instead of
  // a password; with no linked provider there is no viable path and the UI
  // shows a support message rather than a dead button.
  const identityVerified =
    hasPassword === false ? oauthProof !== null : (passwordValue?.length ?? 0) > 0;
  const canSubmit =
    confirmTextValue?.trim().toUpperCase() === DELETE_CONFIRM_PHRASE &&
    identityVerified &&
    (!twoFactorEnabled || (totpCodeValue?.replace(/\s+/g, '').length ?? 0) >= 6) &&
    !isDeleting;

  // Refresh the profile payload on mount so the TOTP gate below reflects
  // the current server-side 2FA state — a flag captured at login can be
  // stale when 2FA was toggled on another device or the web.
  React.useEffect(() => {
    void fetchMyProfile();
  }, [fetchMyProfile]);

  // Load the account's credential type so OAuth-only accounts get provider
  // re-auth instead of a password field. On failure `hasPassword` stays null
  // and the password form remains — the backend is still the source of truth
  // (it returns 400 OAUTH_REAUTH_REQUIRED when oauth proof is missing).
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await fetchConnectedAccounts();
        if (cancelled) return;
        setConnectedAccounts(data.accounts);
        setHasPassword(data.hasPassword);
      } catch {
        // Keep hasPassword null — the password field stays visible.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Capture the Google identity token once the OAuth round-trip resolves.
  React.useEffect(() => {
    if (!googleResponse) return;
    if (googleResponse.type !== 'success') {
      if (googleResponse.type === 'error') {
        setOauthError(t('accountDeletion.oauth.googleFailedRetry'));
      }
      setOauthLoading(null);
      return;
    }
    const idToken =
      googleResponse.authentication?.idToken ??
      (typeof googleResponse.params?.id_token === 'string'
        ? googleResponse.params.id_token
        : null);
    if (!idToken) {
      setOauthLoading(null);
      setOauthError(t('accountDeletion.oauth.googleNoToken'));
      return;
    }
    setOauthProof({ provider: 'google', identityToken: idToken });
    setOauthError(null);
    setOauthLoading(null);
  }, [googleResponse]);

  const handleGoogleVerify = useCallback(async () => {
    if (oauthLoading || isDeleting) return;
    if (!hasGoogleOAuthConfig() || !googleRequest) {
      setOauthError(t('accountDeletion.oauth.googleUnavailable'));
      return;
    }
    setOauthLoading('google');
    setOauthError(null);
    try {
      const response = await promptGoogleAuth();
      // Success is captured by the googleResponse effect above; only the
      // non-success path needs the loading flag cleared here.
      if (response.type !== 'success') setOauthLoading(null);
    } catch (error) {
      setOauthLoading(null);
      setOauthError(t('accountDeletion.oauth.providerFailed', { provider: 'Google', message: (error as Error).message }));
    }
  }, [oauthLoading, isDeleting, googleRequest, promptGoogleAuth, t]);

  const handleAppleVerify = useCallback(async () => {
    if (oauthLoading || isDeleting) return;
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) {
      setOauthError(t('accountDeletion.oauth.appleIosOnly'));
      return;
    }
    setOauthLoading('apple');
    setOauthError(null);
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ] });
      if (!credential.identityToken) throw new Error(t('accountDeletion.oauth.missingToken'));
      setOauthProof({ provider: 'apple', identityToken: credential.identityToken });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== 'ERR_REQUEST_CANCELED') {
        setOauthError(t('accountDeletion.oauth.providerFailed', { provider: 'Apple', message: (error as Error).message }));
      }
    } finally {
      setOauthLoading(null);
    }
  }, [oauthLoading, isDeleting, t]);

  // Providers offered for re-auth: the google/apple identities linked to the
  // account. When the accounts list is unavailable both are offered; when it
  // is loaded and neither is linked there is no viable re-auth path.
  const oauthProviders = useMemo<('google' | 'apple')[]>(() => {
    if (connectedAccounts === null) return ['google', 'apple'];
    const linked = new Set<'google' | 'apple'>();
    for (const account of connectedAccounts) {
      if (account.provider === 'google' || account.provider === 'apple') {
        linked.add(account.provider);
      }
    }
    return Array.from(linked);
  }, [connectedAccounts]);

  const onSubmit = useCallback(
    async (values: DeleteFormValues) => {
      if (!currentUser?.id) {
        show(t('accountDeletion.errors.signInFirst'), 'error');
        return;
      }
      setIsDeleting(true);
      setDeleteError(null);
      try {
        const reasonLabel =
          REASON_OPTIONS.find((r) => r.value === selectedReason)?.label ??
          // API payload — stays English regardless of UI locale.
          'User initiated account deletion from mobile settings';
        const result = await requestAccountDeletion(
          values.password,
          values.confirmText,
          reasonLabel,
          values.totpCode,
          oauthProof ?? undefined,
        );
        await logoutFromSession();
        clearUserScopedQueryCache();
        logout();
        // 'delete' compound pattern — destructive commit confirmed by the
        // backend (heavy impact → error notification).
        haptic.patterns.delete();
        // The backend erases synchronously inside one transaction — report
        // the completed outcome, not a "submitted" queue position.
        show(t('accountDeletion.success.deleted', { requestId: result.requestId }), 'success');
        navigation.reset({ index: 0, routes: [{ name: 'AuthLanding' }] });
      } catch (error) {
        const parsed = parseApiError(error, t('accountDeletion.errors.deleteFailed'));
        // 409 carries a `blockers` list — translate it into specific copy so
        // the user knows exactly what must resolve before deletion.
        const blockers =
          error instanceof ApiRequestError &&
          Array.isArray((error.details as { blockers?: unknown } | null)?.blockers)
            ? ((error.details as { blockers: string[] }).blockers)
            : null;
        if (blockers && blockers.length > 0) {
          const labels: Record<string, string> = {
            open_orders: t('accountDeletion.blockers.openOrders'),
            open_return_cases: t('accountDeletion.blockers.openReturnCases'),
            pending_payouts: t('accountDeletion.blockers.pendingPayouts'),
            inflight_withdrawals: t('accountDeletion.blockers.inflightWithdrawals'),
          };
          const listed = blockers.map((b) => labels[b] ?? b.replace(/_/g, ' '));
          setDeleteError(
            t('accountDeletion.errors.blocked', { blockers: listed.join(', ') })
          );
        } else {
          setDeleteError(parsed.message);
        }
        haptic.light();
      } finally {
        setIsDeleting(false);
      }
    },
    [currentUser?.id, logout, show, haptic, navigation, selectedReason, oauthProof, t],
  );

  const consequences = useMemo(
    () => [
      { icon: 'person-remove-outline' as const, text: t('accountDeletion.consequences.profile') },
      { icon: 'bag-handle-outline' as const, text: t('accountDeletion.consequences.listings') },
      { icon: 'wallet-outline' as const, text: t('accountDeletion.consequences.records') },
      { icon: 'alert-circle-outline' as const, text: t('accountDeletion.consequences.obligations') },
    ],
    [t],
  );

  // Auto-prompt biometric once availability is confirmed.
  React.useEffect(() => {
    if (biometricGate.status === 'locked' && !biometricGate.isAuthenticating) {
      void biometricGate.authenticate(t('accountDeletion.biometric.reason'));
    }
  }, [biometricGate.status, biometricGate.isAuthenticating, biometricGate.authenticate, t]);

  // ── Biometric gate: block the deletion form until authenticated ──
  if (biometricGate.status === 'pending' || biometricGate.status === 'locked') {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('accountDeletion.title')}
            onBack={() => navigation.goBack()}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <BiometricGatePrompt
          gate={biometricGate}
          reason={t('accountDeletion.biometric.reason')}
          onBack={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('accountDeletion.title')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: Space.md,
          paddingTop: Space.sm,
          paddingBottom: insets.bottom + Space.xxl }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Warning hero ── */}
        <View>
          <View style={[styles.warningHero, { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder }]}>
            <View style={styles.warningHeader}>
              <View style={[styles.warningIcon, { backgroundColor: colors.danger }]}>
                <AppIcon name="warning" size={IconSize.md} color={colors.surface} opticalCenter accessible={false} />
              </View>
              <View style={styles.warningHeaderText}>
                <Text style={[styles.warningTitle, { color: colors.dangerText }]}>{t('accountDeletion.warning.title')}</Text>
                <Text style={[styles.warningSubtitle, { color: colors.textSecondary }]}>
                  {t('accountDeletion.warning.subtitle')}
                </Text>
              </View>
            </View>
            <Text style={[styles.warningBody, { color: colors.textSecondary }]}>
              {t('accountDeletion.warning.body')}
            </Text>
          </View>
        </View>

        {/* ── What happens ── */}
        <View>
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('accountDeletion.sections.whatHappens')}</Text>
          <View style={[styles.consequenceCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {consequences.map((item, i) => (
              <View
                key={i}
                style={[
                  styles.consequenceRow,
                  i < consequences.length - 1 && {
                    borderBottomColor: colors.border,
                    borderBottomWidth: StyleSheet.hairlineWidth },
                ]}
              >
                <View style={styles.consequenceIcon}>
                  <AppIcon name={item.icon} size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                </View>
                <Text style={[styles.consequenceText, { color: colors.textSecondary }]}>
                  {item.text}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── Confirmation form ── */}
        <View>
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('accountDeletion.sections.confirmIdentity')}
          </Text>

          {/* Type DELETE */}
          <Controller
            control={control}
            name="confirmText"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label={t('accountDeletion.fields.confirmLabel', { phrase: DELETE_CONFIRM_PHRASE })}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder={DELETE_CONFIRM_PHRASE}
                errorText={errors.confirmText?.message}
                accessibilityLabel={t('accountDeletion.fields.confirmA11y')}
                accessibilityHint={t('accountDeletion.fields.confirmHint', { phrase: DELETE_CONFIRM_PHRASE })}
                containerStyle={styles.fieldWrap}
              />
            )}
          />

          {/* Password — credential accounts only. While `hasPassword` is
              still loading (null) the password field stays visible; once the
              account is known to be OAuth-only it is replaced by provider
              re-auth below. */}
          {hasPassword !== false ? (
            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, onBlur, value } }) => (
                <AppInput
                  label={t('accountDeletion.fields.passwordLabel')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={t('accountDeletion.fields.passwordPlaceholder')}
                  errorText={errors.password?.message}
                  accessibilityLabel={t('accountDeletion.fields.passwordA11y')}
                  accessibilityHint={t('accountDeletion.fields.passwordHint')}
                  containerStyle={styles.fieldWrap}
                />
              )}
            />
          ) : (
            <View style={styles.fieldWrap}>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                {t('accountDeletion.oauth.linkedAccountLabel')}
              </Text>
              {oauthProviders.length === 0 ? (
                /* No linked google/apple identity and no password — there is
                   no self-serve re-auth path, so say so honestly. */
                <View
                  style={[
                    styles.oauthNotice,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <AppIcon name="information-circle-outline" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                  <Text style={[styles.oauthNoticeText, { color: colors.textSecondary }]}>
                    {t('accountDeletion.oauth.contactSupport')}
                  </Text>
                </View>
              ) : oauthProof ? (
                <View
                  style={[
                    styles.oauthNotice,
                    { backgroundColor: colors.successSubtle, borderColor: colors.successBorder },
                  ]}
                >
                  <AppIcon name="checkmark-circle" size={IconSize.sm} color={colors.successText} opticalCenter accessible={false} />
                  <Text style={[styles.oauthNoticeText, { color: colors.textPrimary }]}>
                    {t('accountDeletion.oauth.verifiedWith', { provider: oauthProof.provider === 'google' ? 'Google' : 'Apple' })}
                  </Text>
                  <Pressable
                    onPress={() => {
                      setOauthProof(null);
                      setOauthError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('accountDeletion.oauth.changeMethodA11y')}
                    hitSlop={HitSlop.around(IconSize.md)}
                  >
                    <Text style={[styles.oauthChangeText, { color: colors.brand }]}>{t('accountDeletion.oauth.change')}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.oauthButtons}>
                  {oauthProviders.includes('google') ? (
                    <AppButton
                      title={t('accountDeletion.oauth.googleButton')}
                      variant="secondary"
                      size="md"
                      icon={<AppIcon name="logo-google" size={IconSize.sm} color="textPrimary" opticalCenter accessible={false} />}
                      onPress={() => void handleGoogleVerify()}
                      loading={oauthLoading === 'google'}
                      disabled={oauthLoading !== null || isDeleting}
                      accessibilityLabel={t('accountDeletion.oauth.googleA11y')}
                      accessibilityHint={t('accountDeletion.oauth.googleHint')}
                      style={styles.oauthButton}
                    />
                  ) : null}
                  {oauthProviders.includes('apple') ? (
                    <AppButton
                      title={t('accountDeletion.oauth.appleButton')}
                      variant="secondary"
                      size="md"
                      icon={<AppIcon name="logo-apple" size={IconSize.sm} color="textPrimary" opticalCenter accessible={false} />}
                      onPress={() => void handleAppleVerify()}
                      loading={oauthLoading === 'apple'}
                      disabled={oauthLoading !== null || isDeleting}
                      accessibilityLabel={t('accountDeletion.oauth.appleA11y')}
                      accessibilityHint={t('accountDeletion.oauth.appleHint')}
                      style={styles.oauthButton}
                    />
                  ) : null}
                </View>
              )}
              {oauthError ? (
                <View
                  style={[
                    styles.errorRow,
                    { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder },
                  ]}
                >
                  <AppIcon name="alert-circle" size={IconSize.sm} color="dangerText" opticalCenter accessible={false} />
                  <Text style={[styles.errorText, { color: colors.dangerText }]}>{oauthError}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* 2FA code — only when two-factor authentication is enabled */}
          {twoFactorEnabled ? (
            <Controller
              control={control}
              name="totpCode"
              render={({ field: { onChange, onBlur, value } }) => (
                <AppInput
                  label={t('accountDeletion.fields.totpLabel')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  keyboardType="number-pad"
                  placeholder="123456"
                  accessibilityLabel={t('accountDeletion.fields.totpA11y')}
                  accessibilityHint={t('accountDeletion.fields.totpHint')}
                  containerStyle={styles.fieldWrap}
                />
              )}
            />
          ) : null}

          {/* Reason (optional) */}
          <View style={styles.fieldWrap}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              {t('accountDeletion.sections.reason')}
            </Text>
            <View style={styles.reasonChips}>
              {REASON_OPTIONS.map((option) => {
                const selected = selectedReason === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => {
                      setSelectedReason((prev) => (prev === option.value ? null : option.value));
                      haptic.selection();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('accountDeletion.reasons.a11y', { reason: t(option.tKey) })}
                    accessibilityState={{ selected }}
                  >
                    <View
                      style={[
                        styles.reasonChip,
                        {
                          backgroundColor: selected ? colors.brand : colors.surface,
                          borderColor: selected ? colors.brand : colors.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.reasonChipText,
                          { color: selected ? colors.textInverse : colors.textPrimary },
                        ]}
                      >
                        {t(option.tKey)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Account label */}
          {username ? (
            <Text style={[styles.accountLabel, { color: colors.textMuted }]}>
              {t('accountDeletion.accountLabel', { username })}
            </Text>
          ) : null}

          {/* Error state */}
          {deleteError ? (
            <View style={[styles.errorRow, { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder }]}>
              <AppIcon name="alert-circle" size={IconSize.sm} color="dangerText" opticalCenter accessible={false} />
              <Text style={[styles.errorText, { color: colors.dangerText }]}>{deleteError}</Text>
            </View>
          ) : null}
        </View>

        {/* ── Actions — destructive separated ── */}
        <View>
          <View style={styles.actionSection}>
            {/* Secondary — keep account */}
            <AppButton
              title={t('accountDeletion.actions.keep')}
              variant="secondary"
              size="lg"
              onPress={() => {
                haptic.light();
                navigation.goBack();
              }}
              disabled={isDeleting}
              hapticFeedback="light"
              accessibilityLabel={t('accountDeletion.actions.keepA11y')}
              style={styles.keepBtn}
            />

            {/* Primary destructive — full width, dominant */}
            <AppButton
              title={t('accountDeletion.actions.delete')}
              variant="danger"
              size="lg"
              onPress={() => void handleSubmit(onSubmit)()}
              disabled={!canSubmit}
              loading={isDeleting}
              hapticFeedback="heavy"
              accessibilityLabel={t('accountDeletion.actions.deleteA11y')}
              accessibilityHint={t('accountDeletion.actions.deleteHint')}
              style={styles.deleteBtn}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    warningHero: {
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard,
      padding: Space.md,
      marginBottom: Space.lg },
    warningHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginBottom: Space.sm },
    warningIcon: {
      width: Control.chrome,
      height: Control.chrome,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    warningHeaderText: {
      flex: 1 },
    warningTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight },
    warningSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xs - 3,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight },
    warningBody: {
      fontSize: TypographyV2.bodyCopy.size,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      letterSpacing: TypographyV2.bodyCopy.letterSpacing },
    sectionLabel: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      marginBottom: Space.sm,
      marginTop: Space.sm },
    consequenceCard: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      overflow: 'hidden',
      marginBottom: Space.lg },
    consequenceRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.md,
      gap: Space.sm },
    consequenceIcon: {
      width: Space.lg,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Space.xs - 3 },
    consequenceText: {
      flex: 1,
      fontSize: TypographyV2.bodyCopy.size,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      letterSpacing: TypographyV2.bodyCopy.letterSpacing },
    fieldWrap: {
      marginBottom: Space.md },
    fieldLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      marginBottom: Space.sm,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    textInput: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.xl,
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.md,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      minHeight: Space.xxl },
    fieldError: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xs,
      letterSpacing: TypographyV2.meta.letterSpacing },
    oauthButtons: {
      gap: Space.sm },
    oauthButton: {
      width: '100%' },
    oauthNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.md },
    oauthNoticeText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    oauthChangeText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    reasonChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm },
    reasonChip: {
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md },
    reasonChipText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    accountLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xs,
      letterSpacing: TypographyV2.meta.letterSpacing },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      marginTop: Space.sm,
      marginBottom: Space.md },
    errorText: {
      flex: 1,
      fontSize: TypographyV2.metaCopy.size,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      letterSpacing: TypographyV2.metaCopy.letterSpacing,
      lineHeight: TypographyV2.metaCopy.lineHeight },
    actionSection: {
      marginTop: Space.lg,
      gap: Space.sm },
    keepBtn: {
      width: '100%' },
    deleteBtn: {
      width: '100%' } });
}
