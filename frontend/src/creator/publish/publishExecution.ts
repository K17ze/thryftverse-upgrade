// ── Publish execution steps ────────────────────────────────────────
// The heavy async steps of the publish pipeline, extracted verbatim
// from useCreatorPublishWorkflow.ts's handlePublish:
//   uploadLocalMediaForPublish — queue + await local media uploads
//   saveWorkingDocumentToServer — canonical document save (404 self-heal)
//   mapPublishErrorToState — publish-attempt error → sheet state mapping
// No behavior changes; the caller keeps the same sequencing and the
// scheduleAttemptId local-variable contract.
import type { MutableRefObject } from 'react';
import { withSpring, type SharedValue } from 'react-native-reanimated';
import {
  createCreatorDocument,
  updateCreatorDocument,
  fetchCreatorDocument,
  computeDocumentHash } from '../../services/creatorDocumentsApi';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import { ApiRequestError } from '../../lib/apiClient';
import { updatePublicationAttemptState } from './publicationAttemptStore';
import { isAccountScopeCurrent, type AccountScope } from '../../lib/accountScope';
import {
  PublishFlowError,
  isDefinitivePublishRejection,
  publishFailureCode,
  toPublishFlowError } from './publishErrors';
import { CreatorAnalytics } from '../shared/creatorAnalytics';
import { detectMimeType } from '../core/upload';
import type { UseUploadManagerResult } from '../core/upload/useUploadManager';
import type { CreatorDocument } from '../core/projectStore/composition';
import type { useMotionConfig } from '../../hooks/useMotionConfig';
import {
  REVIEW_STATE,
  scanDocumentForLocalUris,
  replaceUriInDoc,
  humanizeUploadError,
  type LocalMediaRef,
  type PublishState } from './publishWorkflowShared';

export interface UploadLocalMediaParams {
  document: CreatorDocument;
  uploadManager: Pick<UseUploadManagerResult, 'queueUpload' | 'waitForCompletion' | 'cancelJob'>;
  signal: AbortSignal;
  progressWidth: SharedValue<number>;
  reduceMotion: boolean;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  setPublishState: (state: PublishState) => void;
  canContinue?: () => boolean;
  cancelJobsRequested?: () => boolean;
}

/**
 * Upload every local media URI in the document and return the document
 * with remote URLs substituted in. Returns null when the wait was
 * aborted — the caller's cancel path already reset the sheet, so it
 * must bail without throwing.
 */
export async function uploadLocalMediaForPublish({
  document,
  uploadManager,
  signal,
  progressWidth,
  reduceMotion,
  spring,
  setPublishState,
  canContinue = () => true,
  cancelJobsRequested = () => false,
}: UploadLocalMediaParams): Promise<CreatorDocument | null> {
  const active = () => !signal.aborted && canContinue();
  if (!active()) return null;

  const jobs = new Map<string, LocalMediaRef>();
  setPublishState({ tag: 'uploading', jobIds: [] });
  progressWidth.value = reduceMotion ? 0.15 : withSpring(0.15, spring.entrance);

  try {
    for (const ref of scanDocumentForLocalUris(document)) {
      const jobId = await uploadManager.queueUpload({
        projectId: document.id,
        assetId: `${ref.layerId}::${ref.field}`,
        localPath: ref.currentUri,
        mimeType: detectMimeType(ref.currentUri, ref.assetType),
        assetType: ref.assetType,
        maxRetries: 5,
        folder: document.type === 'look' ? 'looks' : 'posters',
      });
      jobs.set(jobId, ref);
      if (!active()) return null;
      setPublishState({ tag: 'uploading', jobIds: [...jobs.keys()] });
    }

    const finalJobs = await uploadManager.waitForCompletion({ signal, jobIds: [...jobs.keys()] });
    if (!active()) return null;

    const results = new Map(finalJobs.map((job) => [job.id, job]));
    let workingDoc = document;
    for (const [jobId, ref] of jobs) {
      const job = results.get(jobId);
      if (job?.status === 'failed') {
        throw new PublishFlowError('media_upload', humanizeUploadError(job.error));
      }
      if (job?.status === 'paused') {
        throw new PublishFlowError(
          'media_upload_paused',
          'An upload was paused. Resume it and try publishing again.',
          { messageKey: 'publish.uploadPaused' },
        );
      }
      if (job?.status !== 'completed' || !job.remoteUrl || !job.finalizationId) {
        throw new PublishFlowError(
          'media_upload',
          'Uploads did not finish. Check your connection and try again.',
          { messageKey: 'publish.uploadsUnfinished' },
        );
      }
      workingDoc = replaceUriInDoc(workingDoc, ref.layerId, ref.field, job.remoteUrl, job);
    }

    progressWidth.value = reduceMotion ? 0.7 : withSpring(0.7, spring.entrance);
    return workingDoc;
  } finally {
    // A user cancellation can arrive while queueUpload is saving its row.
    // Wait for that enqueue to resolve so its job is also covered. Leaving
    // the editor aborts the wait but preserves the durable jobs for recovery.
    if (cancelJobsRequested()) {
      await Promise.allSettled([...jobs.keys()].map((id) => uploadManager.cancelJob(id, true)));
    }
  }
}

