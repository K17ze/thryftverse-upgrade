import React, { useMemo, useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Linking } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState, FlagshipFormSection } from '../components/flagship';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { useStore } from '../store/useStore';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { fetchKycStatus, type KycStatus } from '../services/complianceApi';
import { parseApiError } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'VerificationStatus'>;

// Effective verification status — derived from the backend status only.
type EffectiveStatus = 'unverified' | 'in_review' | 'verified' | 'rejected' | 'expired';

interface TimelineStep {
  label: string;
  detail: string;
  status: 'complete' | 'active' | 'pending';
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

export default function VerificationStatusScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('verification');
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();

  const currentUser = useStore((state) => state.currentUser);

  const [backendStatus, setBackendStatus] = useState<KycStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `error` is the LOAD channel: this identity's status read has never
  // succeeded, so nothing of theirs is on screen and the full-screen state is
  // the honest surface. `refreshError` is the REFRESH channel: a last-good
  // status is on screen and a later read failed — it stays, and the failure
  // rides the inline SyncRetryBanner instead of vanishing over one blip.
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // The "has this identity's status ever loaded" ledger. Keyed by identity
  // rather than reset per call because this loader also re-runs when
  // connectivity or language changes — neither is an identity change, and a
  // boolean ledger reset there would route a failed background re-read to the
  // load channel over a status the user can still read. A different identity's
  // data is not last-good data for this one, so the ledger answers "no" the
  // moment currentUser.id changes.
  const hasLoadedForUserIdRef = React.useRef<string | null>(null);

