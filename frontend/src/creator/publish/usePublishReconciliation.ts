// ── Publish result reconciliation ──────────────────────────────────
// The two "check the result" actions for unknown-outcome states:
//   handleCheckPublishResult — publication lookup by idempotency key
//   handleCheckSchedule      — schedule-row lookup by idempotency key
// Extracted verbatim from useCreatorPublishWorkflow.ts, including the
// persisted-attempt fallback for recovery after unmount/process death.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import {
  lookupPublicationByKey,
  publishCreatorDocument,
  lookupScheduleByKey } from '../../services/creatorPublicationsApi';
import {
  updatePublicationAttemptState,
  getPendingAttemptForDocument,
  getReplayablePublishAttempt,
  subscribePublicationAttempts,
} from './publicationAttemptStore';
import { CreatorAnalytics } from '../shared/creatorAnalytics';
import { toPublishFlowError } from './publishErrors';
import type { CreatorDocument } from '../core/projectStore/composition';
import type { PublishGuard } from '../core/projectStore/compositionContract';
import type { useHaptic } from '../../hooks/useHaptic';
import { invalidateCachesAfterPublish, type PublishState } from './publishWorkflowShared';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

export interface PublishReconciliationParams {
  document: CreatorDocument;
  haptic: ReturnType<typeof useHaptic>;
  progressWidth: SharedValue<number>;
  publishGuardRef: MutableRefObject<PublishGuard>;
  /** In-memory publish attempt ID; falls back to the persisted store. */
  publicationAttemptId: string;
  /** In-memory schedule attempt ID; falls back to the persisted store. */
  scheduleAttemptId: string;
  currentUserId: string | null;
  /** Retry is available only on the visible unknown-result screen. */
  allowOriginalRetry?: boolean;
  isPublishingAccountCurrent?: () => boolean;
  setPublishState: (state: PublishState) => void;
  updateMetadataLive: (updates: Partial<CreatorDocument['metadata']> | ((current: CreatorDocument['metadata']) => Partial<CreatorDocument['metadata']> | null)) => void;
}

