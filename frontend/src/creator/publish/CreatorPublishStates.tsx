import React, { useMemo, useEffect } from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../components/common/AppIcon';
import Reanimated, { useSharedValue, useAnimatedStyle, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { Space } from '../../theme/designTokens';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Motion } from '../../theme/motionTokens';
import { createPublishStyles as createStyles } from './CreatorPublishStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../components/AnimatedPressable';

function humanizePublishError(error: string, fallback: string): string {
  if (!error || /\b[45]\d{2}\b/.test(error) || /error[: ]|exception|abort|failed to fetch|network request failed/i.test(error)) {
    return fallback;
  }
  return error;
}
interface SharingStateViewProps {
  colors: ThemeColors;
  stage: 'uploading' | 'processing' | 'publishing';
  progressAnimatedStyle: ReturnType<typeof useAnimatedStyle>;
  progressWidth: SharedValue<number>;
  onCancel?: () => void;
  /** True when uploads are in the server-confirmation phase (bytes done, awaiting DB row + moderation). */
  isConfirming?: boolean;
  /** True when an upload has stalled (no progress for an extended period). */
  isStalled?: boolean;
  /** True when the queue is parked because there is no usable connection. */
  isOffline?: boolean;
  /** Rolling ETA in seconds — shown only while a real rate is known. */
  etaSeconds?: number;
}

export function SharingStateView({
  colors,
  stage,
  progressAnimatedStyle,
  progressWidth,
  onCancel,
  isConfirming,
  isStalled,
  isOffline,
  etaSeconds }: SharingStateViewProps) {
  const { t } = useAppTranslation('creator');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const showCancel = stage === 'uploading' && !!onCancel;
  const pct = Math.min(100, Math.max(0, Math.round(progressWidth.value * 100)));

  // Truthful phase label — distinguishes "bytes transferring" from
  // "server confirming" from "stalled". Never shows 100% until the
  // server has confirmed the DB row + moderation (AGENTS.md §11).
  const phaseLabel = useMemo(() => {
    if (stage !== 'uploading') return t('publish.sharing');
    // Parked queue (no route or captive portal) takes precedence over a
    // stall — the bytes aren't moving because nothing can leave the device.
    if (isOffline) return t('publish.waitingForConnection');
    if (isStalled) return t('publish.takingLonger');
    if (isConfirming) return t('publish.confirming');
    return t('publish.uploadingPct', { pct });
  }, [stage, isOffline, isStalled, isConfirming, pct, t]);

  // Time-remaining sublabel — only while a measured rate exists, so it
  // never appears fabricated during confirmation or stalls.
  const etaLabel = useMemo(() => {
    if (stage !== 'uploading' || isOffline || isStalled || isConfirming || etaSeconds === undefined) return null;
    if (etaSeconds < 5) return t('publish.etaFewSeconds');
    if (etaSeconds < 60) return t('publish.etaSeconds', { seconds: etaSeconds });
    return t('publish.etaMinutes', { minutes: Math.ceil(etaSeconds / 60) });
  }, [stage, isOffline, isStalled, isConfirming, etaSeconds, t]);

  return (
    <View style={localStyles.progressState}>
      <View
        style={localStyles.progressBarTrack}
        accessibilityRole="progressbar"
        accessibilityLabel={t('publish.sharing')}
        accessibilityValue={{ min: 0, max: 100, now: pct }}
      >
        <Reanimated.View style={[localStyles.progressBarFill, progressAnimatedStyle]} />
      </View>
      {/* Phase transitions (bytes → confirming → stalled) are the whole
          point of this surface — announce them, don't leave a screen
          reader on a static "Uploading" label. */}
      <Text
        style={localStyles.progressLabel}
        accessibilityLiveRegion="polite"
      >
        {phaseLabel}
      </Text>
      {etaLabel && (
        <Text style={localStyles.progressSubLabel}>
          {etaLabel}
        </Text>
      )}
      {showCancel && (
        <AnimatedPressable
          onPress={onCancel}
          style={localStyles.cancelUploadBtn}
          accessibilityLabel={t('publish.cancelUpload')}
          accessibilityHint={t('publish.cancelUploadHint')}
          accessibilityRole="button"
          
        >
          <Text style={localStyles.cancelUploadText}>{t('common:buttons.cancel')}</Text>
        </AnimatedPressable>
      )}
    </View>
  );
}

