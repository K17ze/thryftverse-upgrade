// ── PostingIndicator ───────────────────────────────────────────────
// The IG feed-header posting grammar: a slim status row pinned under
// the feed header while a creator publish runs in the background —
// media thumb, real byte progress, truthful phase label — that swaps
// to a brief "Published" beat on success and persists with a retry
// affordance on failure.
//
// Data: the shared UploadManager (every job is publish-bound — the
// only queueUpload call site is the publish pipeline) merged with the
// persisted publication-attempt store, so a post that outlived the
// publish sheet — or the process — still reports here. All state comes
// from {@link derivePostingIndicatorModel}; this file owns chrome,
// motion, and the tap verbs.
//
// Mount: feed surfaces pass the animated offset that tracks their
// collapsing header (HomeScreen's headerHeightSV) so the row reads as
// part of the header chrome, never floating mid-feed.
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, RootStackParamList } from '../../navigation/types';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Space, Radius, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../../components/common/AppIcon';
import { CachedImage } from '../../components/CachedImage';
import { useUploadManager } from '../core/upload/useUploadManager';
import { CreatorDraftService } from '../core/projectStore/drafts';
import {
  getPendingAttempts,
  getSettledAttemptsSince,
  reconcilePublicationAttempts,
  subscribePublicationAttempts,
  type PublicationAttempt,
} from './publicationAttemptStore';
import {
  derivePostingIndicatorModel,
  FAILED_SURFACE_MS,
  type PostingIndicatorModel,
} from './postingIndicatorModel';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

/** Row geometry — 36pt thumb matches the compact media grammar used by
 *  rail tiles and draft rows; the bar is the 3px slim track grammar. This
 *  is the single progress surface for a post — the former app-wide ambient
 *  bar was consolidated here so the two never double-render (its remaining
 *  off-feed failure-notification job lives in UploadFailureNotifier). */
const THUMB = 36;
const BAR_HEIGHT = 3;
/** Drawn box for the failure-dismiss glyph — the 44pt target floor comes
 *  from `HitSlop.around`, not from chrome (designTokens §HitSlop). */
const DISMISS_GLYPH_BOX = 18;

export interface PostingIndicatorProps {
  /**
   * Vertical offset the row rides on — the host feed's animated header
   * height shared value, so the indicator tracks the header's collapse
   * on the UI thread. Defaults to 0 (top edge).
   */
  topOffset?: SharedValue<number>;
}

type NavT = NativeStackNavigationProp<RootStackParamList>;

