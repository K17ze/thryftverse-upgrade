import { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, RootStackParamList } from '../../navigation/types';
import {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTheme } from '../../theme/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useCreator } from '../core/session/CreatorContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

import { publishCreatorDocument, publishCreatorDocumentAsync, schedulePublication } from '../../services/creatorPublicationsApi';
import type { PublicationResult, PublishCommand } from '../../services/creatorPublicationsApi';
import { CreatorDocumentConflictError } from '../../services/creatorDocumentsApi';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import {
  PublicationAttemptPendingError,
  getPendingAttemptForSend,
  savePublicationAttempt,
  updatePublicationAttemptState,
  type PublicationAttempt,
} from './publicationAttemptStore';
import { CreatorAnalytics } from '../shared/creatorAnalytics';
import { useUploadManager } from '../core/upload';
import {
  validateDocumentStructure,
  validateForPublish,
  PublishGuard } from '../core/projectStore/compositionContract';
import { useStore } from '../../store/useStore';
import { createPublishStyles } from './CreatorPublishStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  REVIEW_STATE,
  buildPublishCommand,
  documentMayRequireRender,
  generatePublicationAttemptId,
  invalidateCachesAfterPublish,
  scanDocumentForLocalUris,
  type PublishState,
  type CreatorPublishSheetProps } from './publishWorkflowShared';
import { PublishFlowError } from './publishErrors';
import {
  evaluatePublishVetos,
  type PublishVeto } from './publishGuards';
import {
  uploadLocalMediaForPublish,
  saveWorkingDocumentToServer,
  mapPublishErrorToState } from './publishExecution';
import { usePublishPreload } from './usePublishPreload';
import { usePublishUploadMonitor } from './usePublishUploadMonitor';
import { usePublishDraftActions } from './usePublishDraftActions';
import { usePublishReconciliation } from './usePublishReconciliation';
import { useScheduleRetry } from './useScheduleRetry';
import { usePublishConflictHandlers } from './usePublishConflictHandlers';

// Shared types/constants live in publishWorkflowShared.ts — re-exported
// here so existing consumers (CreatorPublishSheet) compile unchanged.
export { REVIEW_STATE };
export type { PublishState, CreatorPublishSheetProps };