// ── Error State View with spring entrance and retry ────────────────
// The actions offered are the FSM's own verdict (`canRetry` /
// `canSaveDraft` on the error state), never a fixed pair: a draft-save
// failure offers neither publish-retry nor another doomed save — it
// offers the way back to review. Rendering both buttons unconditionally
// would offer a "Retry publishing" that re-runs the wrong pipeline and
// a "Save as draft" that just failed.
interface ErrorStateViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  errorMessage: string;
  canRetry: boolean;
  canSaveDraft: boolean;
  onRetry: () => void;
  onSaveDraft: () => void;
  /** Returns to the review step — the recovery when neither retry nor
   *  save-draft is a meaningful action for this failure. */
  onBack: () => void;
}

export function ErrorStateView({
  colors,
  reduceMotion,
  errorMessage,
  canRetry,
  canSaveDraft,
  onRetry,
  onSaveDraft,
  onBack }: ErrorStateViewProps) {
  const { t } = useAppTranslation('creator');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 1;
    } else {
      opacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
    }
  }, [reduceMotion, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value }));

  return (
    <Reanimated.View
      style={[localStyles.centerState, animatedStyle]}
      accessibilityLiveRegion="polite"
    >
      <AppIcon name="alert" size="lg" color="dangerText" decorative />
      <Text style={localStyles.errorTitle}>{t('publish.errorTitle')}</Text>
      <Text style={localStyles.errorDetail}>{humanizePublishError(errorMessage, t('publish.genericError'))}</Text>
      {canRetry && (
        <AnimatedPressable
          onPress={onRetry}
          style={localStyles.retryBtn}
          accessibilityLabel={t('publish.retryPublish')}
          accessibilityHint={t('publish.retryPublishHint')}
          scaleValue={0.95}
        >
          <Text style={localStyles.retryBtnText}>{t('common:buttons.retry')}</Text>
        </AnimatedPressable>
      )}
      {canSaveDraft && (
        <AnimatedPressable
          onPress={onSaveDraft}
          style={localStyles.saveDraftLink}
          accessibilityLabel={t('publish.saveAsDraft')}
          accessibilityHint={t('publish.saveAsDraftHint')}
          accessibilityRole="button"
        >
          <Text style={localStyles.saveDraftLinkText}>{t('publish.saveAsDraft')}</Text>
        </AnimatedPressable>
      )}
      {!canRetry && !canSaveDraft && (
        <AnimatedPressable
          onPress={onBack}
          style={localStyles.saveDraftLink}
          accessibilityLabel={t('publish.backToReview')}
          accessibilityHint={t('publish.backToReviewHint')}
          accessibilityRole="button"
        >
          <Text style={localStyles.saveDraftLinkText}>{t('common:navigation.back')}</Text>
        </AnimatedPressable>
      )}
    </Reanimated.View>
  );
}

// ── Success state — minimal and confident ──────────────────────────
// A checkmark inside a 72pt success-tinted circle with a spring scale
// entrance, "Shared" in 17pt semibold, and one full-width "Done" button.
interface SuccessViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  onDone: () => void;
  onView?: () => void;
  /** Opens the system share sheet for the published post (share-out). */
  onShare?: () => void;
}

export function SuccessView({
  colors,
  reduceMotion,
  onDone,
  onView,
  onShare }: SuccessViewProps) {
  const { t } = useAppTranslation('creator');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const contentOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const iconScale = useSharedValue(reduceMotion ? 1 : 0.7);

  useEffect(() => {
    contentOpacity.value = reduceMotion
      ? 1
      : withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
    iconScale.value = reduceMotion
      ? 1
      : withSpring(1, Motion.spring.settle);
  }, [reduceMotion, contentOpacity, iconScale]);

  const contentStyle = useAnimatedStyle(() => ({ opacity: contentOpacity.value }));
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: iconScale.value }] }));

  return (
    <Reanimated.View
      style={[localStyles.centerState, contentStyle]}
      accessibilityLiveRegion="polite"
    >
      <Reanimated.View style={[localStyles.successCircle, iconStyle]}>
        <AppIcon concept="check" size="xl" color="successText" decorative />
      </Reanimated.View>
      <Text style={localStyles.successTitle}>{t('publish.sharedTitle')}</Text>
      <AnimatedPressable
        onPress={onDone}
        style={localStyles.doneBtn}
        accessibilityLabel={t('common:buttons.done')}
        accessibilityHint={t('publish.doneHint')}
        scaleValue={0.97}
        
      >
        <Text style={localStyles.doneBtnText}>{t('common:buttons.done')}</Text>
      </AnimatedPressable>
      <View style={localStyles.successLinks}>
        {onView && (
          <AnimatedPressable
            onPress={onView}
            style={localStyles.viewLink}
            accessibilityRole="button"
            accessibilityLabel={t('publish.viewPost')}
            accessibilityHint={t('publish.viewPostHint')}
            
          >
            <Text style={localStyles.viewLinkText}>{t('publish.view')}</Text>
          </AnimatedPressable>
        )}
        {onShare && (
          <AnimatedPressable
            onPress={onShare}
            style={localStyles.viewLink}
            accessibilityRole="button"
            accessibilityLabel={t('publish.sharePost')}
            accessibilityHint={t('publish.sharePostHint')}
            
          >
            <Text style={localStyles.viewLinkText}>{t('common:buttons.share')}</Text>
          </AnimatedPressable>
        )}
      </View>
    </Reanimated.View>
  );
}