/**
 * Save the canonical document to the server before publishing.
 * The publication orchestrator reads document_json from the
 * creator_documents row to build the public projection. If the row
 * is missing or stale, the published content diverges from what the
 * creator authored. This step ensures the server has the exact
 * document we are about to publish.
 *
 * Self-heals on 404 (the server row was deleted since the last save —
 * re-create instead of dead-ending) and on 428 (If-Match required —
 * the document already exists server-side, so fetch its lock version
 * and update from there). Throws CreatorDocumentConflictError on a
 * real conflict so the caller can surface the conflict UI.
 */
export async function saveWorkingDocumentToServer(
  workingDoc: CreatorDocument,
  serverDocMetaRef: MutableRefObject<CreatorDocumentSaveResult | null>,
  canContinue: () => boolean = () => true,
): Promise<void> {
  const currentHash = await computeDocumentHash(workingDoc);
  const ensureCurrent = () => {
    if (!canContinue()) throw new Error('Creator publish account changed');
  };
  ensureCurrent();
  const existingMeta = serverDocMetaRef.current;
  if (!existingMeta || existingMeta.documentHash !== currentHash) {
    let saveResult: CreatorDocumentSaveResult;
    if (!existingMeta) {
      // First save in this session. Try create; if the document
      // already exists on the server (e.g. saved in a previous
      // session), fetch its lock version and update instead.
      try {
        ensureCurrent();
        saveResult = await createCreatorDocument({
          documentType: workingDoc.type,
          documentJson: workingDoc,
        });
        ensureCurrent();
      } catch (err) {
        // 428 = If-Match required → document already exists.
        // Fetch the current server state and update from there.
        if (err instanceof ApiRequestError && err.status === 428) {
          ensureCurrent();
          const fetched = await fetchCreatorDocument(workingDoc.id);
          ensureCurrent();
          saveResult = await updateCreatorDocument({
            documentId: workingDoc.id,
            documentJson: workingDoc,
            expectedLockVersion: fetched.lockVersion,
          });
          ensureCurrent();
        } else {
          throw err;
        }
      }
    } else {
      try {
        ensureCurrent();
        saveResult = await updateCreatorDocument({
          documentId: workingDoc.id,
          documentJson: workingDoc,
          expectedLockVersion: existingMeta.lockVersion,
        });
        ensureCurrent();
      } catch (updateErr) {
        // 404 = the server row was deleted since the last save.
        // Re-create the document instead of dead-ending — every
        // subsequent update would 404 forever.
        if (updateErr instanceof ApiRequestError && updateErr.status === 404) {
          ensureCurrent();
          serverDocMetaRef.current = null;
          ensureCurrent();
          saveResult = await createCreatorDocument({
            documentType: workingDoc.type,
            documentJson: workingDoc,
          });
          ensureCurrent();
        } else {
          throw updateErr;
        }
      }
    }
    serverDocMetaRef.current = saveResult;
  }
}

