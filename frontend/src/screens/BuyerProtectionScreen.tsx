/**
 * BuyerProtectionScreen — shows buyer protection status for an order.
 *
 * Composed benefit-first (Coinbase Account Protection grammar): the dominant
 * object is the coverage state — what the buyer has, what it covers, until
 * when — stated from the order's real facts (fee paid, coverage ceiling,
 * claim window). The settings rows (claims history) are demoted below, and
 * the policy statement is server-stated: the published `buyer_protection`
 * policy row (GET /policies/buyer_protection, seeded by migration 405) says
 * what coverage means. Fail-closed throughout (charter §37.5): no fee, no
 * coverage claim; no published policy row, no policy block — the surface
 * degrades honestly instead of asserting a generic benefit.
 *
 * Allows initiating a new protection claim with reason + description + optional
 * photo evidence. The claim API has always accepted evidenceUrls; the form now
 * collects them with the same optional-attachment posture as the order-support
 * claim flow — photos strengthen a protection claim but never block it.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Numeric, FontFamily } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { haptics } from '../utils/haptics';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { BuyerProtectionSkeleton } from '../components/skeletons/BuyerProtectionSkeleton';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import {
  fetchBuyerProtection,
  createBuyerProtectionClaim,
  fetchPolicyDocument,
  type BuyerProtectionInfo,
  type PolicyDocument } from '../services/commerceApi';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { formatFullDate } from '../utils/dateFormat';
import { SupportEvidenceFileList } from '../components/support/SupportEvidenceFileList';
import { useSupportEvidenceFiles } from '../hooks/support/useSupportEvidenceFiles';

type Props = NativeStackScreenProps<RootStackParamList, 'BuyerProtection'>;

// The protection window's end date and a claim's date are read through utils/dateFormat.ts. Both screens
// in this support area had the same private copy of the format with 'en-GB' typed into it.

// Claim rows are support tickets — the only statuses the backend emits.
// Anything unknown renders as the raw status token, never a wrong label.
const CLAIM_STATE_KEYS: Record<string, string> = {
  open: 'state.open',
  resolved: 'state.resolved',
  closed: 'state.closed' };

// A protection claim takes the same attachment budget as an order-support
// claim. Evidence is optional and never blocks the claim — the same posture
// eBay's aftersales takes (PhotoModule.getMinimumPhotosRequired is nullable).
const BUYER_PROTECTION_EVIDENCE_SLOTS = 3;

export default function BuyerProtectionScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const { show } = useToast();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { currencyCode, formatFromFiat } = useFormattedPrice();

  const formatGbp = React.useCallback(
    (minor: number) => formatFromFiat(minor / 100, 'GBP'),
    [formatFromFiat, currencyCode]
  );
  const { orderId } = route.params;

  const [protection, setProtection] = React.useState<BuyerProtectionInfo | null>(null);
  // The published buyer_protection policy — the server-stated statement of
  // what coverage means. Null when no published row exists (fail-closed) or
  // the fetch failed; the policy block then renders nothing, never a
  // hardcoded benefit claim.
  const [policy, setPolicy] = React.useState<PolicyDocument | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Claim form state
  const [showClaimForm, setShowClaimForm] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: t('buyerProtection.submitConfirm'), cancelLabel: t('buyerProtection.cancel'), onConfirm: () => {}, variant: 'default' });

  // Optional photo evidence for the claim. Uploaded URLs are projected into
  // createBuyerProtectionClaim; the submit control stays gated while a row is
  // still in flight so a claim is never filed short of an attachment mid-upload.
  const evidence = useSupportEvidenceFiles({
    maxFiles: BUYER_PROTECTION_EVIDENCE_SLOTS,
    show,
    haptic: { light: () => haptics.tap() },
  });

  const loadProtection = React.useCallback(async () => {
    try {
      setError(null);
      // The protection facts and the published policy load together. The
      // policy is fail-closed and never fails the screen: a missing row or a
      // failed fetch resolves to null and hides the policy block — the
      // order's own protection facts must never be held hostage to the
      // policy document.
      const [data, policyDoc] = await Promise.all([
        fetchBuyerProtection(orderId),
        fetchPolicyDocument('buyer_protection').catch(() => null),
      ]);
      setProtection(data);
      setPolicy(policyDoc);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('buyerProtection.loadError'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [orderId, t]);

  React.useEffect(() => {
    void loadProtection();
  }, [loadProtection]);

  const handleRefresh = () => {
    haptics.tap();
    setRefreshing(true);
    void loadProtection();
  };

  const handleSubmitClaim = async () => {
    if (reason.trim().length < 2) {
      show(t('buyerProtection.reasonError'), 'error');
      return;
    }
    if (description.trim().length < 10) {
      show(t('buyerProtection.descError'), 'error');
      return;
    }

    setConfirmSheet({
      visible: true,
      title: t('buyerProtection.submitTitle'),
      message: t('buyerProtection.submitBody'),
      confirmLabel: t('buyerProtection.submitConfirm'),
      cancelLabel: t('buyerProtection.cancel'),
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const claim = await createBuyerProtectionClaim(orderId, {
            reason: reason.trim(),
            description: description.trim(),
            evidenceUrls: evidence.uploadedUrls });
          haptics.success();
          show(t('buyerProtection.submittedToast'), 'success');
          setShowClaimForm(false);
          setReason('');
          setDescription('');
          // The server assigned a ticket — land the user on its detail
          // receipt so the claim isn't a dead-end toast.
          void loadProtection();
          navigation.navigate('SupportTicketDetail', { ticketId: claim.ticketId });
        } catch (err) {
          show(err instanceof Error ? err.message : t('buyerProtection.submitError'), 'error');
        } finally {
          setSubmitting(false);
        }
      },
      variant: 'default' });
  };

  if (loading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('header.buyerProtection')} onBack={() => navigation.goBack()} />}>
        <BuyerProtectionSkeleton />
      </FlagshipScreen>
    );
  }

  if (error && !protection) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('header.buyerProtection')} onBack={() => navigation.goBack()} />}>
        <View style={styles.errorContainer}>
          <AppIcon name="alert-circle-outline" size="hero" color="dangerText" decorative />
          <Text style={styles.errorTitle}>{t('buyerProtection.errorTitle')}</Text>
          <Text style={styles.errorBody}>{error}</Text>
          <AppButton
            title={t('buyerProtection.retry')}
            onPress={() => { haptics.tap(); setLoading(true); void loadProtection(); }}
            variant="primary"
            size="md"
            style={{ marginTop: Space.md }}
          />
        </View>
      </FlagshipScreen>
    );
  }

  const isCovered = protection?.status === 'covered';

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('header.buyerProtection')} onBack={() => navigation.goBack()} />}>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.textSecondary} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Dominant object: the coverage state. One authored panel — what the
            buyer has and what it means, stated from the order's real facts:
            the fee actually paid, the coverage ceiling (min of order total,
            the £500 cap), and the claim window. Fail-closed: status
            'not_covered' renders the honest negative — no coverage figure,
            no window, no benefit claim. */}
        <View style={styles.coveragePanel} testID="protection-coverage-panel">
          <View style={styles.coverageHead}>
            <AppIcon concept="shield" size="lg" color={isCovered ? 'successText' : 'textMuted'} decorative />
            <View style={styles.coverageHeadText}>
              <Text style={styles.coverageTitle}>
                {isCovered ? t('buyerProtection.protected') : t('buyerProtection.notCoveredTitle')}
              </Text>
              {isCovered ? (
                <>
                  <Text style={styles.coverageFigure}>
                    {formatGbp(protection!.coverageAmountGbpMinor)}
                  </Text>
                  <Text style={styles.coverageMeta}>
                    {t('buyerProtection.coveredUntil', { date: formatFullDate(protection!.eligibleUntil) })}
                  </Text>
                </>
              ) : (
                <Text style={styles.coverageMeta}>{t('buyerProtection.noFeePaid')}</Text>
              )}
            </View>
          </View>
          {isCovered && (
            <View style={styles.feeRow}>
              <Text style={styles.feeLabel}>{t('buyerProtection.feePaid')}</Text>
              <Text style={styles.feeValue}>{formatGbp(protection!.feeGbpMinor)}</Text>
            </View>
          )}
        </View>

        {/* Server-stated policy — the published buyer_protection row says what
            coverage means and how a claim is reviewed. Fail-closed: no
            published row, no block; the screen never substitutes a
            hardcoded benefit statement for the policy. */}
        {isCovered && policy && (
          <Text style={styles.policySummary} testID="protection-policy-summary">
            {policy.summary}
          </Text>
        )}

        {/* Claim path — the real action, before the reference history. */}
        {isCovered && (
          <>
            {!showClaimForm ? (
              <AppButton
                title={t('buyerProtection.fileClaim')}
                onPress={() => { haptics.tap(); setShowClaimForm(true); }}
                variant="primary"
                size="lg"
                icon={<AppIcon name="checkmark-circle-outline" size="sm" color="textInverse" decorative />}
                style={{ marginHorizontal: Space.md, marginTop: Space.md }}
              />
            ) : (
              <View style={styles.claimForm}>
                <Text style={styles.sectionTitle}>{t('buyerProtection.formTitle')}</Text>

                <Text style={styles.inputLabel}>{t('buyerProtection.reasonLabel')}</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.textPrimary }]}
                  value={reason}
                  onChangeText={setReason}
                  placeholder={t('buyerProtection.reasonPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  maxLength={120}
                  accessibilityLabel={t('buyerProtection.reasonA11y')}
                  accessibilityHint={t('buyerProtection.reasonHint')}
                />

                <Text style={styles.inputLabel}>{t('buyerProtection.descLabel')}</Text>
                <TextInput
                  style={[styles.input, styles.textArea, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.textPrimary }]}
                  value={description}
                  onChangeText={setDescription}
                  placeholder={t('buyerProtection.descPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                  numberOfLines={4}
                  maxLength={2000}
                  textAlignVertical="top"
                  accessibilityLabel={t('buyerProtection.descA11y')}
                  accessibilityHint={t('buyerProtection.descHint')}
                />

                {/* Optional evidence — shared attachment budget + copy with the
                    order-support claim flow; SupportEvidenceFileList owns its own
                    supportMedia upload/error strings. Camera capture is offered
                    because a protection claim is usually about physical condition. */}
                <Text style={styles.inputLabel}>{t('orderSupport.evidence')}</Text>
                <Text style={styles.evidenceHint}>{t('orderSupport.evidenceHintPhotos')}</Text>
                <SupportEvidenceFileList
                  files={evidence.files}
                  maxFiles={BUYER_PROTECTION_EVIDENCE_SLOTS}
                  canAdd={evidence.canAdd}
                  disabled={submitting}
                  onAddPhotos={evidence.pickPhotos}
                  onTakePhoto={evidence.takePhoto}
                  onAddDocument={evidence.pickDocument}
                  onRetry={evidence.retryFile}
                  onRemove={evidence.removeFile}
                />

                <View style={styles.claimFormActions}>
                  <AppButton
                    title={t('buyerProtection.cancel')}
                    onPress={() => { haptics.tap(); setShowClaimForm(false); }}
                    variant="secondary"
                    size="md"
                    style={{ flex: 1, marginRight: Space.sm }}
                  />
                  <AppButton
                    title={submitting ? t('buyerProtection.submitting') : t('buyerProtection.submitClaim')}
                    onPress={handleSubmitClaim}
                    variant="primary"
                    size="md"
                    disabled={submitting || evidence.isUploading}
                    loading={submitting}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            )}
          </>
        )}

        {/* Claims history — demoted below the benefit surface. Each row is a
            real ticket; unknown statuses render verbatim, never a wrong label. */}
        {protection && protection.claims.length > 0 && (
            <SettingsSection title={t('buyerProtection.claimsHistory')}>
              {protection.claims.map((claim, idx) => {
                const claimStatusKey = CLAIM_STATE_KEYS[claim.status];
                const claimStatusLabel = claimStatusKey ? t(claimStatusKey) : claim.status.replace(/_/g, ' ');
                return (
                <SettingsRow
                  key={claim.ticketId}
                  title={claim.topicLabel}
                  subtitle={t('buyerProtection.updatedOn', { date: formatFullDate(claim.createdAt) })}
                  value={claimStatusLabel}
                  icon={claim.status === 'open' ? 'hourglass-outline' : claim.status === 'resolved' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                  iconColor={claim.status === 'open' ? colors.warningText : claim.status === 'resolved' ? colors.successText : colors.textMuted}
                  isFirst={idx === 0}
                  isLast={idx === protection.claims.length - 1}
                  // Each row is a real ticket — deep-link to its detail.
                  onPress={() => navigation.navigate('SupportTicketDetail', { ticketId: claim.ticketId })}
                  accessibilityLabel={t('buyerProtection.claimA11y', { topic: claim.topicLabel, status: claimStatusLabel })}
                />
                );
              })}
            </SettingsSection>
        )}

        <View style={{ height: 40 }} />
      </KeyboardAwareScrollView>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={confirmSheet.onConfirm}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingBottom: Space.xxl },
    // The one dominant non-media panel above the fold: the coverage state.
    // A persistent fill is earned here — it is the status surface the whole
    // screen exists to state (AGENTS.md §4: containment for status).
    coveragePanel: {
      marginHorizontal: Space.md,
      marginTop: Space.md,
      padding: Space.md,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceAlt,
      gap: Space.md },
    coverageHead: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.smMd },
    coverageHeadText: {
      flex: 1,
      gap: Space.xxs },
    coverageTitle: {
      fontSize: TypographyV2.itemTitle.size,
      lineHeight: TypographyV2.itemTitle.lineHeight,
      fontFamily: TypographyV2.itemTitle.fontFamily,
      color: colors.textPrimary },
    // The coverage figure is the panel's dominant fact — the money band's
    // list rung, tabular (one numeric grammar, per the design tokens).
    coverageFigure: {
      ...Numeric.priceList,
      fontFamily: FontFamily.bold,
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      color: colors.textPrimary },
    coverageMeta: {
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      color: colors.textSecondary },
    feeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.md },
    feeLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    feeValue: {
      ...Numeric.numericMeta,
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.numericMeta.size,
      lineHeight: TypographyV2.numericMeta.lineHeight,
      color: colors.textPrimary },
    // Server-stated policy prose — the disclosure role is the quietest rung
    // on the surface by design (legal text must not shout).
    policySummary: {
      marginHorizontal: Space.md,
      marginTop: Space.md,
      fontSize: TypographyV2.disclosure.size,
      lineHeight: TypographyV2.disclosure.lineHeight,
      fontFamily: TypographyV2.disclosure.fontFamily,
      color: colors.textMuted },
    errorContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.xl },
    errorTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.md },
    errorBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: Space.xs },
    sectionTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      marginBottom: Space.sm },
    claimForm: {
      padding: Space.md,
      marginHorizontal: Space.md,
      marginTop: Space.md },
    inputLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      marginTop: Space.sm,
      marginBottom: Space.xs },
    evidenceHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.meta.lineHeight,
      marginBottom: Space.sm },
    input: {
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    textArea: {
      minHeight: Space.xxl * 2 + Space.xs,
      paddingTop: Space.sm },
    claimFormActions: {
      flexDirection: 'row',
      marginTop: Space.md } });
}