interface UnknownOutcomeViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  detail: string;
  isChecking: boolean;
  onCheck: () => void;
  onRetryOriginal?: () => void;
  /** Label for the check button (e.g. "Check publication" or "Check schedule"). */
  checkLabel?: string;
}

export function UnknownOutcomeView({
  colors,
  reduceMotion,
  detail,
  isChecking,
  onCheck,
  onRetryOriginal,
  checkLabel }: UnknownOutcomeViewProps) {
  const { t } = useAppTranslation('creator');
  const checkLabelText = checkLabel ?? t('publish.checkPublication');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.value = reduceMotion
      ? 1
      : withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
  }, [opacity, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Reanimated.View
      style={[localStyles.centerState, animatedStyle]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={localStyles.unknownCircle}>
        <AppIcon name="help" variant="filled" size="xl" color="warningText" decorative />
      </View>
      <Text style={localStyles.centerStateTitle}>{t('publish.resultUnknown')}</Text>
      <Text style={localStyles.centerStateText}>
        {t('publish.unknownBody')}
      </Text>
      {detail ? <Text style={localStyles.unknownDetail}>{detail}</Text> : null}
      <AnimatedPressable
        onPress={onCheck}
        disabled={isChecking}
        style={isChecking
          ? [localStyles.retryBtn, localStyles.publishBtnDisabled]
          : localStyles.retryBtn}
        accessibilityLabel={isChecking ? t('publish.checking') : checkLabelText}
        accessibilityHint={t('publish.checkServerHint')}
        accessibilityState={{ disabled: isChecking, busy: isChecking }}
        scaleValue={0.97}
        
      >
        <AppIcon concept="refresh" size="sm" color="textInverse" style={{ marginRight: Space.sm }} decorative />
        <Text style={localStyles.retryBtnText}>{isChecking ? t('publish.checking') : checkLabelText}</Text>
      </AnimatedPressable>
      {onRetryOriginal && (
        <AnimatedPressable
          onPress={onRetryOriginal}
          disabled={isChecking}
          style={localStyles.saveDraftLink}
          accessibilityRole="button"
          accessibilityLabel={t('publish.retryOriginal')}
          accessibilityHint={t('publish.retryOriginalHint')}
          accessibilityState={{ disabled: isChecking }}
        >
          <Text style={localStyles.saveDraftLinkText}>{t('publish.retryOriginal')}</Text>
        </AnimatedPressable>
      )}
    </Reanimated.View>
  );
}

// ── Conflict state — document was edited on another device ──────────
interface ConflictStateViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  errorMessage: string;
  onReload: () => void;
  onDuplicate: () => void;
}

export function ConflictStateView({
  colors,
  reduceMotion,
  errorMessage,
  onReload,
  onDuplicate }: ConflictStateViewProps) {
  const { t } = useAppTranslation('creator');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.value = reduceMotion
      ? 1
      : withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
  }, [opacity, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Reanimated.View
      style={[localStyles.centerState, animatedStyle]}
      accessibilityLiveRegion="polite"
    >
      <View style={localStyles.errorCircle}>
        <AppIcon name="sync-outline" size="xl" color="warningText" decorative />
      </View>
      <Text style={localStyles.centerStateTitle}>{t('publish.conflictTitle')}</Text>
      <Text style={localStyles.centerStateText}>
        {errorMessage || t('publish.conflictFallback')}
      </Text>
      <View style={localStyles.successBtnGroup}>
        <AnimatedPressable
          onPress={onReload}
          style={localStyles.viewBtn}
          accessibilityLabel={t('publish.reloadFromServer')}
          accessibilityHint={t('publish.reloadFromServerHint')}
          scaleValue={0.97}
          
        >
          <Text style={localStyles.viewBtnText}>{t('publish.reload')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onDuplicate}
          style={localStyles.createBtn}
          accessibilityLabel={t('publish.duplicateAsDraft')}
          accessibilityHint={t('publish.duplicateAsDraftHint')}
          scaleValue={0.97}
          
        >
          <Text style={localStyles.createBtnText}>{t('publish.duplicate')}</Text>
        </AnimatedPressable>
      </View>
    </Reanimated.View>
  );
}

