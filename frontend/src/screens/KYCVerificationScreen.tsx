import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Linking,
  AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Control, HitSlop, Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AppInput } from '../components/ui/AppInput';
import { AppButton } from '../components/ui/AppButton';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import {
  createKycSession,
  fetchKycStatus,
  type KycStatus } from '../services/complianceApi';
import { parseApiError } from '../lib/apiClient';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'KYCVerification'>;

// Stripe's identity-data privacy explanation. Linked truthfully from the
// entry surface so the user can read how their verification data is handled
// before agreeing to the handoff.
const STRIPE_PRIVACY_URL = 'https://stripe.com/privacy';

type StatusPhase = 'loading' | 'error' | 'ready';

/**
 * Convert a user-facing `DD/MM/YYYY` date to the ISO `YYYY-MM-DD` form the
 * backend schema requires. Returns `null` when the input is not a valid
 * DD/MM/YYYY date (caller validates the mask first).
 */
function toIsoDate(dob: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dob.trim());
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const day = Number(dd);
  const month = Number(mm);
  const year = Number(yyyy);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (year < 1900 || year > new Date().getFullYear()) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** Mask raw digit input to the friendly `DD/MM/YYYY` display format. */
function formatDob(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  let formatted = digits;
  if (digits.length > 2) formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
  if (digits.length > 4) formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  return formatted;
}