export interface PublishErrorContext {
  accountScope: AccountScope;
  document: CreatorDocument;
  abortController: AbortController;
  /** True once a publish/schedule request has actually been sent — a
   *  dropped response after this point is an unknown outcome, never a
   *  definitive failure. */
  publicationRequestStarted: boolean;
  /** True when this publish went through the async (immediate-schedule)
   *  path — routes unknown-outcome reconciliation to the schedule lookup
   *  rather than the publication lookup. */
  usedAsyncPublish: boolean;
  /** This attempt's publish idempotency key. */
  attemptId: string;
  /** This attempt's schedule idempotency key — the LOCAL variable
   *  captured at send time (not the stale-closure state), so failure
   *  bookkeeping always records the current attempt's ID. */
  schedAttemptId: string;
  setPublishState: (state: PublishState) => void;
  serverDocMetaRef: MutableRefObject<CreatorDocumentSaveResult | null>;
  /** Namespace-scoped translator for the copy this mapper authors —
   *  server-authored messages (flow.message, details.error) pass
   *  through verbatim; only our own literals go through `t`. */
  t: (key: string) => string;
}

/**
 * Map a publish-attempt error to the sheet's finite state and update
 * the persisted attempt record. Extracted verbatim from the
 * handlePublish catch block — ordering and conditions are unchanged:
 * abort → review, 409 document conflict → conflict UI, async-failed →
 * error, async-timeout → scheduleUnknown, network-after-send →
 * unknown/scheduleUnknown, everything else → retriable error.
 */