export function usePublishReconciliation({
  document,
  haptic,
  progressWidth,
  publishGuardRef,
  publicationAttemptId,
  scheduleAttemptId,
  currentUserId,
  allowOriginalRetry = false,
  isPublishingAccountCurrent,
  setPublishState,
  updateMetadataLive }: PublishReconciliationParams) {
  const { t } = useAppTranslation('creator');
  const [isCheckingResult, setIsCheckingResult] = useState(false);
  const [canRetryOriginal, setCanRetryOriginal] = useState(false);
  const checkGeneration = useRef(0);
  const operationBusy = useRef(false);
  const currentDocumentId = useRef(document.id);
  const mounted = useRef(true);
  currentDocumentId.current = document.id;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    checkGeneration.current += 1;
    operationBusy.current = false;
    setIsCheckingResult(false);
    setCanRetryOriginal(false);
  }, [document.id]);

  useEffect(() => subscribeAccountScope(() => {
    checkGeneration.current += 1;
    operationBusy.current = false;
    setIsCheckingResult(false);
    setCanRetryOriginal(false);
  }), []);

  const isCurrentOwner = useCallback((scope: ReturnType<typeof getAccountScope>) =>
    mounted.current && currentDocumentId.current === document.id
      && isAccountScopeCurrent(scope) && scope.ownerId === currentUserId && !!currentUserId
      && (!isPublishingAccountCurrent || isPublishingAccountCurrent()),
  [currentUserId, document.id, isPublishingAccountCurrent]);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      const scope = getAccountScope();
      if (!allowOriginalRetry || !isCurrentOwner(scope) || (isPublishingAccountCurrent && !isPublishingAccountCurrent())) {
        setCanRetryOriginal(false);
        return;
      }
      void getReplayablePublishAttempt(document.id, scope).then((attempt) => {
        if (!active || request !== generation || !isCurrentOwner(scope)) return;
        setCanRetryOriginal(Boolean(attempt && (!publicationAttemptId || attempt.attemptId === publicationAttemptId)));
      }).catch(() => { if (active && request === generation) setCanRetryOriginal(false); });
    };
    refresh();
    const unsubscribe = subscribePublicationAttempts(refresh);
    return () => { active = false; unsubscribe(); };
  }, [allowOriginalRetry, currentUserId, document.id, isCurrentOwner, isPublishingAccountCurrent, publicationAttemptId]);

  const handleRetryOriginal = useCallback(async () => {
    const scope = getAccountScope();
    if (!allowOriginalRetry || operationBusy.current || !isCurrentOwner(scope) || (isPublishingAccountCurrent && !isPublishingAccountCurrent())) return;
    const operation = ++checkGeneration.current;
    const isCurrentOperation = () => checkGeneration.current === operation && isCurrentOwner(scope);
    operationBusy.current = true;
    setIsCheckingResult(true);
    haptic.medium();
    try {
      const attempt = await getReplayablePublishAttempt(document.id, scope);
      if (!isCurrentOperation()) return;
      if (!attempt || (publicationAttemptId && attempt.attemptId !== publicationAttemptId)
        || attempt.replayRequest?.kind !== 'publish') {
        setCanRetryOriginal(false);
        setPublishState({ tag: 'unknown', reason: 'attempt_unavailable', detail: t('publish.attemptUnavailable') });
        return;
      }
      // Replay the original request, never a reconstructed current document.
      const receipt = await publishCreatorDocument(document.id, attempt.replayRequest.command, attempt.attemptId);
      if (!isCurrentOperation()) return;
      if (!receipt.ok || receipt.documentId !== document.id || !receipt.targetId) {
        setPublishState({ tag: 'unknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
        return;
      }
      await updatePublicationAttemptState(attempt.attemptId, {
        state: 'committed', targetId: receipt.targetId, lastCheckedAt: new Date().toISOString(),
      }, scope);
      if (!isCurrentOperation()) return;
      publishGuardRef.current.complete(document.id);
      invalidateCachesAfterPublish(currentUserId);
      progressWidth.value = 1;
      setPublishState({ tag: 'success', publishedId: receipt.targetId });
      CreatorAnalytics.publishSuccess(document.type, receipt.targetId);
    } catch {
      if (isCurrentOperation()) {
        setPublishState({ tag: 'unknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
      }
    } finally {
      if (checkGeneration.current === operation) {
        operationBusy.current = false;
        if (isCurrentOwner(scope)) setIsCheckingResult(false);
      }
    }
  }, [allowOriginalRetry, currentUserId, document.id, document.type, haptic, isCurrentOwner, isPublishingAccountCurrent, progressWidth, publicationAttemptId, publishGuardRef, setPublishState, t]);

  const handleCheckPublishResult = useCallback(async () => {
    const scope = getAccountScope();
    if (operationBusy.current || !isCurrentOwner(scope)) return;
    const operation = ++checkGeneration.current;
    const isCurrentOperation = () => checkGeneration.current === operation && isCurrentOwner(scope);
    operationBusy.current = true;
    haptic.medium();
    setIsCheckingResult(true);
    try {
      // First, try the authoritative publication lookup by idempotency key.
      // The orchestrator's creator_publications row is the source of truth —
      // if it exists, the publish committed, regardless of whether the public
      // projection has propagated to the read model yet.
      // Use the in-memory attempt ID, or the persisted store after remount.
      let attemptId = publicationAttemptId;
      if (!attemptId) {
        const pending = await getPendingAttemptForDocument(document.id, 'publish', scope);
        if (!isCurrentOperation()) return;
        if (!pending) {
          setPublishState({ tag: 'unknown', reason: 'attempt_unavailable', detail: t('publish.attemptUnavailable') });
          return;
        }
        attemptId = pending.attemptId;
      }
      const publication = await lookupPublicationByKey(document.id, attemptId);
      if (!isCurrentOperation()) return;
      if (publication && publication.ok && publication.documentId === document.id && publication.targetId) {
        publishGuardRef.current.complete(document.id);
        invalidateCachesAfterPublish(currentUserId);
        // Update the persisted attempt to committed.
        void updatePublicationAttemptState(attemptId, {
          state: 'committed',
          targetId: publication.targetId,
          lastCheckedAt: new Date().toISOString(),
        }, scope);
        progressWidth.value = 1;
        setPublishState({ tag: 'success', publishedId: publication.targetId });
        CreatorAnalytics.publishSuccess(document.type, publication.targetId);
        return;
      }

      // No visible receipt does not rule out an in-flight transaction.
      // Keep the same key pending until a terminal result is confirmed.
      void updatePublicationAttemptState(attemptId, {
        state: 'unknown',
        failureCode: 'NOT_FOUND',
        lastCheckedAt: new Date().toISOString(),
      }, scope);
      setPublishState({ tag: 'unknown', reason: 'publication_not_found', detail: t('publish.noResultYet') });
    } catch (checkErr) {
      if (!isCurrentOperation()) return;
      setPublishState({ tag: 'unknown', reason: toPublishFlowError(checkErr).reason, detail: t('publish.noResultYet') });
    } finally {
      if (checkGeneration.current === operation) {
        operationBusy.current = false;
        if (isCurrentOwner(scope)) setIsCheckingResult(false);
      }
    }
  }, [document.id, document.type, haptic, progressWidth, currentUserId, publicationAttemptId, publishGuardRef, setPublishState, t, isCurrentOwner]);

  // Check schedule result — resolves an unknown schedule outcome by
  // looking up the schedule row by idempotency key. This is separate
  // from `handleCheckPublishResult` because schedule commands hit a
  // different server endpoint (GET /schedule/:key, not GET /publications/:key).
  const handleCheckSchedule = useCallback(async () => {
    const scope = getAccountScope();
    if (operationBusy.current || !isCurrentOwner(scope)) return;
    const operation = ++checkGeneration.current;
    const isCurrentOperation = () => checkGeneration.current === operation && isCurrentOwner(scope);
    operationBusy.current = true;
    haptic.medium();
    setIsCheckingResult(true);
    try {
      // The saved attempt records whether this was a scheduled publication;
      // the current editor may have changed since the request was sent.
      const pending = await getPendingAttemptForDocument(document.id, 'schedule', scope);
      if (!isCurrentOperation()) return;
      const attemptId = scheduleAttemptId || pending?.attemptId;
      if (!attemptId) {
        setPublishState({ tag: 'scheduleUnknown', reason: 'attempt_unavailable', detail: t('publish.attemptUnavailable') });
        return;
      }
      const scheduledFor = pending?.attemptId === attemptId ? pending.scheduledFor : null;
      const schedule = await lookupScheduleByKey(document.id, attemptId);
      if (!isCurrentOperation()) return;
      if (schedule && schedule.ok && schedule.documentId === document.id) {
        // Async publish-now completed on the server — the schedule reached
        // a terminal state. 'published' resolves to the success state with
        // the real targetId; 'failed' surfaces the worker's reason.
        if (schedule.state === 'published') {
          if (!schedule.targetId) {
            setPublishState({ tag: 'scheduleUnknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
            return;
          }
          publishGuardRef.current.complete(document.id);
          void updatePublicationAttemptState(attemptId, {
            state: 'committed',
            targetId: schedule.targetId,
            lastCheckedAt: new Date().toISOString(),
          }, scope);
          invalidateCachesAfterPublish(currentUserId);
          progressWidth.value = 1;
          setPublishState({ tag: 'success', publishedId: schedule.targetId });
          CreatorAnalytics.publishSuccess(document.type, schedule.targetId);
          return;
        }
        if (schedule.state === 'failed') {
          void updatePublicationAttemptState(attemptId, {
            state: 'failed',
            failureCode: 'PUBLISH_FAILED',
            lastCheckedAt: new Date().toISOString(),
          }, scope);
          setPublishState({
            tag: 'error',
            reason: 'publication_failed',
            message: schedule.failureReason ?? t('publish.publicationFailedFallback'),
            canRetry: true,
            canSaveDraft: true,
          });
          return;
        }
        if (schedule.state === 'cancelled') {
          // The row was superseded (a newer schedule/publish attempt
          // cancelled it) or explicitly cancelled — the publication will
          // never land from this attempt.
          void updatePublicationAttemptState(attemptId, {
            state: 'failed',
            failureCode: 'CANCELLED',
            lastCheckedAt: new Date().toISOString(),
          }, scope);
          setPublishState({
            tag: 'error',
            reason: 'publication_superseded',
            message: t('publish.publicationReplaced'),
            canRetry: true,
            canSaveDraft: true,
          });
          return;
        }
        // Still processing. For an immediate publish (no scheduledFor)
        // this is an in-flight render — stay on the unknown state so the
        // user can check again, not the "Scheduled for…" confirmation.
        if (!scheduledFor || !schedule.dueAt || !schedule.scheduleId) {
          setPublishState({
            tag: 'scheduleUnknown',
            reason: 'publication_pending',
            detail: t('publish.stillProcessingCheckAgain'),
          });
          return;
        }
        // Schedule was committed on the server. Transition to the
        // scheduled confirmation state.
        publishGuardRef.current.complete(document.id);
        void updatePublicationAttemptState(attemptId, {
          state: 'committed',
          targetId: schedule.scheduleId,
          lastCheckedAt: new Date().toISOString(),
        }, scope);
        progressWidth.value = 1;
        setPublishState({ tag: 'scheduled', dueAt: schedule.dueAt });
        CreatorAnalytics.publishSuccess(document.type, `scheduled:${document.id}`);
        updateMetadataLive((current) => current.scheduledFor === scheduledFor ? { scheduledFor: undefined } : null);
        return;
      }

      // A schedule insert may still be in flight even when this read sees no row.
      void updatePublicationAttemptState(attemptId, {
        state: 'unknown',
        failureCode: 'NOT_FOUND',
        lastCheckedAt: new Date().toISOString(),
      }, scope);
      setPublishState({ tag: 'scheduleUnknown', reason: 'publication_not_found', detail: t('publish.noScheduleYet') });
    } catch (checkErr) {
      if (!isCurrentOperation()) return;
      setPublishState({ tag: 'scheduleUnknown', reason: toPublishFlowError(checkErr).reason, detail: t('publish.checkConnectionFailed') });
    } finally {
      if (checkGeneration.current === operation) {
        operationBusy.current = false;
        if (isCurrentOwner(scope)) setIsCheckingResult(false);
      }
    }
  }, [document.id, document.type, haptic, progressWidth, scheduleAttemptId, currentUserId, updateMetadataLive, publishGuardRef, setPublishState, t, isCurrentOwner]);

  return { isCheckingResult, canRetryOriginal, handleRetryOriginal, handleCheckPublishResult, handleCheckSchedule };
}