export default function KYCVerificationScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);
  const updateCoOwnCompliance = useStore((state) => state.updateCoOwnCompliance);

  // ── Status fetch state ──
  const [statusPhase, setStatusPhase] = useState<StatusPhase>('loading');
  const [kycStatus, setKycStatus] = useState<KycStatus | null>(null);

  // ── Form state ──
  const [legalName, setLegalName] = useState('');
  const [dob, setDob] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // ── Submission state ──
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [providerUnavailable, setProviderUnavailable] = useState(false);

  // True once we have handed the user off to the provider. While the
  // signed-webhook-backed status is still `not_started`, we show a truthful
  // "Checking your details" state instead of re-rendering the entry form —
  // we never infer success from the redirect alone.
  const handoffStartedRef = useRef(false);

  // ── Status fetch ──
  const loadStatus = useCallback(async () => {
    if (!currentUser?.id) {
      setStatusPhase('ready');
      return;
    }
    setStatusPhase('loading');
    try {
      const res = await fetchKycStatus(currentUser.id);
      setKycStatus(res.kycStatus);
      // Clear the handoff flag once the provider has actually recorded an
      // outcome (anything other than not_started).
      if (res.kycStatus.status !== 'not_started') {
        handoffStartedRef.current = false;
      }
      setStatusPhase('ready');
    } catch {
      setStatusPhase('error');
    }
  }, [currentUser?.id]);

  // Refetch whenever the screen gains focus (e.g. returning from the
  // provider's hosted capture flow in the browser).
  useFocusEffect(
    useCallback(() => {
      loadStatus();
    }, [loadStatus]),
  );

  // Also refetch when the app returns to the foreground — the user may have
  // been switched into the provider's browser/app.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadStatus();
      }
    });
    return () => subscription.remove();
  }, [loadStatus]);

  // ── Validation ──
  const validateForm = useCallback(() => {
    const errs: Record<string, string> = {};
    if (!legalName.trim()) errs.legalName = t('kycScreen.legalNameRequired');
    if (!dob.trim()) {
      errs.dob = t('kycScreen.dobRequired');
    } else if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dob.trim())) {
      errs.dob = t('kycScreen.dobFormat');
    } else if (!toIsoDate(dob)) {
      errs.dob = t('kycScreen.dobInvalid');
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }, [legalName, dob, t]);

  // ── Submit: create provider session and hand off ──
  const handleVerify = useCallback(async () => {
    if (isOffline) {
      haptic.medium();
      show(t('kycScreen.offlineBody'), 'error');
      return;
    }
    if (!validateForm()) {
      haptic.medium();
      return;
    }
    if (!currentUser?.id) {
      show(t('kycScreen.signInError'), 'error');
      return;
    }
    const isoDob = toIsoDate(dob);
    if (!isoDob) {
      setFormErrors((prev) => ({ ...prev, dob: t('kycScreen.dobInvalid') }));
      haptic.medium();
      return;
    }

    haptic.medium();
    setIsSubmitting(true);
    setProviderUnavailable(false);
    try {
      const result = await createKycSession({
        legalName: legalName.trim(),
        dateOfBirth: isoDob,
        countryCode: 'GB' });

      // Mark compliance as not-yet-verified locally (truthful — no instant
      // approval claim).
      updateCoOwnCompliance({ kycVerified: false });

      const url = result.session.verificationUrl;
      if (!url) {
        // Provider returned no hosted capture URL — truthful unavailable
        // state. Never fake a pending review.
        setProviderUnavailable(true);
        haptic.error();
        return;
      }

      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        setProviderUnavailable(true);
        haptic.error();
        return;
      }

      // Record the handoff so the return-to-screen shows "Checking your
      // details" until the webhook-backed status resolves.
      handoffStartedRef.current = true;
      await Linking.openURL(url);
    } catch (err) {
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
      const parsed = parseApiError(err, isNetworkError ? t('kycScreen.offlineBody') : undefined);
      show(parsed.message, 'error');
      haptic.error();
    } finally {
      setIsSubmitting(false);
    }
  }, [isOffline, validateForm, currentUser?.id, legalName, dob, haptic, show, updateCoOwnCompliance, t]);

  const handleBack = useCallback(() => {
    haptic.light();
    navigation.goBack();
  }, [haptic, navigation]);

  const openStripePrivacy = useCallback(() => {
    haptic.light();
    Linking.openURL(STRIPE_PRIVACY_URL).catch(() => {
      show(t('kycScreen.linkError'), 'error');
    });
  }, [haptic, show, t]);

  // ── Render: provider-unavailable error state ──
  if (providerUnavailable) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <FlagshipState
          variant="unavailable"
          title={t('kycScreen.unavailableTitle')}
          subtitle={t('kycScreen.unavailableBody')}
          actionLabel={t('kycScreen.tryAgain')}
          onAction={() => {
            setProviderUnavailable(false);
            haptic.medium();
          }}
          secondaryActionLabel={t('kycScreen.goBack')}
          onSecondaryAction={handleBack}
          style={styles.stateFill}
        />
      </FlagshipScreen>
    );
  }

  // ── Render: offline (no cached status) ──
  if (isOffline && statusPhase !== 'ready') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <FlagshipState
          variant="offline"
          title={t('kycScreen.offlineTitle')}
          subtitle={t('kycScreen.offlineBody')}
          actionLabel={t('kycScreen.tryAgain')}
          onAction={loadStatus}
          style={styles.stateFill}
        />
      </FlagshipScreen>
    );
  }

  // ── Render: status loading ──
  if (statusPhase === 'loading') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <FlagshipState
          variant="loading"
          title={t('kycScreen.checkingDetails')}
          style={styles.stateFill}
        />
      </FlagshipScreen>
    );
  }

  // ── Render: status fetch error ──
  if (statusPhase === 'error') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <FlagshipState
          variant="error"
          title={t('kycScreen.loadErrorTitle')}
          subtitle={t('kycScreen.loadErrorBody')}
          actionLabel={t('kycScreen.retry')}
          onAction={loadStatus}
          secondaryActionLabel={t('kycScreen.goBack')}
          onSecondaryAction={handleBack}
          style={styles.stateFill}
        />
      </FlagshipScreen>
    );
  }

  const status = kycStatus?.status ?? 'not_started';

  // While a handoff is in progress but the webhook hasn't landed yet, show
  // the truthful "checking" state rather than the entry form.
  const awaitingProvider = handoffStartedRef.current && status === 'not_started';

  // ── Render: in-review (pending / in_review) ──
  if (awaitingProvider || status === 'pending') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <View style={styles.stateFill} accessibilityLiveRegion="polite">
          <View style={styles.stateIconWrap} accessible={false}>
            <AppIcon name="hourglass-outline" size="xl" color="warningText" decorative />
          </View>
          <Text style={styles.stateTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('kycScreen.checkingDetails')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.pendingBody')}
          </Text>
          <AppButton
            title={t('kycScreen.viewStatus')}
            variant="secondary"
            size="md"
            onPress={() => navigation.navigate('VerificationStatus')}
            accessibilityLabel={t('kycScreen.viewStatusA11y')}
            hapticFeedback="light"
            style={styles.stateAction}
          />
          <Pressable
            onPress={handleBack}
            hitSlop={HitSlop.around(Control.row)}
            accessibilityRole="button"
            accessibilityLabel={t('kycScreen.goBack')}
          >
            <Text style={styles.stateSecondary}>{t('kycScreen.notNow')}</Text>
          </Pressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Render: verified ──
  if (status === 'verified') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <View style={styles.stateFill} accessibilityLiveRegion="polite">
          <View style={[styles.stateIconWrap, { backgroundColor: colors.successSubtle, borderRadius: Radius.full }]} accessible={false}>
            <AppIcon concept="success" variant="filled" size="xl" color="successText" decorative />
          </View>
          <Text style={styles.stateTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('kycScreen.verifiedTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.verifiedBody')}
          </Text>
          <AppButton
            title={t('kycScreen.viewStatus')}
            variant="secondary"
            size="md"
            onPress={() => navigation.navigate('VerificationStatus')}
            accessibilityLabel={t('kycScreen.viewStatusA11y')}
            hapticFeedback="light"
            style={styles.stateAction}
          />
          <Pressable
            onPress={handleBack}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('kycScreen.goBack')}
          >
            <Text style={styles.stateSecondary}>{t('kycScreen.done')}</Text>
          </Pressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Render: rejected / declined ──
  if (status === 'rejected') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <View style={styles.stateFill} accessibilityLiveRegion="polite">
          <View style={[styles.stateIconWrap, { backgroundColor: colors.dangerSubtle, borderRadius: Radius.full }]} accessible={false}>
            <AppIcon name="closeCircle" size="xl" color="dangerText" decorative />
          </View>
          <Text style={styles.stateTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('kycScreen.rejectedTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.rejectedBody')}
          </Text>
          <AppButton
            title={t('kycScreen.tryAgain')}
            variant="primary"
            size="md"
            onPress={() => {
              haptic.medium();
              setKycStatus((prev) => prev ? { ...prev, status: 'not_started' } : prev);
            }}
            accessibilityLabel={t('kycScreen.rejectedRetryA11y')}
            hapticFeedback="medium"
            style={styles.stateAction}
          />
          <Pressable
            onPress={() => navigation.navigate('VerificationStatus')}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('kycScreen.contactSupportA11y')}
          >
            <Text style={styles.stateSecondary}>{t('kycScreen.contactSupport')}</Text>
          </Pressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Render: expired ──
  if (status === 'expired') {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}>
        <View style={styles.stateFill} accessibilityLiveRegion="polite">
          <View style={[styles.stateIconWrap, { backgroundColor: colors.warningSubtle, borderRadius: Radius.full }]} accessible={false}>
            <AppIcon concept="pending" size="xl" color="warningText" decorative />
          </View>
          <Text style={styles.stateTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('kycScreen.expiredTitle')}</Text>
          <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.expiredBody')}
          </Text>
          <AppButton
            title={t('kycScreen.verifyAgain')}
            variant="primary"
            size="md"
            onPress={() => {
              haptic.medium();
              setKycStatus((prev) => prev ? { ...prev, status: 'not_started' } : prev);
            }}
            accessibilityLabel={t('kycScreen.verifyAgainA11y')}
            hapticFeedback="medium"
            style={styles.stateAction}
          />
          <Pressable
            onPress={handleBack}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('kycScreen.goBack')}
          >
            <Text style={styles.stateSecondary}>{t('kycScreen.notNow')}</Text>
          </Pressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Render: entry form (not_started) ──
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('kycScreen.title')} onBack={handleBack} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Dominant object: the verification entry. One honest explanation,
            the minimal identity inputs the provider needs to seed the
            session, and a single primary action. No step wizard, no capture
            tiles, no review summary. */}
        <Text style={styles.entryBody} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('kycScreen.entryBody')}
        </Text>

        {/* Quiet primer ahead of the hosted capture — what the provider
            contract actually requires, stated by the case row this screen
            creates: required_checks ['document', 'liveness']
            (kycSession.ts) with require_matching_selfie (kycProvider.ts).
            Nothing here invents a requirement the provider config does not
            state — no document types are enumerated because the config
            does not enumerate them. */}
        <View style={styles.prepBlock} testID="kyc-prep-block">
          <Text style={styles.prepTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.prepTitle')}
          </Text>
          <View style={styles.prepRow}>
            <AppIcon concept="document" size="sm" color="textSecondary" decorative />
            <Text style={styles.prepText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('kycScreen.prepDocument')}
            </Text>
          </View>
          <View style={styles.prepRow}>
            <AppIcon concept="scan" size="sm" color="textSecondary" decorative />
            <Text style={styles.prepText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('kycScreen.prepLiveness')}
            </Text>
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <AppInput
            label={t('kyc.fullNameLabel')}
            value={legalName}
            onChangeText={setLegalName}
            placeholder="Jane Doe"
            errorText={formErrors.legalName}
            autoCapitalize="words"
            accessibilityLabel={t('kyc.fullNameA11y')}
          />
          <AppInput
            label={t('kyc.dobLabel')}
            value={dob}
            onChangeText={(v) => {
              setDob(formatDob(v));
              if (formErrors.dob) setFormErrors((prev) => { const next = { ...prev }; delete next.dob; return next; });
            }}
            placeholder="DD/MM/YYYY"
            errorText={formErrors.dob}
            keyboardType="numeric"
            maxLength={10}
            accessibilityLabel={t('kyc.dobA11y')}
            helperText={t('kyc.dobHint')}
          />
        </View>

        {/* Country is fixed for this release; shown as a read-only row so the
            user knows what region the provider is configured for. */}
        <View style={[styles.countryRow, { borderBottomColor: colors.border }]}>
          <Text style={styles.countryLabel}>{t('kycScreen.countryLabel')}</Text>
          <Text style={styles.countryValue}>{t('kycScreen.countryValue')}</Text>
        </View>

        <View style={styles.privacyNote}>
          <Text style={styles.privacyText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('kycScreen.privacyNote')}
          </Text>
          <Pressable
            onPress={openStripePrivacy}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="link"
            accessibilityLabel={t('kycScreen.privacyLinkA11y')}
          >
            <Text style={styles.privacyLink}>{t('kycScreen.privacyLink')}</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Footer: one dominant primary action + a restrained secondary. */}
      <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
        <AppButton
          title={t('kyc.submit')}
          variant="primary"
          size="lg"
          onPress={handleVerify}
          loading={isSubmitting}
          accessibilityLabel={t('kycScreen.submitA11yWithProvider')}
          accessibilityHint={t('kycScreen.submitHint')}
          hapticFeedback="medium"
          style={styles.footerPrimary}
        />
        <Pressable
          onPress={handleBack}
          style={styles.footerSecondary}
          accessibilityRole="button"
          accessibilityLabel={t('kycScreen.notNow')}
        >
          <Text style={styles.footerSecondaryText}>{t('kycScreen.notNow')}</Text>
        </Pressable>
      </View>
    </FlagshipScreen>
  );
}