export function mapPublishErrorToState(err: unknown, ctx: PublishErrorContext): void {
  if (!isAccountScopeCurrent(ctx.accountScope)) return;
  const {
    accountScope,
    document,
    abortController,
    publicationRequestStarted,
    usedAsyncPublish,
    attemptId,
    schedAttemptId,
    setPublishState,
    serverDocMetaRef,
    t } = ctx;

  if (!publicationRequestStarted && (abortController.signal.aborted || (err instanceof Error && err.name === 'AbortError'))) {
    setPublishState(REVIEW_STATE);
    return;
  }

  // Typed classification — every state set below carries `reason`, and
  // the persisted attempt record stores the server code when one exists.
  const flow = toPublishFlowError(err);
  // Authored fallbacks carry a messageKey; server/transport words pass
  // through verbatim. Resolved once so every branch below shares it.
  const errorMessage = flow.messageKey ? t(flow.messageKey) : flow.message;

  // Detect stale-document conflicts from the publication endpoint (409
  // with DOCUMENT_VERSION_CONFLICT or DOCUMENT_HASH_CONFLICT). The
  // server rejected the publish because the document was edited on
  // another device since the client last saved. Show the conflict UI
  // with reload/duplicate options instead of a generic error — the
  // user must choose how to reconcile before retrying.
  if (!usedAsyncPublish && err instanceof ApiRequestError && err.status === 409) {
    const details = err.details as { code?: string; error?: string } | undefined;
    const conflictCode = details?.code;
    if (
      conflictCode === 'DOCUMENT_VERSION_CONFLICT'
      || conflictCode === 'DOCUMENT_HASH_CONFLICT'
    ) {
      setPublishState({
        tag: 'conflict',
        reason: 'document_conflict',
        message: details?.error ?? t('publish.conflictFallback'),
      });
      const conflictAttemptId = schedAttemptId || attemptId;
      if (publicationRequestStarted && conflictAttemptId) {
        void updatePublicationAttemptState(conflictAttemptId, {
          state: 'failed',
          failureCode: publishFailureCode(flow),
          lastCheckedAt: new Date().toISOString(),
        }, accountScope);
      }
      // Clear the server doc meta so the next attempt re-fetches the
      // current server state instead of reusing stale lock_version/hash.
      serverDocMetaRef.current = null;
      CreatorAnalytics.publishError(document.type, `Conflict: ${conflictCode}`);
      return;
    }
  }

  // Async publish terminal failure — the worker reported the
  // publication failed. Surface the server's reason; a retry creates
  // a fresh immediate schedule (the schedule endpoint cancels any
  // superseded pending row, so this can't double-publish).
  if (flow.reason === 'publication_failed') {
    setPublishState({
      tag: 'error',
      reason: flow.reason,
      // The worker's own reason wins (messageKey only exists when the
      // server sent none); errorMessage already resolved it.
      message: errorMessage,
      canRetry: true,
      canSaveDraft: true,
    });
    if (publicationRequestStarted && attemptId) {
      void updatePublicationAttemptState(attemptId, {
        state: 'failed',
        failureCode: publishFailureCode(flow),
        lastCheckedAt: new Date().toISOString(),
      }, accountScope);
    }
    CreatorAnalytics.publishError(document.type, flow.reason);
    return;
  }

  // Async publish timeout — the schedule row exists on the server and
  // may still complete. This is an unknown outcome, not a failure:
  // surface the schedule-check reconciliation and let the server's
  // push notification cover late completion.
  if (flow.reason === 'publication_timeout') {
    // Record the ambiguous outcome before returning. The write is
    // fire-and-forget: persistence is best-effort, so a persistence failure
    // must not be allowed to turn the outcome into a failure or a success.
    // Startup reconciliation remains the authority for a stale 'sending' row.
    const timedOutAttemptId = schedAttemptId || attemptId;
    if (publicationRequestStarted && timedOutAttemptId) {
      void updatePublicationAttemptState(timedOutAttemptId, {
        state: 'unknown',
        failureCode: 'PUBLICATION_TIMEOUT',
        lastCheckedAt: new Date().toISOString(),
      }, accountScope);
    }
    setPublishState({
      tag: 'scheduleUnknown',
      reason: flow.reason,
      // A plain timeout and a server-reported-but-unverified publication
      // carry different messageKeys; never replace either with invented copy.
      detail: flow.messageKey ? t(flow.messageKey) : t('publish.stillProcessing'),
    });
    CreatorAnalytics.publishUnknown(document.type);
    return;
  }

  // Once a write has left the device, a dropped response is ambiguous:
  // the backend may have committed it. Never call that failure or success.
  // Async publish also performs reads after enqueuing. A rejected poll does
  // not prove the earlier schedule POST failed, even when it is a 4xx.
  const isUnknown = publicationRequestStarted && (usedAsyncPublish || !isDefinitivePublishRejection(err));
  // Distinguish schedule unknown from publish unknown so the UI
  // offers the correct reconciliation action ("Check schedule" vs
  // "Check publish result") and analytics can separate the two.
  // The async publish-now path reconciles through the schedule
  // endpoint (its attempt is stored with commandType 'schedule').
  const isSchedule = !!document.metadata.scheduledFor || usedAsyncPublish;
  if (isUnknown) {
    setPublishState({
      tag: isSchedule ? 'scheduleUnknown' : 'unknown',
      reason: flow.reason,
      // A dropped response is a connectivity fact, not the server's words —
      // say that plainly instead of surfacing the transport error verbatim.
      detail: flow.reason === 'network' ? t('publish.networkUnknownDetail') : t('publish.retryUnconfirmed'),
    });
  } else {
    setPublishState({
      tag: 'error',
      reason: flow.reason,
      message: errorMessage,
      canRetry: true,
      canSaveDraft: true,
    });
  }
  // Update the persisted attempt: definitive failure → 'failed',
  // network error → leave as 'sending' (becomes 'unknown' after
  // the threshold in reconcilePublicationAttempts).
  if (publicationRequestStarted) {
    // Async publish-now persists its attempt under `attemptId` (with
    // commandType 'schedule') — schedAttemptId is only populated on
    // the scheduled-for path. Fall back so failures are recorded.
    const failedAttemptId = isSchedule ? (schedAttemptId || attemptId) : attemptId;
    if (failedAttemptId && !isUnknown) {
      void updatePublicationAttemptState(failedAttemptId, {
        state: 'failed',
        failureCode: publishFailureCode(flow),
        lastCheckedAt: new Date().toISOString(),
      }, accountScope);
    }
  }
  if (isUnknown) {
    if (isSchedule) {
      CreatorAnalytics.scheduleUnknown(document.type);
    } else {
      CreatorAnalytics.publishUnknown(document.type);
    }
  }
  CreatorAnalytics.publishError(document.type, flow.reason);
}