  const loadStatus = useCallback(async (silent = false) => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    if (!silent) setIsLoading(true);
    setError(null);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);
    try {
      const res = await fetchKycStatus(currentUser.id);
      // The read succeeded: this status is now last-good data, so a later
      // failed refetch is a refresh failure over it, not a load failure.
      hasLoadedForUserIdRef.current = currentUser.id;
      setBackendStatus(res.kycStatus);
    } catch (err) {
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
      const parsed = parseApiError(err, isNetworkError ? t('statusScreen.offlineFallback') : undefined);
      // With this identity's status on screen a failed refetch is a REFRESH
      // failure: the retained status stays and the failure rides the inline
      // notice. The full-screen state is reserved for the load channel — a
      // read that never succeeded for this identity, so nothing of theirs is
      // on screen to keep.
      if (hasLoadedForUserIdRef.current === currentUser.id) {
        setRefreshError(parsed.message);
        return;
      }
      setError(parsed.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentUser?.id, isOffline, t]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void loadStatus(true);
  }, [loadStatus]);

  // ── Derive effective status ──
  // §11 truthfulness: KYC status must be backend-authoritative only.
  const emailVerified = currentUser?.emailVerified ?? false;
  const backendVerified = backendStatus?.status === 'verified';
  const backendPending = backendStatus?.status === 'pending';
  const backendRejected = backendStatus?.status === 'rejected';
  const backendExpired = backendStatus?.status === 'expired';

  const effectiveStatus: EffectiveStatus = useMemo(() => {
    if (backendVerified) return 'verified';
    if (backendRejected) return 'rejected';
    if (backendExpired) return 'expired';
    if (backendPending) return 'in_review';
    return 'unverified';
  }, [backendVerified, backendRejected, backendExpired, backendPending]);

  const handleStartVerification = useCallback(() => {
    haptic.light();
    navigation.navigate('Verification');
  }, [navigation, haptic]);

  const handleResubmit = useCallback(() => {
    haptic.medium();
    navigation.navigate('Verification');
  }, [navigation, haptic]);

  // ── Timeline ── derived from backend status fields + email
  const timeline: TimelineStep[] = useMemo(() => {
    const docStatus = backendStatus?.documentStatus ?? 'unsubmitted';
    const livenessStatus = backendStatus?.livenessStatus ?? 'unsubmitted';

    return [
      {
        label: t('statusScreen.timeline.emailLabel'),
        detail: emailVerified ? t('statusScreen.timeline.emailVerified') : t('statusScreen.timeline.emailPending'),
        status: emailVerified ? 'complete' : 'pending',
        icon: emailVerified ? 'checkmark-circle' : 'mail-outline' },
      {
        label: t('statusScreen.timeline.identityLabel'),
        detail:
          effectiveStatus === 'unverified'
            ? t('statusScreen.timeline.identityNotStarted')
            : t('statusScreen.timeline.identitySubmitted'),
        status: effectiveStatus === 'unverified' ? 'pending' : 'complete',
        icon: 'person-outline' },
      {
        label: t('statusScreen.timeline.documentLabel'),
        detail:
          docStatus === 'approved'
            ? t('statusScreen.timeline.documentApproved')
            : docStatus === 'submitted'
            ? t('statusScreen.timeline.documentSubmitted')
            : docStatus === 'rejected'
            ? t('statusScreen.timeline.documentRejected')
            : t('statusScreen.timeline.documentNotSubmitted'),
        status:
          docStatus === 'approved'
            ? 'complete'
            : docStatus === 'submitted'
            ? 'active'
            : docStatus === 'rejected'
            ? 'pending'
            : 'pending',
        icon: 'card-outline' },
      {
        label: t('statusScreen.timeline.livenessLabel'),
        detail:
          livenessStatus === 'passed'
            ? t('statusScreen.timeline.livenessPassed')
            : livenessStatus === 'pending'
            ? t('statusScreen.timeline.livenessPending')
            : livenessStatus === 'failed'
            ? t('statusScreen.timeline.livenessFailed')
            : t('statusScreen.timeline.livenessNotSubmitted'),
        status:
          livenessStatus === 'passed'
            ? 'complete'
            : livenessStatus === 'pending'
            ? 'active'
            : 'pending',
        icon: 'scan-outline' },
      {
        label: t('statusScreen.timeline.finalLabel'),
        detail:
          effectiveStatus === 'verified'
            ? t('statusScreen.timeline.finalApproved')
            : effectiveStatus === 'in_review'
            ? t('statusScreen.timeline.finalInReview')
            : effectiveStatus === 'rejected'
            ? t('statusScreen.timeline.finalDeclined')
            : effectiveStatus === 'expired'
            ? t('statusScreen.timeline.finalExpired')
            : t('statusScreen.timeline.finalAwaiting'),
        status:
          effectiveStatus === 'verified'
            ? 'complete'
            : effectiveStatus === 'in_review'
            ? 'active'
            : 'pending',
        icon: 'checkmark-circle-outline' },
    ];
  }, [backendStatus, emailVerified, effectiveStatus, t]);

  // ── States ──
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('statusScreen.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState variant="loading" title={t('statusScreen.loading')} />
      </FlagshipScreen>
    );
  }

  // Load channel only: loadStatus sets `error` when this identity's status
  // read has never succeeded, so nothing of theirs is on screen and the
  // full-screen state is the honest surface. A failed refresh keeps the
  // status below and rides the inline notice instead — including across an
  // identity change, where the retained status belongs to someone else.
  if (error) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('statusScreen.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant="error"
          title={t('statusScreen.errorTitle')}
          subtitle={error}
          actionLabel={t('status.retry')}
          onAction={() => void loadStatus()}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('statusScreen.title')} onBack={() => navigation.goBack()} />}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.textMuted} />
        }
      >
        {/* ── Status band — the refresh notice ──
            A failed background refresh never replaces the retained status: it
            stays and the inline notice names the failure (loadStatus'
            refreshError channel — the useWalletData split). */}
        {refreshError !== null ? (
          <SyncRetryBanner
            message={refreshError}
            onRetry={() => void loadStatus(true)}
            retryLabel={t('common:buttons.retry')}
            telemetryContext="verification_status_kyc"
            containerStyle={styles.refreshNotice}
          />
        ) : null}

        {/* ── Status hero ── */}
        <StatusHero status={effectiveStatus} />

        {/* ── Status-specific content ── */}
        {effectiveStatus === 'unverified' && (
          <View>
            <FlagshipFormSection
              variant="flat"
              title={t('statusScreen.unverified.sectionTitle')}
              style={styles.section}
            >
              <View style={styles.panelContent}>
                <Text style={[styles.panelBody, { color: colors.textSecondary }]}>
                  {t('statusScreen.unverified.body')}
                </Text>
                <AnimatedPressable
                  style={styles.primaryBtn}
                  onPress={handleStartVerification}
                  hapticFeedback="medium"
                  accessibilityRole="button"
                  accessibilityLabel={t('statusScreen.unverified.ctaA11y')}
                >
                  <Text style={styles.primaryBtnText}>{t('statusScreen.unverified.cta')}</Text>
                </AnimatedPressable>
              </View>
            </FlagshipFormSection>
          </View>
        )}

        {effectiveStatus === 'in_review' && (
          <View>
            <FlagshipFormSection
              variant="flat"
              title={t('statusScreen.inReview.sectionTitle')}
              style={styles.section}
            >
              <View style={styles.panelContent}>
                <ReviewCheckItem icon="document-text-outline" text={t('statusScreen.inReview.checkIdentity')} colors={colors} styles={styles} />
                <ReviewCheckItem icon="scan-outline" text={t('statusScreen.inReview.checkDocument')} colors={colors} styles={styles} />
                <ReviewCheckItem icon="happy-outline" text={t('statusScreen.inReview.checkSelfie')} colors={colors} styles={styles} />
                <ReviewCheckItem icon="lock-closed-outline" text={t('statusScreen.inReview.checkScreening')} colors={colors} styles={styles} />
                <View style={[styles.etaBanner, { backgroundColor: colors.surfaceAlt }]}>
                  <AppIcon concept="pending" size="sm" color="warningText" decorative />
                  <Text style={[styles.etaText, { color: colors.textSecondary }]}>
                    {t('statusScreen.inReview.eta')}
                  </Text>
                </View>
              </View>
            </FlagshipFormSection>
          </View>
        )}

        {effectiveStatus === 'verified' && (
          <View>
            <FlagshipFormSection
              variant="flat"
              title={t('statusScreen.verified.sectionTitle')}
              style={styles.section}
            >
              <View style={styles.panelContent}>
                <BenefitItem icon="checkmark-circle-outline" text={t('statusScreen.verified.benefitBadge')} colors={colors} styles={styles} />
                <BenefitItem icon="trending-up-outline" text={t('statusScreen.verified.benefitVisibility')} colors={colors} styles={styles} />
                <BenefitItem icon="layers-outline" text={t('statusScreen.verified.benefitLimits')} colors={colors} styles={styles} />
                <BenefitItem icon="people-outline" text={t('statusScreen.verified.benefitTrust')} colors={colors} styles={styles} />
              </View>
            </FlagshipFormSection>
          </View>
        )}

        {effectiveStatus === 'expired' && (
          <View>
            <FlagshipFormSection
              variant="flat"
              title={t('statusScreen.expired.sectionTitle')}
              style={styles.section}
            >
              <View style={styles.panelContent}>
                <Text style={[styles.panelBody, { color: colors.textSecondary }]}>
                  {t('statusScreen.expired.body')}
                </Text>
                <AnimatedPressable
                  style={styles.primaryBtn}
                  onPress={handleResubmit}
                  hapticFeedback="medium"
                  accessibilityRole="button"
                  accessibilityLabel={t('statusScreen.expired.ctaA11y')}
                >
                  <Text style={styles.primaryBtnText}>{t('statusScreen.expired.cta')}</Text>
                </AnimatedPressable>
              </View>
            </FlagshipFormSection>
          </View>
        )}

        {effectiveStatus === 'rejected' && (
          <View>
            <FlagshipFormSection
              variant="flat"
              title={t('statusScreen.rejected.sectionTitle')}
              style={styles.section}
            >
              <View style={styles.panelContent}>
                {/* The vendor's own decline reason when the status read carries
                    one (Coinbase KYC_FAILURE_REASON grammar) — the specific
                    reason replaces the generic causes list; absent, the generic
                    copy stands. Never a fabricated reason (§11). */}
                <Text style={[styles.panelBody, { color: colors.textSecondary }]}>
                  {backendStatus?.failureReason?.trim() || t('statusScreen.rejected.body')}
                </Text>
                <AnimatedPressable
                  style={styles.primaryBtn}
                  onPress={handleResubmit}
                  hapticFeedback="medium"
                  accessibilityRole="button"
                  accessibilityLabel={t('statusScreen.rejected.ctaA11y')}
                >
                  <Text style={styles.primaryBtnText}>{t('statusScreen.rejected.cta')}</Text>
                </AnimatedPressable>
              </View>
            </FlagshipFormSection>
          </View>
        )}

        {/* ── Timeline ── */}
        <View>
          <FlagshipFormSection
            variant="flat"
            title={t('statusScreen.timeline.sectionTitle')}
            style={styles.section}
          >
            <View style={styles.timelineList}>
              {timeline.map((step, i) => (
                <TimelineRow
                  key={step.label}
                  step={step}
                  isLast={i === timeline.length - 1}
                  colors={colors}
                  styles={styles}
                />
              ))}
            </View>
          </FlagshipFormSection>
        </View>

        {/* ── Trust & privacy note ── */}
        <SettingsInfoBanner
          icon="lock-closed-outline"
          text={t('statusScreen.trustNote')}
        />

        <Pressable
          style={styles.footerLink}
          onPress={() => Linking.openURL('https://thryftverse.com/verification')}
          accessibilityRole="link"
          accessibilityLabel={t('statusScreen.guideLinkA11y')}
        >
          <Text style={[styles.footerLinkText, { color: colors.brand }]}>
            {t('statusScreen.guideLink')}
          </Text>
        </Pressable>
      </ScrollView>
    </FlagshipScreen>
  );
}