// ── Styles ──
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Status / state surfaces
    stateFill: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.lg,
      paddingVertical: Space.xl,
      gap: Space.sm },
    stateIconWrap: {
      width: Space.xxl + Space.xl,
      height: Space.xxl + Space.xl,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Space.sm },
    stateTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      color: colors.textPrimary,
      textAlign: 'center' },
    stateBody: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      textAlign: 'center',
      maxWidth: 320 },
    stateAction: {
      marginTop: Space.md,
      minWidth: 240 },
    stateSecondary: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
      marginTop: Space.sm,
      paddingVertical: Space.xs },

    // Entry form
    scroll: {
      flex: 1 },
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
      paddingBottom: ChromeGeometry.screenBottomInset },
    entryTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      color: colors.textPrimary },
    entryBody: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      marginTop: Space.xs },
    // The primer is quiet utility structure: flat rows, hairline-free, one
    // small label. It informs before the fields — it never contains an
    // action, so it carries no surface of its own.
    prepBlock: {
      marginTop: Space.md,
      gap: Space.sm },
    prepTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    prepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    prepText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary },
    fieldGroup: {
      gap: Space.md,
      marginTop: Space.lg },
    countryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: Space.smPlus,
      marginTop: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth },
    countryLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    countryValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    privacyNote: {
      marginTop: Space.lg,
      gap: Space.xs },
    privacyText: {
      fontSize: TypographyV2.metaCopy.size,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      color: colors.textMuted },
    privacyLink: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.brand,
      paddingVertical: Space.xxs },

    // Footer
    footer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.md,
      gap: Space.xs },
    footerPrimary: {
      flex: 0 },
    footerSecondary: {
      alignItems: 'center',
      paddingVertical: Space.xs,
      minHeight: Control.row,
      justifyContent: 'center' },
    footerSecondaryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary } });
}