// ── Publish sheet ──────────────────────────────────────────────────
// Per Phase G anti-AI polish: the former 4-step "Preparing → Uploading
// → Processing → Publishing" progress theatre and confetti celebration
// have been replaced with a single "Sharing…" state and a quiet
// confirmation that transitions to the published object. Granular
// upload stages remain in telemetry/logs, not product chrome.
//
// The workflow is composed of focused sub-hooks in this directory:
//   usePublishUploadMonitor    — stage-driven effects (progress,
//                                haptics, auto-close, AppState warning)
//   usePublishDraftActions     — save-draft + cancel-upload actions
//   usePublishReconciliation   — check-result / check-schedule lookups
//   useScheduleRetry           — server-owned schedule re-creation
//   usePublishConflictHandlers — reload-from-server / duplicate draft
// The heavy async steps (media upload, document save, error mapping)
// are plain functions in publishExecution.ts; shared types and pure
// helpers are in publishWorkflowShared.ts.
export function useCreatorPublishWorkflow({ visible, onClose }: CreatorPublishSheetProps) {
  const { accountBinding, isPublishingAccountCurrent, document, saveDraft, saveDraftSnapshot, setDocument, updateMetadataLive } = useCreator();
  const currentUser = useStore((s) => s.currentUser);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, resolvedTheme } = useAppTheme();
  const haptic = useHaptic();
  const { show: showToast } = useToast();
  const { t } = useAppTranslation('creator');
  const reduceMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const [publishState, setPublishState] = useState<PublishState>(REVIEW_STATE);
  const uploadManager = useUploadManager(
    document.id,
    publishState.tag === 'uploading' ? publishState.jobIds
      : publishState.tag === 'error' ? publishState.uploadJobIds : undefined,
  );
  // Persisted publication attempt ID — generated once per publish attempt,
  // used as the idempotency key and for unknown-outcome recovery. A new
  // attempt (retry, re-publish after edit) generates a new ID. Persisted
  // to AsyncStorage via publicationAttemptStore so it survives unmount /
  // process death.
  const [publicationAttemptId, setPublicationAttemptId] = useState<string>('');
  // Persisted schedule attempt ID — separate from the publish attempt so
  // schedule unknown-outcome reconciliation hits the schedule endpoint,
  // not the publication endpoint.
  const [scheduleAttemptId, setScheduleAttemptId] = useState<string>('');
  // Server-side document metadata from the last successful save. Used to
  // populate expectedLockVersion, expectedDocumentHash, and revision on
  // the publish command. Null until the document has been saved to the
  // server at least once in this session.
  const serverDocMetaRef = useRef<CreatorDocumentSaveResult | null>(null);
  const publishGuardRef = useRef(new PublishGuard());
  const publishAbortRef = useRef<AbortController | null>(null);
  const cancelUploadRef = useRef<(() => void) | null>(null);
  const publishSessionRef = useRef({ documentId: document.id, generation: 0, mounted: true });
  if (publishSessionRef.current.documentId !== document.id) {
    publishSessionRef.current = { documentId: document.id, generation: publishSessionRef.current.generation + 1, mounted: true };
  }
  const editorGeneration = publishSessionRef.current.generation;
  const isCurrentEditor = useCallback(() => publishSessionRef.current.mounted
    && publishSessionRef.current.documentId === document.id
    && publishSessionRef.current.generation === editorGeneration
    && isPublishingAccountCurrent(), [document.id, editorGeneration, isPublishingAccountCurrent]);
  const styles = useMemo(() => createPublishStyles(colors), [colors]);

  // Convenience accessor — the current tag, for switch-style checks.
  const stage = publishState.tag;

  // Animation for document checks and server publishing.
  const progressWidth = useSharedValue(0);

  useEffect(() => {
    publishSessionRef.current.mounted = true;
    return () => {
      publishSessionRef.current.mounted = false;
      publishAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    publishAbortRef.current?.abort();
    publishAbortRef.current = null;
    publishGuardRef.current.reset();
    serverDocMetaRef.current = null;
    setPublicationAttemptId('');
    setScheduleAttemptId('');
    setPublishState(REVIEW_STATE);
    progressWidth.value = 0;
  }, [document.id, progressWidth]);

  useEffect(() => subscribeAccountScope(() => {
    publishAbortRef.current?.abort();
    publishAbortRef.current = null;
    publishGuardRef.current.reset();
    serverDocMetaRef.current = null;
    setPublicationAttemptId('');
    setScheduleAttemptId('');
    setPublishState(REVIEW_STATE);
    progressWidth.value = 0;
  }), [progressWidth]);

  useEffect(() => {
    if (!visible || isPublishingAccountCurrent()) return;
    const scope = getAccountScope();
    // An unbound guest session remains usable for draft work and may bind
    // to the first owner after sign-in; no account transition happened yet.
    if (!accountBinding.invalidated && accountBinding.ownerId === null && scope.ownerId === null) return;
    showToast(accountBinding.ownerId === null
      ? t('publish.review.signInToPublish')
      : t('publish.accountChanged'), 'info');
    onClose();
  }, [visible, accountBinding, isPublishingAccountCurrent, onClose, showToast, t]);

  const progressAnimatedStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value * 100}%` }));

  // Stage feedback, successful cleanup, and recovery.
  usePublishUploadMonitor({
    stage,
    visible,
    onClose,
    uploadManager,
    haptic,
    showToast,
    setPublishState,
  });

  // ── Send-surface preload (send_to_preload parity) ───────────────
  // Primes the server document's save metadata (lock_version /
  // document_hash / head_revision) when the sheet opens, so the send's
  // save step is a single conditional update instead of a lazy
  // create → 428 → fetch → update chain mid-publish.
  usePublishPreload({
    visible,
    documentId: document.id,
    serverDocMetaRef,
  });

  const handleClose = useCallback(() => {
    // During upload/publishing, allow dismissing to background — the upload
    // continues and the user gets a toast on completion. This matches the
    // flagship pattern (IG background posting with progress in feed header).
    if (stage === 'uploading' || stage === 'processing' || stage === 'publishing') {
      haptic.selection();
      onClose();
      return;
    }
    haptic.selection();
    setPublishState(REVIEW_STATE);
    publishGuardRef.current.reset();
    setPublicationAttemptId('');
    setScheduleAttemptId('');
    progressWidth.value = 0;
    onClose();
  }, [stage, haptic, onClose, progressWidth]);

  const { handleSaveDraftWithState, handleSaveDraftFromError, handleCancelUpload } = usePublishDraftActions({
    haptic,
    saveDraft,
    onClose,
    progressWidth,
    publishGuardRef,
    cancelUploadRef,
    setPublishState,
    setPublicationAttemptId,
    setScheduleAttemptId,
  });

  // Map a send-veto to its honest user-facing copy. A guard that knows
  // the concrete bound it blocked on (e.g. the timeline duration gate)
  // ships its own message; the i18n map is the fallback.
  const vetoMessage = useCallback((veto: PublishVeto): string => {
    if (veto.message) return veto.message;
    switch (veto.reason) {
      case 'tool_busy': return t('publish.veto.toolBusy');
      case 'invalid_duration': return t('publish.veto.invalidDuration');
    }
  }, [t]);

  const showPendingAttempt = useCallback((attempt: PublicationAttempt) => {
    const detail = t('publish.previousAttemptPending');
    if (attempt.commandType === 'schedule') {
      setScheduleAttemptId(attempt.attemptId);
      setPublishState({ tag: 'scheduleUnknown', reason: 'publication_pending', detail });
    } else {
      setPublicationAttemptId(attempt.attemptId);
      setPublishState({ tag: 'unknown', reason: 'publication_pending', detail });
    }
  }, [t]);

  useEffect(() => {
    if (!visible || stage !== 'review' || !isCurrentEditor()) return;
    const scope = getAccountScope();
    let cancelled = false;
    void getPendingAttemptForSend(document.id, scope).then((attempt) => {
      if (cancelled || !attempt || !isAccountScopeCurrent(scope) || !isCurrentEditor()
        || publishGuardRef.current.isInFlight) return;
      showPendingAttempt(attempt);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [document.id, isCurrentEditor, showPendingAttempt, stage, visible]);

  const handlePublish = useCallback(async () => {
    const attemptScope = getAccountScope();
    const sessionGeneration = publishSessionRef.current.generation;
    const isAttemptCurrent = () => isAccountScopeCurrent(attemptScope)
      && publishSessionRef.current.mounted
      && publishSessionRef.current.documentId === document.id
      && publishSessionRef.current.generation === sessionGeneration
      && isPublishingAccountCurrent()
      && Boolean(currentUser?.id)
      && attemptScope.ownerId === currentUser?.id;
    if (!isAttemptCurrent()) {
      if (attemptScope.ownerId === null) showToast(t('publish.review.signInToPublish'), 'info');
      return;
    }
    const veto = evaluatePublishVetos()[0];
    if (veto) {
      haptic.warning();
      showToast(vetoMessage(veto), 'info');
      CreatorAnalytics.publishError(document.type, `send_vetoed:${veto.sourceId}:${veto.reason}`);
      return;
    }

    // Prevent duplicate submissions
    if (!publishGuardRef.current.begin(document.id)) {
      return;
    }
    haptic.medium();

    CreatorAnalytics.publishStart(document.type);
    let publicationRequestStarted = false;
    // True when this publish went through the async (immediate-schedule)
    // path — needed in the catch to route unknown-outcome reconciliation
    // to the schedule lookup rather than the publication lookup.
    let usedAsyncPublish = false;
    // Schedule attempt ID for this run, tracked in a local so the catch
    // block sees the value set during this attempt — the scheduleAttemptId
    // state is a stale closure inside the catch and previously resolved to
    // a *prior* attempt's ID, corrupting failure bookkeeping.
    let schedAttemptId = '';
    const abortController = new AbortController();
    publishAbortRef.current = abortController;
    // Generate a unique attempt ID for this publish attempt. Used as the
    // idempotency key so retried requests replay safely, and for
    // unknown-outcome recovery lookup. A new retry generates a new ID.
    const attemptId = generatePublicationAttemptId();
    setPublicationAttemptId(attemptId);
    setScheduleAttemptId('');
    try {
      // Check before uploading or changing the server document. The attempt
      // store also enforces this atomically when recording the new command.
      const pending = await getPendingAttemptForSend(document.id, attemptScope);
      if (!isAttemptCurrent()) return;
      if (pending) throw new PublicationAttemptPendingError(pending);
      // 1. Validate document structure (allows local URIs — they will be uploaded next)
      const structureValidation = validateDocumentStructure(document);
      if (!structureValidation.valid) {
        throw new PublishFlowError('validation', structureValidation.errors.join('; '));
      }

      let workingDoc = document;

      // 2. Upload all local media URIs before publishing. The durable
      // UploadManager path (queue → waitForCompletion → URI substitution)
      // and the legacy foreground pipeline both live in
      // publishExecution.ts — a null return means the wait was aborted
      // and the cancel path already reset the sheet.
      if (scanDocumentForLocalUris(document).length > 0) {
        let cancelRequested = false;
        const cancel = () => {
          if (cancelRequested || !isAttemptCurrent()) return;
          cancelRequested = true;
          abortController.abort();
          setPublishState((current) => current.tag === 'uploading'
            ? { ...current, cancelling: true }
            : current);
        };
        cancelUploadRef.current = cancel;
        setPublishState({ tag: 'uploading', jobIds: [] });
        const uploadedDoc = await saveDraftSnapshot(document).catch(() => {
          throw new PublishFlowError('draft_save', t('publish.draftSaveFailed'));
        }).then((persisted) => uploadLocalMediaForPublish({
          document: persisted,
          uploadManager,
          signal: abortController.signal,
          progressWidth,
          reduceMotion,
          spring,
          setPublishState,
          canContinue: isAttemptCurrent,
          cancelJobsRequested: () => cancelRequested,
        })).finally(() => {
          if (cancelUploadRef.current === cancel) cancelUploadRef.current = null;
        });
        if (!isAttemptCurrent()) return;
        if (!uploadedDoc) {
          publishGuardRef.current.reset();
          progressWidth.value = 0;
          setPublicationAttemptId('');
          setPublishState(REVIEW_STATE);
          return;
        }
        workingDoc = uploadedDoc;
      }

      // 3. Re-validate after upload to ensure no local URIs remain
      // ── Processing stage: post-upload validation + document save ──
      // Truthful label: "Preparing video…" when the composition contains
      // video layers, "Checking media…" otherwise. This is the real work
      // of validating uploaded media and saving the canonical document.
      setPublishState({ tag: 'processing' });
      progressWidth.value = reduceMotion ? 0.75 : withSpring(0.75, spring.entrance);

      const postUploadValidation = validateForPublish(workingDoc);
      if (!postUploadValidation.valid) {
        throw new PublishFlowError('validation', postUploadValidation.errors.join('; '));
      }

      // 4. Save the canonical document to the server before publishing.
      // The publication orchestrator reads document_json from the
      // creator_documents row to build the public projection. If the row
      // is missing or stale, the published content diverges from what the
      // creator authored. saveWorkingDocumentToServer self-heals on 404
      // (deleted row → re-create) and 428 (If-Match required → fetch +
      // update); a CreatorDocumentConflictError means the document was
      // edited on another device — show conflict UI with reload /
      // duplicate options instead of crashing.
      try {
        await saveWorkingDocumentToServer(workingDoc, serverDocMetaRef, isAttemptCurrent);
        if (!isAttemptCurrent()) return;
      } catch (err) {
        if (err instanceof CreatorDocumentConflictError) {
          if (!isAttemptCurrent()) return;
          // The service falls back to this literal when the server sent
          // no `error` field — that fallback is ours, so it goes through
          // i18n; a real server message passes through verbatim.
          const conflictMessage = err.message === 'Document was edited elsewhere'
            ? t('publish.conflictFallback')
            : err.message;
          setPublishState({ tag: 'conflict', reason: 'document_conflict', message: conflictMessage });
          publishGuardRef.current.fail();
          return;
        }
        throw err;
      }

      const serverMeta = serverDocMetaRef.current!;

      setPublishState({ tag: 'publishing' });
      const processingFraction = 0.8;
      progressWidth.value = reduceMotion ? processingFraction : withSpring(processingFraction, spring.entrance);

      // ── Build the unified publication command ──
      // The orchestrator creates the public projection transactionally
      // inside the same commit that writes the creator_publications row.
      // The command is built by the shared pure `buildPublishCommand`
      // function so every publish path (publish now, schedule, retry)
      // produces an identical media contract.
      // Capture the exact JSON request before persisting or awaiting. The
      // same detached object is sent and retained for an idempotent retry.
      const publishCommand = JSON.parse(JSON.stringify(
        buildPublishCommand(workingDoc, serverMeta, resolvedTheme),
      )) as PublishCommand;

      // ── Branch: schedule vs publish now ──
      // When scheduledFor is set, create a server-owned schedule row.
      // The content is NOT published immediately — the worker publishes
      // exactly once at the scheduled time. This is the honest scheduling
      // path that replaces the old "publish now + attach schedule" bug.
      if (workingDoc.metadata.scheduledFor) {
        // Generate a separate schedule attempt ID so schedule
        // unknown-outcome reconciliation hits the schedule endpoint,
        // not the publication endpoint.
        schedAttemptId = generatePublicationAttemptId();
        setScheduleAttemptId(schedAttemptId);

        // Persist the schedule attempt before sending so unknown-outcome
        // recovery can resolve it even if the process dies before the
        // response. The commandType 'schedule' routes reconciliation to
        // the schedule lookup endpoint.
        await savePublicationAttempt({
          attemptId: schedAttemptId,
          documentId: workingDoc.id,
          expectedHash: serverMeta.documentHash,
          destination: publishCommand.destination,
          state: 'sending',
          requestStartedAt: new Date().toISOString(),
          lastCheckedAt: null,
          targetId: null,
          failureCode: null,
          commandType: 'schedule',
          replayRequest: {
            kind: 'schedule',
            dueAt: workingDoc.metadata.scheduledFor,
            timezone: 'UTC',
            immediate: false,
            publishCommand,
          },
          // Genuine scheduled post — the feed indicator labels a
          // committed outcome "Scheduled", never "Published".
          scheduledFor: workingDoc.metadata.scheduledFor ?? null,
        }, attemptScope);
        if (!isAttemptCurrent()) return;

        publicationRequestStarted = true;
        const scheduleReceipt = await schedulePublication(workingDoc.id, {
          dueAt: workingDoc.metadata.scheduledFor,
          publishCommand,
          idempotencyKey: schedAttemptId });
        if (!isAttemptCurrent()) return;
        if (!scheduleReceipt.ok || scheduleReceipt.documentId !== workingDoc.id || !scheduleReceipt.scheduleId || !scheduleReceipt.dueAt) {
          setPublishState({ tag: 'scheduleUnknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
          return;
        }

        // Update the persisted schedule attempt to committed.
        await updatePublicationAttemptState(schedAttemptId, {
          state: 'committed',
          targetId: undefined,
          lastCheckedAt: new Date().toISOString(),
        }, attemptScope);
        if (!isAttemptCurrent()) return;

        publishGuardRef.current.complete(workingDoc.id);
        progressWidth.value = reduceMotion ? 1 : withSpring(1, spring.success);
        setPublishState({ tag: 'scheduled', dueAt: workingDoc.metadata.scheduledFor });
        CreatorAnalytics.publishSuccess(workingDoc.type, `scheduled:${workingDoc.id}`);
        // Clear the schedule intent from the draft — the schedule is
        // server-owned now, and leaving scheduledFor set would silently
        // re-schedule on the next publish instead of publishing now.
        updateMetadataLive((current) => current.scheduledFor === workingDoc.metadata.scheduledFor ? { scheduledFor: undefined } : null);
      } else {
        // Publish now. Render-heavy documents (video media or multi-page
        // posters) go through the async path: the command is frozen into a
        // server-owned schedule row due immediately, the request returns in
        // ~200ms instead of blocking on the FFmpeg render, and we poll the
        // schedule state until the worker commits the publication.
        const useAsyncPublish = documentMayRequireRender(workingDoc);
        usedAsyncPublish = useAsyncPublish;
        const immediateDueAt = useAsyncPublish ? new Date().toISOString() : undefined;

        // Persist the attempt before sending so unknown-outcome recovery
        // can resolve it even if the process dies before the response.
        // The async path stores commandType 'schedule' so reconciliation
        // resolves via the schedule lookup endpoint.
        await savePublicationAttempt({
          attemptId,
          documentId: workingDoc.id,
          expectedHash: serverMeta.documentHash,
          destination: publishCommand.destination,
          state: 'sending',
          requestStartedAt: new Date().toISOString(),
          lastCheckedAt: null,
          targetId: null,
          failureCode: null,
          commandType: useAsyncPublish ? 'schedule' : 'publish',
          replayRequest: useAsyncPublish && immediateDueAt
            ? { kind: 'schedule', dueAt: immediateDueAt, timezone: 'UTC', immediate: true, publishCommand }
            : { kind: 'publish', command: publishCommand },
        }, attemptScope);
        if (!isAttemptCurrent()) return;

        publicationRequestStarted = true;
        const pubResult: PublicationResult = useAsyncPublish
          ? await publishCreatorDocumentAsync(
              workingDoc.id,
              publishCommand,
              attemptId,
              { signal: abortController.signal, immediateDueAt },
            )
          : await publishCreatorDocument(
              workingDoc.id,
              publishCommand,
              attemptId,
            );
        if (!isAttemptCurrent()) return;
        if (!pubResult.ok || pubResult.documentId !== workingDoc.id || !pubResult.targetId) {
          setPublishState({ tag: useAsyncPublish ? 'scheduleUnknown' : 'unknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
          return;
        }
        const targetId = pubResult.targetId;

        // Update the persisted attempt to committed.
        await updatePublicationAttemptState(attemptId, {
          state: 'committed',
          targetId,
          lastCheckedAt: new Date().toISOString(),
        }, attemptScope);
        if (!isAttemptCurrent()) return;

        publishGuardRef.current.complete(workingDoc.id);
        invalidateCachesAfterPublish(currentUser?.id ?? null);
        progressWidth.value = reduceMotion ? 1 : withSpring(1, spring.success);
        setPublishState({ tag: 'success', publishedId: targetId });
        CreatorAnalytics.publishSuccess(workingDoc.type, targetId);
      }
    } catch (err: unknown) {
      if (!isAttemptCurrent()) return;
      publishGuardRef.current.fail();
      if (err instanceof PublicationAttemptPendingError) {
        showPendingAttempt(err.attempt);
        return;
      }
      // All error→state mapping lives in publishExecution.ts — abort →
      // review, 409 document conflict → conflict UI, async-failed → error,
      // async-timeout → scheduleUnknown, network-after-send →
      // unknown/scheduleUnknown, everything else → retriable error.
      // schedAttemptId is passed as the local captured at send time —
      // never the stale-closure state.
      mapPublishErrorToState(err, {
        document,
        abortController,
        publicationRequestStarted,
        usedAsyncPublish,
        attemptId,
        schedAttemptId,
        accountScope: attemptScope,
        setPublishState: (next) => setPublishState((current) => current.tag === 'uploading' && next.tag === 'error'
          ? { ...next, uploadJobIds: current.jobIds }
          : next),
        serverDocMetaRef,
        t: (key: string) => t(key),
      });
    }
  }, [isPublishingAccountCurrent, document, reduceMotion, spring, uploadManager, currentUser, haptic, showToast, vetoMessage, progressWidth, updateMetadataLive, resolvedTheme, saveDraftSnapshot, showPendingAttempt, t]);

  const handleRetry = useCallback(() => {
    // A retry while a publish is genuinely in flight IS a second concurrent
    // send — the one thing PublishGuard exists to prevent. `reset()` clears
    // `inFlight` unconditionally, so calling it here would let a rapid
    // double-tap on this button start two handlePublish coroutines that both
    // pass `begin()`; the attempt store would still catch the duplicate, but
    // only after the second one had already redone the upload work. Only a
    // settled attempt may be re-armed — a failed one has already run
    // `fail()`, which is what makes this button reachable at all.
    if (publishGuardRef.current.isInFlight) return;
    haptic.medium();
    setPublishState(REVIEW_STATE);
    progressWidth.value = 0;
    publishGuardRef.current.reset();
    // Clear the attempt ID so handlePublish generates a fresh one.
    setPublicationAttemptId('');
    setScheduleAttemptId('');
    handlePublish();
  }, [haptic, progressWidth, handlePublish]);

  const { isCheckingResult, canRetryOriginal, handleRetryOriginal, handleCheckPublishResult, handleCheckSchedule } = usePublishReconciliation({
    document,
    haptic,
    progressWidth,
    publishGuardRef,
    publicationAttemptId,
    scheduleAttemptId,
    currentUserId: currentUser?.id ?? null,
    allowOriginalRetry: visible && stage === 'unknown',
    isPublishingAccountCurrent,
    setPublishState,
    updateMetadataLive,
  });

  const { handleRetrySchedule } = useScheduleRetry({
    document,
    serverDocMetaRef,
    haptic,
    reduceMotion,
    spring,
    progressWidth,
    setPublishState,
    setScheduleAttemptId,
    updateMetadataLive,
    chromeTheme: resolvedTheme,
    currentUserId: currentUser?.id ?? null,
    isCurrentEditor,
  });

  const { handleReloadFromServer, handleDuplicateAsNewDraft } = usePublishConflictHandlers({
    document,
    setDocument,
    serverDocMetaRef,
    publishGuardRef,
    progressWidth,
    setPublishState,
    showToast,
  });

  // Extract state-specific data for the render.
  const errorMessage = publishState.tag === 'error' ? publishState.message
    : publishState.tag === 'conflict' ? publishState.message
    : publishState.tag === 'unknown' ? publishState.detail
    : publishState.tag === 'scheduleUnknown' ? publishState.detail
    : '';
  const publishedId = publishState.tag === 'success' ? publishState.publishedId : '';
  const scheduleError = publishState.tag === 'scheduleFailed' ? publishState.error : '';

  return { document, navigation, colors, haptic, reduceMotion, publishState, setPublishState, isCheckingResult, canRetryOriginal, handleRetryOriginal, serverDocMetaRef, publishGuardRef, styles, stage, progressWidth, progressAnimatedStyle, uploadManager, handleClose, handlePublish, handleSaveDraftWithState, handleCancelUpload, handleRetry, handleSaveDraftFromError, handleCheckPublishResult, handleCheckSchedule, handleRetrySchedule, handleReloadFromServer, handleDuplicateAsNewDraft, errorMessage, publishedId, scheduleError };
}