// ── Status hero ──
// Flat, prominent status block — no card, no circle. The icon colour + bold
// subtitle-size title carry the visual hierarchy (per AGENTS.md flat canvas).
function StatusHero({ status }: { status: EffectiveStatus }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const config = STATUS_HERO_CONFIG[status];
  const accentColor =
    config.accent === 'success'
      ? colors.successText
      : config.accent === 'warning'
      ? colors.warningText
      : config.accent === 'danger'
      ? colors.dangerText
      : colors.brand;

  return (
    <View style={styles.statusHero}>
      <AppIcon
        name={config.icon}
        size="hero"
        color={accentColor}
        style={styles.statusHeroIcon}
        decorative
      />
      <View style={styles.statusHeroBody}>
        <Text style={[styles.statusHeroTitle, { color: colors.textPrimary }]}>
          {t(config.titleKey)}
        </Text>
        <Text style={[styles.statusHeroSubtitle, { color: colors.textSecondary }]}>
          {t(config.subtitleKey)}
        </Text>
      </View>
    </View>
  );
}

const STATUS_HERO_CONFIG: Record<
  EffectiveStatus,
  { titleKey: string; subtitleKey: string; icon: React.ComponentProps<typeof Ionicons>['name']; accent: 'brand' | 'success' | 'warning' | 'danger' }