// ── Schedule failed — honest state ─────────────────────────────────
// Under the orchestrated flow a failed schedule POST means NOTHING was
// published — the schedule row only creates a pending publication the
// worker executes later. This view must not claim the content is live.
interface ScheduleFailedViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  scheduleError: string;
  onRetrySchedule: () => void;
  onPublishNow: () => void;
  onBack: () => void;
}

export function ScheduleFailedView({
  colors,
  reduceMotion,
  scheduleError,
  onRetrySchedule,
  onPublishNow,
  onBack }: ScheduleFailedViewProps) {
  const { t } = useAppTranslation('creator');
  const localStyles = useMemo(() => createStyles(colors), [colors]);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 1;
    } else {
      opacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
    }
  }, [reduceMotion, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value }));

  return (
    <Reanimated.View
      style={[localStyles.centerState, animatedStyle]}
      accessibilityLiveRegion="polite"
    >
      <View style={localStyles.errorCircle}>
        <AppIcon concept="clock" size="xl" color="dangerText" decorative />
      </View>
      <Text style={localStyles.centerStateTitle}>{t('publish.scheduleFailedTitle')}</Text>
      <Text style={localStyles.centerStateText}>
        {t('publish.scheduleFailedBody')}
      </Text>
      {scheduleError ? (
        <Text style={localStyles.scheduleFailedDetail}>{scheduleError}</Text>
      ) : null}
      <View style={localStyles.successBtnGroup}>
        <AnimatedPressable
          onPress={onRetrySchedule}
          style={localStyles.viewBtn}
          accessibilityLabel={t('publish.retryScheduling')}
          accessibilityHint={t('publish.retrySchedulingHint')}
          scaleValue={0.97}
          
        >
          <Text style={localStyles.viewBtnText}>{t('publish.retrySchedule')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onPublishNow}
          style={localStyles.createBtn}
          accessibilityLabel={t('publish.publishNowInstead')}
          accessibilityHint={t('publish.publishNowInsteadHint')}
          scaleValue={0.97}
          
        >
          <Text style={localStyles.createBtnText}>{t('publish.publishNow')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onBack}
          style={localStyles.scheduleFailedViewBtn}
          accessibilityLabel={t('publish.backToPublish')}
          accessibilityHint={t('publish.backToPublishHint')}
          scaleValue={0.97}
          
        >
          <Text style={localStyles.scheduleFailedViewText}>{t('common:navigation.back')}</Text>
        </AnimatedPressable>
      </View>
    </Reanimated.View>
  );
}

// ── Confirmation — shared success & scheduled states ──────────────
// One quiet confirmation surface for both "Published" and "Scheduled"
// outcomes. A single hero icon, a one-line body, and a primary +
// secondary action. No confetti, no oversized icon, no multi-step
// entrance choreography.
export function formatScheduledDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

interface ConfirmationAction {
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint: string;
}

interface ConfirmationViewProps {
  colors: ThemeColors;
  reduceMotion: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  title: string;
  body: string;
  primaryAction: ConfirmationAction;
  secondaryAction: ConfirmationAction;
}

export function ConfirmationView({
  colors,
  reduceMotion,
  icon,
  iconColor,
  title,
  body,
  primaryAction,
  secondaryAction }: ConfirmationViewProps) {
  const styles = useMemo(() => createStyles(colors), [colors]);
  const contentOpacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    contentOpacity.value = reduceMotion
      ? 1
      : withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
  }, [reduceMotion, contentOpacity]);

  const contentStyle = useAnimatedStyle(() => ({ opacity: contentOpacity.value }));

  return (
    <Reanimated.View
      style={[styles.centerState, contentStyle]}
      accessibilityLiveRegion="polite"
    >
      <AppIcon name={icon} size="xl" color={iconColor} decorative />
      <Text style={styles.successTitle}>{title}</Text>
      <Text style={styles.centerStateText}>{body}</Text>
      <View style={styles.successBtnGroup}>
        <AnimatedPressable
          onPress={primaryAction.onPress}
          style={styles.viewBtn}
          accessibilityLabel={primaryAction.accessibilityLabel}
          accessibilityHint={primaryAction.accessibilityHint}
          scaleValue={0.97}
          
        >
          <Text style={styles.viewBtnText}>{primaryAction.label}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={secondaryAction.onPress}
          style={styles.createBtn}
          accessibilityLabel={secondaryAction.accessibilityLabel}
          accessibilityHint={secondaryAction.accessibilityHint}
          scaleValue={0.97}
          
        >
          <Text style={styles.createBtnText}>{secondaryAction.label}</Text>
        </AnimatedPressable>
      </View>
    </Reanimated.View>
  );
}