export function PostingIndicator({ topOffset }: PostingIndicatorProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();
  const accountScope = useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const navigation = useNavigation<NavT>();
  // Home is nested HomeStack → BottomTabs → RootStack. CreatorStudio is a
  // root-stack modal — dispatch through the root navigator so the tap
  // works from any feed surface.
  const rootNavigation = navigation
    .getParent()
    ?.getParent<NativeStackNavigationProp<RootStackParamList>>();

  // Whole-store subscription: every upload job is publish-bound, and a
  // post dismissed mid-upload keeps reporting here.
  const { jobs, isOffline, retryJob, resumeJob } = useUploadManager();
  const [attemptSnapshot, setAttemptSnapshot] = useState<{
    generation: number;
    pending: PublicationAttempt[];
    settled: PublicationAttempt[];
  }>({ generation: -1, pending: [], settled: [] });
  const pendingAttempts = attemptSnapshot.generation === accountScope.generation ? attemptSnapshot.pending : [];
  const recentAttempts = attemptSnapshot.generation === accountScope.generation ? attemptSnapshot.settled : [];
  const [tick, setTick] = useState(0);
  const [draftThumbUri, setDraftThumbUri] = useState<string | null>(null);
  const dismissedFailuresRef = useRef<Set<string>>(new Set());

  // Attempt-store subscription + mount reconciliation. Reconcile once
  // here so a crashed mid-publish attempt resolves against the server
  // even when the user lands on the feed and never reopens the studio —
  // previously reconciliation only ran inside the publish sheet's hook.
  useEffect(() => {
    let cancelled = false;
    const reload = async () => {
      const [pending, settled] = await Promise.all([
        getPendingAttempts(accountScope),
        getSettledAttemptsSince(FAILED_SURFACE_MS, accountScope),
      ]);
      if (cancelled || !isAccountScopeCurrent(accountScope)) return;
      setAttemptSnapshot({ generation: accountScope.generation, pending, settled });
    };
    void reload();
    void reconcilePublicationAttempts(accountScope).then(reload).catch(() => {});
    const unsub = subscribePublicationAttempts(() => void reload());
    return () => {
      cancelled = true;
      unsub();
    };
  }, [accountScope]);

  const model = useMemo(
    () =>
      derivePostingIndicatorModel({
        jobs,
        isOffline,
        pendingAttempts,
        recentAttempts,
        now: Date.now(),
      }),
    // `tick` re-derives on timer expiry even when inputs are unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [jobs, isOffline, pendingAttempts, recentAttempts, tick],
  );

  // Time-windowed phases ('posted' beat, publish tail, 'sending' ageing)
  // have no event when their window lapses — the model stamps when the
  // verdict may change and we re-derive (+ re-reconcile, cheap and
  // idempotent) at that boundary.
  useEffect(() => {
    if (!model.revalidateAt) return undefined;
    const delay = Math.max(0, model.revalidateAt - Date.now());
    const timer = setTimeout(() => {
      setTick((v) => v + 1);
      void reconcilePublicationAttempts(accountScope).catch(() => {});
    }, delay);
    return () => clearTimeout(timer);
  }, [accountScope, model.revalidateAt]);

  // Draft-index thumbnail for thumbs the job itself can't render
  // (video bytes, attempt-only posts). The draft index stores the
  // poster frame for video layers — the honest artifact image.
  const thumbDocumentId = model.thumb.kind === 'draft' ? model.thumb.documentId : null;
  useEffect(() => {
    // Reset on every docId change so a previous document's frame never
    // stands in for a post it doesn't belong to.
    setDraftThumbUri(null);
    if (!thumbDocumentId) return undefined;
    let cancelled = false;
    void CreatorDraftService.listDrafts()
      .then((drafts) => {
        if (cancelled) return;
        const meta = drafts.find((d) => d.id === thumbDocumentId);
        setDraftThumbUri(meta?.thumbnailUri ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [thumbDocumentId]);

  // ── Entrance / dismissal motion ──
  // A user-dismissed failure stays down for the session — the failed
  // jobs/attempt remain persisted (studio is still the recovery path);
  // a NEW failure produces a new failureKey and re-arms the banner.
  const failureDismissed =
    model.phase === 'failed'
    && model.failureKey !== null
    && dismissedFailuresRef.current.has(model.failureKey);
  const visible = model.visible && !failureDismissed;
  const [rendered, setRendered] = useState(visible);
  const opacity = useSharedValue(0);
  const lift = useSharedValue(0);
  const fillWidth = useSharedValue(0);

  useEffect(() => {
    if (visible) setRendered(true);
    const target = visible ? 1 : 0;
    if (reduceMotion) {
      opacity.value = target;
      lift.value = target;
    } else {
      opacity.value = withTiming(target, { duration: Motion.duration.railSwap });
      lift.value = withTiming(target, { duration: Motion.duration.railSwap });
    }
    if (!visible) {
      // Let the fade finish before unmounting — an instant null would
      // clip the dismissal.
      const timer = setTimeout(() => setRendered(false), Motion.duration.railSwap + 40);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [visible, reduceMotion, opacity, lift]);

  // Progress fill — real transmitted bytes only; the model pins it to 1
  // once bytes are done and only server work remains.
  useEffect(() => {
    fillWidth.value = reduceMotion
      ? model.progress
      : withTiming(model.progress, { duration: Motion.duration.deleteDismiss });
  }, [model.progress, reduceMotion, fillWidth]);

  // Terminal-phase haptics — the quiet success/error beat IG gives a
  // landed post. Keyed on the attempt's failureKey/phase so repeats of
  // the same state never double-fire.
  const lastPhaseRef = useRef<PostingIndicatorModel['phase']>(null);
  useEffect(() => {
    if (model.phase === lastPhaseRef.current) return;
    if (model.phase === 'posted' || model.phase === 'scheduled') haptic.success();
    if (model.phase === 'failed') haptic.error();
    lastPhaseRef.current = model.phase;
  }, [model.phase, haptic]);

  const dismissFailure = useCallback(() => {
    if (model.failureKey) dismissedFailuresRef.current.add(model.failureKey);
    haptic.selection();
    setTick((v) => v + 1);
  }, [model.failureKey, haptic]);

  const openDraft = useCallback(
    (documentId: string, documentType: 'look' | 'poster') => {
      (rootNavigation ?? navigation).navigate('CreatorStudio', {
        type: documentType,
        draftId: documentId,
      });
    },
    [rootNavigation, navigation],
  );

  const handlePress = useCallback(() => {
    const action = model.tap;
    haptic.selection();
    switch (action.kind) {
      case 'retryJobs':
        for (const id of action.jobIds) void retryJob(id);
        return;
      case 'resumeJobs':
        for (const id of action.jobIds) void resumeJob(id);
        return;
      case 'openDraft':
        openDraft(action.documentId, action.documentType);
        return;
      case 'checkAndOpenDraft':
        // The honest "finish posting" verb: ask the server what landed
        // before the user republishes — a real check, never a blind retry.
        void reconcilePublicationAttempts(accountScope).catch(() => {});
        openDraft(action.documentId, action.documentType);
        return;
      case 'none':
        return;
    }
  }, [model.tap, haptic, retryJob, resumeJob, openDraft, accountScope]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateY: (topOffset?.value ?? 0) - 8 * (1 - lift.value) },
    ],
  }));
  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(fillWidth.value * 1000) / 10}%` }));

  if (!rendered || !model.phase || !model.labelKey) return null;

  const label =
    model.phase === 'uploading'
      ? t(model.labelKey, { pct: model.pct })
      : t(model.labelKey);
  const failed = model.phase === 'failed';
  const terminal = model.phase === 'posted' || model.phase === 'scheduled';
  const interactive = model.tap.kind !== 'none';
  const isVideoThumb = model.thumb.kind === 'draft' && model.thumb.preferVideoGlyph;
  const thumbUri =
    model.thumb.kind === 'image' ? model.thumb.uri : draftThumbUri;

  const a11yHint =
    model.tap.kind === 'retryJobs' ? t('publish.posting.failedHint')
    : model.tap.kind === 'resumeJobs' ? t('publish.posting.pausedHint')
    : model.tap.kind === 'checkAndOpenDraft' ? t('publish.posting.checkHint')
    : model.tap.kind === 'openDraft' ? t('publish.posting.openDraftHint')
    : undefined;

  return (
    <Reanimated.View
      pointerEvents="box-none"
      style={[styles.wrap, containerStyle]}
    >
      <View
        style={styles.row}
        accessibilityLiveRegion="polite"
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
      >
        <AnimatedPressable
          style={styles.touch}
          onPress={interactive ? handlePress : undefined}
          disabled={!interactive}
          accessibilityRole={interactive ? 'button' : undefined}
          accessibilityLabel={label}
          accessibilityHint={a11yHint}
          accessibilityValue={
            !terminal && !failed
              ? { min: 0, max: 100, now: Math.round(model.progress * 100) }
              : undefined
          }
        >
          <View style={styles.thumb}>
            {thumbUri ? (
              <CachedImage
                uri={thumbUri}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={0}
              />
            ) : (
              <AppIcon
                name={isVideoThumb ? 'videocam-outline' : 'image-outline'}
                size="sm"
                color="textMuted"
                decorative
              />
            )}
          </View>

          <View style={styles.meta}>
            <Text
              style={[styles.label, failed ? styles.labelDanger : terminal ? styles.labelSuccess : null]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {label}
            </Text>
            {!terminal ? (
              <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Reanimated.View
                  style={[styles.fill, failed ? styles.fillDanger : null, fillStyle]}
                />
              </View>
            ) : null}
          </View>

          {failed ? (
            <AppIcon name="alert-circle-outline" size="sm" color="dangerText" decorative />
          ) : terminal ? (
            <AppIcon concept="check" size="sm" color="successText" decorative />
          ) : null}
        </AnimatedPressable>

        {failed ? (
          <AnimatedPressable
            style={styles.dismiss}
            onPress={dismissFailure}
            hitSlop={HitSlop.around(DISMISS_GLYPH_BOX)}
            accessibilityRole="button"
            accessibilityLabel={t('publish.posting.dismiss')}
          >
            <AppIcon concept="close" size="sm" color="textMuted" decorative />
          </AnimatedPressable>
        ) : null}
      </View>
    </Reanimated.View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 15 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      backgroundColor: colors.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    touch: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      minHeight: THUMB + Space.sm },
    thumb: {
      width: THUMB,
      height: THUMB,
      borderRadius: Radius.xs,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden' },
    meta: {
      flex: 1,
      gap: Space.xs },
    label: {
      fontFamily: TypographyV2.captionElevated.fontFamily,
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      letterSpacing: TypographyV2.captionElevated.letterSpacing,
      color: colors.textPrimary },
    labelDanger: {
      color: colors.dangerText },
    labelSuccess: {
      color: colors.textPrimary },
    track: {
      height: BAR_HEIGHT,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden' },
    fill: {
      height: '100%',
      borderRadius: Radius.full,
      backgroundColor: colors.brand },
    fillDanger: {
      backgroundColor: colors.dangerText },
    dismiss: {
      width: DISMISS_GLYPH_BOX,
      height: DISMISS_GLYPH_BOX,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: Space.xs },
  });