> = {
  unverified: {
    titleKey: 'statusScreen.hero.unverified.title',
    subtitleKey: 'statusScreen.hero.unverified.subtitle',
    icon: 'alert-circle-outline',
    accent: 'brand' },
  in_review: {
    titleKey: 'statusScreen.hero.inReview.title',
    subtitleKey: 'statusScreen.hero.inReview.subtitle',
    icon: 'hourglass-outline',
    accent: 'warning' },
  verified: {
    titleKey: 'statusScreen.hero.verified.title',
    subtitleKey: 'statusScreen.hero.verified.subtitle',
    icon: 'checkmark-circle',
    accent: 'success' },
  rejected: {
    titleKey: 'statusScreen.hero.rejected.title',
    subtitleKey: 'statusScreen.hero.rejected.subtitle',
    icon: 'close-circle-outline',
    accent: 'danger' },
  expired: {
    titleKey: 'statusScreen.hero.expired.title',
    subtitleKey: 'statusScreen.hero.expired.subtitle',
    icon: 'time-outline',
    accent: 'warning' } };

// ── Sub-components ──
function ReviewCheckItem({
  icon,
  text,
  colors,
  styles }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  text: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.checkRow}>
      <AppIcon name={icon} size="compact" color="textMuted" decorative />
      <Text style={[styles.checkText, { color: colors.textSecondary }]}>{text}</Text>
    </View>
  );
}

