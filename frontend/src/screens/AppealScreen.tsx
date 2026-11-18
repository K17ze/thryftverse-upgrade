import React, { useMemo, useState, useEffect } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
  Image as RNImage } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { Space, Typography, Radius, Control, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import {
  FlagshipHeader,
  FlagshipScreen,
  FlagshipState } from '../components/flagship';
import {
  fetchDecisionSummary,
  appealDecisionOnApi,
  type DecisionSummary } from '../services/profileApi';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useSupportEvidenceFiles } from '../hooks/support/useSupportEvidenceFiles';
import { SupportEvidenceFileList } from '../components/support/SupportEvidenceFileList';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'Appeal'>;

const DECISION_LABEL_KEYS: Record<string, string> = {
  no_violation: 'decision.noViolation',
  restrict: 'decision.restrict',
  escalate: 'decision.escalate',
  emergency_hold: 'decision.emergencyHold' };

function formatDecisionDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString([], {
      day: 'numeric',
      month: 'short',
      year: 'numeric' });
  } catch {
    return iso;
  }
}

export default function AppealScreen({ navigation, route }: Props) {
  const { show } = useToast();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { decisionId } = route.params ?? {};
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('appeal');

  const [decision, setDecision] = useState<DecisionSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [grounds, setGrounds] = useState('');
  // Typed evidence file list — per-file uploading/uploaded/failed state +
  // server file ids; failed rows retry in place instead of being silently
  // dropped (eBay AfterSalesFileListUploader parity, docs 121 D15).
  const evidence = useSupportEvidenceFiles({ maxFiles: 3, show });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [appealId, setAppealId] = useState<string | null>(null);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);

  // ── Fetch decision summary on mount / retry ──────────────────────────
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const summary = await fetchDecisionSummary(decisionId);
        if (mounted) {
          setDecision(summary);
          setIsLoading(false);
        }
      } catch {
        if (mounted) {
          setLoadError(true);
          setIsLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [decisionId, reloadKey]);

  // In-flight and failed uploads gate the appeal submit — verified URLs
  // only, never a silently dropped file.
  const canSubmit =
    Boolean(decision) &&
    grounds.trim().length >= 10 &&
    !isSubmitting &&
    !evidence.isUploading &&
    !evidence.hasFailedFiles;

  // Offline guard for the pick buttons — the hook owns uploads; the screen
  // owns the connectivity gate the pickers need.
  const handleAddPhotos = () => {
    if (isOffline) {
      show(t('toast.offline'), 'error');
      return;
    }
    void evidence.pickPhotos();
  };

  const handleTakePhoto = () => {
    if (isOffline) {
      show(t('toast.offline'), 'error');
      return;
    }
    void evidence.takePhoto();
  };

  const handleAddDocument = () => {
    if (isOffline) {
      show(t('toast.offline'), 'error');
      return;
    }
    void evidence.pickDocument();
  };

  // ── Submit ────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!canSubmit || !decision) return;
    setIsSubmitting(true);
    try {
      const evidenceParam = evidence.uploadedUrls.length
        ? evidence.uploadedUrls
        : undefined;
      const result = await appealDecisionOnApi(
        decisionId,
        grounds.trim(),
        evidenceParam,
      );
      setAppealId(result.appealId);
      setSubmittedAt(
        new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      );
      setIsSubmitted(true);
    } catch {
      show(t('toast.appealFailed'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── Success state ─────────────────────────────────────────────────────
  if (isSubmitted) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('submitted.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <View style={styles.complete}>
          <AppIcon
            name="checkmark-circle-outline"
            size="xl"
            color="textPrimary"
            decorative
          />
          <Text style={styles.completeTitle}>{t('submitted.title')}</Text>
          {appealId ? (
            <Text style={styles.appealIdText}>{t('submitted.appealId', { appealId })}</Text>
          ) : null}
          <Text style={styles.completeBody}>
            {t('submitted.body')}
          </Text>
          {submittedAt ? (
            <Text style={styles.submittedAtText}>
              {t('submitted.submittedAt', { time: submittedAt })}
            </Text>
          ) : null}
          {evidence.files.length > 0 ? (
            <View style={styles.submittedEvidence}>
              {evidence.files.map((file) => (
                <View key={file.id} style={styles.evidenceTileWrap}>
                  {file.kind === 'document' ? (
                    <View style={styles.submittedDocTile}>
                      <AppIcon name="document-text-outline" size="md" color="textSecondary" decorative />
                      <Text style={styles.submittedDocName} numberOfLines={1}>
                        {file.fileName}
                      </Text>
                    </View>
                  ) : (
                    <RNImage
                      source={{ uri: file.publicUrl ?? file.localUri }}
                      style={styles.evidenceTile}
                      resizeMode="cover"
                    />
                  )}
                  <View style={styles.evidenceStateBadge}>
                    {/* The badge carries the state on its own — no text accompanies it, so the
                        glyph has to say what it means to a screen reader. */}
                    <AppIcon name="checkmark" size="micro" color="textInverse" accessibilityLabel="Evidence uploaded" />
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          {appealId ? (
            <Text style={styles.appealIdNote}>
              {t('submitted.referenceNote')}
            </Text>
          ) : null}
          <AnimatedPressable
            style={styles.doneAction}
            onPress={() => navigation.goBack()}
            activeOpacity={0.78}
            scaleValue={0.98}
            accessibilityRole="button"
            accessibilityLabel={t('submitted.done')}
          >
            <Text style={styles.doneActionText}>{t('submitted.done')}</Text>
          </AnimatedPressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Loading state ─────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('header.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="loading"
          title={t('loading.title')}
          subtitle={t('loading.subtitle')}
        />
      </FlagshipScreen>
    );
  }

  // ── Error state ───────────────────────────────────────────────────────
  if (loadError || !decision) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('header.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="error"
          title={t('error.title')}
          subtitle={t('error.subtitle')}
          actionLabel={t('error.tryAgain')}
          onAction={() => {
            // Actually re-fetch — resetting the flags alone would leave the
            // screen spinning forever (the load effect keys on reloadKey).
            setLoadError(false);
            setIsLoading(true);
            setReloadKey((k) => k + 1);
          }}
          secondaryActionLabel={t('error.goBack')}
          onSecondaryAction={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  // ── Denied state (outside complaint window) ──────────────────────────
  if (!decision.withinComplaintWindow) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('header.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <View style={styles.complete}>
          <AppIcon
            name="time-outline"
            size="xl"
            color="textMuted"
            decorative
          />
          <Text style={styles.completeTitle}>{t('windowClosed.title')}</Text>
          <Text style={styles.completeBody}>
            {t('windowClosed.body', { date: formatDecisionDate(decision.decidedAt) })}
          </Text>
          <AnimatedPressable
            style={styles.secondaryDoneAction}
            onPress={() => navigation.goBack()}
            activeOpacity={0.72}
            scaleValue={0.98}
            accessibilityRole="button"
            accessibilityLabel={t('windowClosed.goBack')}
          >
            <Text style={styles.secondaryDoneText}>{t('windowClosed.goBack')}</Text>
          </AnimatedPressable>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Offline state ─────────────────────────────────────────────────────
  if (isOffline && !isSubmitting) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('header.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="offline"
          title={t('offline.title')}
          subtitle={t('offline.subtitle')}
          actionLabel={t('offline.tryAgain')}
          onAction={() => {
            // Re-trigger a no-op state change to re-render
            setLoadError(false);
          }}
          secondaryActionLabel={t('offline.goBack')}
          onSecondaryAction={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  const decisionLabelKey = DECISION_LABEL_KEYS[decision.decision];
  const decisionLabel = decisionLabelKey
    ? t(decisionLabelKey)
    : decision.decision;

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('header.title')}
          onBack={() => navigation.goBack()}
        />
      }
      stickyFooter={
        <AnimatedPressable
          style={[styles.submitAction, !canSubmit && styles.submitDisabled]}
          onPress={handleSubmit}
          activeOpacity={0.78}
          scaleValue={0.985}
          disabled={!canSubmit}
          accessibilityRole="button"
          accessibilityLabel={t('submit.label')}
          accessibilityState={{ disabled: !canSubmit, busy: isSubmitting }}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <Text style={styles.submitText}>{t('submit.label')}</Text>
          )}
        </AnimatedPressable>
      }
      footerInsetHeight={96}
    >
      {/* ── Decision summary — flat with hairline border, no shadow card ── */}
      <View style={styles.decisionSummary}>
        <View style={styles.decisionSummaryHeader}>
          <View style={styles.decisionIcon}>
            <AppIcon
              decorative
              name="lock-closed-outline"
              size="md"
              color="textPrimary"
            />
          </View>
          <View style={styles.decisionSummaryCopy}>
            <Text style={styles.decisionLabel}>{decisionLabel}</Text>
            <Text style={styles.decisionDate}>
              {formatDecisionDate(decision.decidedAt)}
            </Text>
          </View>
        </View>
        {decision.summary ? (
          <Text style={styles.decisionReason} numberOfLines={3}>
            {decision.summary}
          </Text>
        ) : null}
        {decision.durationKind === 'temporary' && decision.durationUntil ? (
          <Text style={styles.decisionDuration}>
            {t('duration.until', { date: formatDecisionDate(decision.durationUntil) })}
          </Text>
        ) : decision.durationKind === 'permanent' ? (
          <Text style={styles.decisionDuration}>{t('duration.permanent')}</Text>
        ) : null}
      </View>

      {/* ── Grounds — the dominant input ── */}
      <View style={styles.grounds}>
        <Text style={styles.groundsLabel}>
          {t('grounds.label')}
        </Text>
        <TextInput
          style={styles.groundsInput}
          value={grounds}
          onChangeText={setGrounds}
          placeholder={t('grounds.placeholder')}
          placeholderTextColor={colors.textMuted}
          multiline
          maxLength={2000}
          textAlignVertical="top"
          accessibilityLabel={t('accessibility.groundsInput')}
        />
        <Text style={styles.characterCount}>{t('grounds.characterCount', { current: grounds.length, max: 2000 })}</Text>
      </View>

      {/* ── Evidence — typed file list (photos + PDF), per-file retry ── */}
      <View style={styles.evidence}>
        <Text style={styles.evidenceLabel}>{t('evidence.label')}</Text>
        <SupportEvidenceFileList
          files={evidence.files}
          maxFiles={3}
          canAdd={evidence.canAdd}
          onAddPhotos={handleAddPhotos}
          onTakePhoto={handleTakePhoto}
          onAddDocument={handleAddDocument}
          onRetry={evidence.retryFile}
          onRemove={evidence.removeFile}
        />
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Decision summary ──────────────────────────────────────────────
    decisionSummary: {
      paddingVertical: Space.md,
      paddingHorizontal: Space.md,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      borderRadius: Radius.lg,
      backgroundColor: colors.surface },
    decisionSummaryHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    decisionIcon: {
      width: Space.lg + Space.xs,
      height: Space.lg + Space.xs,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt },
    decisionSummaryCopy: {
      flex: 1,
      gap: Space.xxs },
    decisionLabel: {
      color: colors.textPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    decisionDate: {
      color: colors.textMuted,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight },
    decisionReason: {
      marginTop: Space.sm,
      color: colors.textSecondary,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight },
    decisionDuration: {
      marginTop: Space.xs,
      color: colors.textMuted,
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing },

    // ── Grounds textarea ──────────────────────────────────────────────
    grounds: {
      marginTop: Space.lg },
    groundsLabel: {
      marginBottom: Space.xsSm,
      color: colors.textPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    groundsInput: {
      minHeight: Space.xl * 3 + Space.mdLg,
      padding: Space.md,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      borderRadius: Radius.lg,
      color: colors.textPrimary,
      backgroundColor: colors.background,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight },
    characterCount: {
      marginTop: Space.xs,
      color: colors.textMuted,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textAlign: 'right' },

    // ── Evidence filmstrip ────────────────────────────────────────────
    evidence: {
      marginTop: Space.lg },
    evidenceLabel: {
      marginBottom: Space.xsSm,
      color: colors.textPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight },
    evidenceTileWrap: {
      position: 'relative' },
    evidenceTile: {
      width: Space.xxl + Space.xl,
      height: Space.xxl + Space.xl,
      borderRadius: Radius.lg },
    submittedDocTile: {
      width: Space.xxl + Space.xl,
      height: Space.xxl + Space.xl,
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.xs },
    submittedDocName: {
      color: colors.textSecondary,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size - 2,
      textAlign: 'center' },
    evidenceStateBadge: {
      position: 'absolute',
      bottom: Space.xs,
      left: Space.xs,
      width: Space.mdLg,
      height: Space.mdLg,
      borderRadius: Radius.full,
      backgroundColor: colors.success,
      alignItems: 'center',
      justifyContent: 'center' },

    // ── Submit button ─────────────────────────────────────────────────
    submitAction: {
      minHeight: Space.xxl,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.textPrimary },
    submitDisabled: {
      opacity: 0.36 },
    submitText: {
      color: colors.textInverse,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight },

    // ── Success / denied states ───────────────────────────────────────
    complete: {
      alignItems: 'center',
      paddingHorizontal: Space.xl,
      paddingTop: Control.hit * 2 },
    completeTitle: {
      marginTop: Space.md,
      color: colors.textPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      textAlign: 'center' },
    appealIdText: {
      marginTop: Space.xs,
      color: colors.brand,
      fontFamily: Typography.family.bold,
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      textAlign: 'center' },
    appealIdNote: {
      marginTop: Space.xs,
      color: colors.textMuted,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      textAlign: 'center' },
    completeBody: {
      maxWidth: 330,
      marginTop: Space.xs,
      color: colors.textMuted,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      textAlign: 'center' },
    submittedAtText: {
      marginTop: Space.xs,
      color: colors.textMuted,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textAlign: 'center' },
    submittedEvidence: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm,
      marginTop: Space.md,
      justifyContent: 'center' },
    doneAction: {
      minWidth: 150,
      minHeight: Control.row,
      marginTop: Space.lg,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.full,
      backgroundColor: colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center' },
    doneActionText: {
      color: colors.textInverse,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight },
    secondaryDoneAction: {
      minWidth: 140,
      minHeight: Control.row,
      marginTop: Space.lg,
      paddingHorizontal: Space.lg,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    secondaryDoneText: {
      color: colors.textPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight } });
}