function BenefitItem({
  icon,
  text,
  colors,
  styles }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  text: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.checkRow}>
      <AppIcon name={icon} size="compact" color="successText" decorative />
      <Text style={[styles.checkText, { color: colors.textPrimary }]}>{text}</Text>
    </View>
  );
}

function TimelineRow({
  step,
  isLast,
  colors,
  styles }: {
  step: TimelineStep;
  isLast: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const color =
    step.status === 'complete'
      ? colors.successText
      : step.status === 'active'
      ? colors.warningText
      : colors.textMuted;

  return (
    <View style={[styles.timelineRow, isLast && styles.timelineRowLast]}>
      <View style={styles.timelineMarkerCol}>
        <View style={[styles.timelineDot, { borderColor: color }]}>
          <AppIcon name={step.icon} size="xs" color={color} decorative />
        </View>
        {!isLast && <View style={[styles.timelineConnector, { backgroundColor: colors.borderSubtle }]} />}
      </View>
      <View style={styles.timelineBody}>
        <Text style={[styles.timelineLabel, { color: colors.textPrimary }]}>{step.label}</Text>
        <Text style={[styles.timelineDetail, { color }]}>{step.detail}</Text>
      </View>
    </View>
  );
}

// ── Styles ──
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    // Inline refresh notice (SellerVerificationScreen's status-band geometry):
    // the scroll content's horizontal padding already insets it; the margin
    // seats it above the hero.
    refreshNotice: {
      marginBottom: Space.md },
    statusHero: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.lg },
    statusHeroIcon: {
      marginBottom: 0 },
    statusHeroBody: {
      flex: 1 },
    statusHeroTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      marginBottom: Space.xxs },
    statusHeroSubtitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    section: {
      marginBottom: Space.md },
    panelContent: {
      gap: Space.sm },
    panelBody: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xxs },
    checkText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight },
    etaBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.md,
      marginTop: Space.xs },
    etaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    primaryBtn: {
      height: Control.row + 2,
      borderRadius: Radius.md,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Space.xs },
    primaryBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textInverse },
    timelineList: {
      paddingVertical: Space.xs },
    timelineRow: {
      flexDirection: 'row',
      gap: Space.sm,
      minHeight: Control.row },
    timelineRowLast: {
      minHeight: 0 },
    timelineMarkerCol: {
      width: Space.xl - Space.xs,
      alignItems: 'center' },
    timelineDot: {
      width: Space.xl - Space.xs,
      height: Space.xl - Space.xs,
      borderRadius: Radius.xl,
      borderWidth: Stroke.standard + Stroke.hairline,
      alignItems: 'center',
      justifyContent: 'center' },
    timelineConnector: {
      width: StyleSheet.hairlineWidth,
      flex: 1,
      minHeight: Space.mdLg,
      marginTop: Space.xxs },
    timelineBody: {
      flex: 1,
      paddingBottom: Space.sm },
    timelineLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      marginBottom: Space.xs / 4 },
    timelineDetail: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    footerLink: {
      alignItems: 'center',
      paddingVertical: Space.sm },
    footerLinkText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily } });
}
