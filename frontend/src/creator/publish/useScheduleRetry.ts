// ── Schedule retry ─────────────────────────────────────────────────
// Retry scheduling after a failure. With the server-owned schedule,
// this re-creates the schedule row (the old row was cancelled on
// retry). Extracted verbatim from useCreatorPublishWorkflow.ts —
// the attempt ID is generated per call and persisted before sending,
// exactly as in the original handler.
import { useCallback, type MutableRefObject } from 'react';
import { withSpring, type SharedValue } from 'react-native-reanimated';
import { schedulePublication } from '../../services/creatorPublicationsApi';
import type { PublishCommand } from '../../services/creatorPublicationsApi';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import {
  PublicationAttemptPendingError,
  savePublicationAttempt,
  updatePublicationAttemptState,
} from './publicationAttemptStore';
import { CreatorAnalytics } from '../shared/creatorAnalytics';
import type { CreatorDocument } from '../core/projectStore/composition';
import type { useHaptic } from '../../hooks/useHaptic';
import type { useMotionConfig } from '../../hooks/useMotionConfig';
import {
  buildPublishCommand,
  generatePublicationAttemptId,
  type PublishState } from './publishWorkflowShared';
import { isDefinitivePublishRejection, publishFailureCode, toPublishFlowError } from './publishErrors';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent } from '../../lib/accountScope';

export interface ScheduleRetryParams {
  document: CreatorDocument;
  serverDocMetaRef: MutableRefObject<CreatorDocumentSaveResult | null>;
  haptic: ReturnType<typeof useHaptic>;
  reduceMotion: boolean;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  progressWidth: SharedValue<number>;
  setPublishState: (state: PublishState) => void;
  setScheduleAttemptId: (id: string) => void;
  updateMetadataLive: (updates: Partial<CreatorDocument['metadata']> | ((current: CreatorDocument['metadata']) => Partial<CreatorDocument['metadata']> | null)) => void;
  /** The theme the author is composing in; the published frame's sticker chrome follows it. */
  chromeTheme: 'dark' | 'light';
  currentUserId: string | null;
  isCurrentEditor: () => boolean;
}

export function useScheduleRetry({
  document,
  serverDocMetaRef,
  haptic,
  reduceMotion,
  spring,
  progressWidth,
  setPublishState,
  setScheduleAttemptId,
  updateMetadataLive,
  chromeTheme,
  currentUserId,
  isCurrentEditor }: ScheduleRetryParams) {
  const { t } = useAppTranslation('creator');

  // Retry scheduling after a failure. With the new server-owned schedule,
  // this re-creates the schedule row (the old row was cancelled on retry).
  const handleRetrySchedule = useCallback(async () => {
    const scope = getAccountScope();
    const isCurrent = () => isCurrentEditor() && isAccountScopeCurrent(scope) && scope.ownerId === currentUserId && !!currentUserId;
    if (!isCurrent()) return;
    if (!document.metadata.scheduledFor) return;
    const serverMeta = serverDocMetaRef.current;
    if (!serverMeta) {
      setPublishState({ tag: 'scheduleFailed', reason: 'validation', error: t('publish.scheduleMetaMissing') });
      return;
    }
    haptic.medium();
    setPublishState({ tag: 'publishing' });
    progressWidth.value = reduceMotion ? 0.8 : withSpring(0.8, spring.entrance);
    let scheduleRequestStarted = false;
    const schedAttemptId = generatePublicationAttemptId();
    setScheduleAttemptId(schedAttemptId);
    try {
      // Build the same publish command via the shared pure builder so
      // the schedule retry's media contract is identical to the initial
      // schedule and publish-now paths.
      const retryCommand = JSON.parse(JSON.stringify(
        buildPublishCommand(document, serverMeta, chromeTheme),
      )) as PublishCommand;

      // Persist the schedule attempt before sending so unknown-outcome
      // recovery can resolve it.
      await savePublicationAttempt({
        attemptId: schedAttemptId,
        documentId: document.id,
        expectedHash: serverMeta.documentHash,
        destination: retryCommand.destination,
        state: 'sending',
        requestStartedAt: new Date().toISOString(),
        lastCheckedAt: null,
        targetId: null,
        failureCode: null,
        commandType: 'schedule',
        replayRequest: {
          kind: 'schedule',
          dueAt: document.metadata.scheduledFor,
          timezone: 'UTC',
          immediate: false,
          publishCommand: retryCommand,
        },
        // Genuine scheduled post — feeds label the committed outcome
        // "Scheduled", never "Published".
        scheduledFor: document.metadata.scheduledFor ?? null,
      }, scope);
      if (!isCurrent()) return;

      scheduleRequestStarted = true;
      const receipt = await schedulePublication(document.id, {
        dueAt: document.metadata.scheduledFor,
        publishCommand: retryCommand,
        idempotencyKey: schedAttemptId });
      if (!isCurrent()) return;
      if (!receipt.ok || receipt.documentId !== document.id || !receipt.scheduleId || !receipt.dueAt) {
        setPublishState({ tag: 'scheduleUnknown', reason: 'publication_pending', detail: t('publish.retryUnconfirmed') });
        return;
      }

      // Update the persisted schedule attempt to committed.
      await updatePublicationAttemptState(schedAttemptId, {
        state: 'committed',
        lastCheckedAt: new Date().toISOString(),
      }, scope);
      if (!isCurrent()) return;

      progressWidth.value = reduceMotion ? 1 : withSpring(1, spring.success);
      setPublishState({ tag: 'scheduled', dueAt: document.metadata.scheduledFor });
      CreatorAnalytics.publishSuccess(document.type, `scheduled:${document.id}`);
      // Schedule intent is server-owned now — clear it so a later publish
      // doesn't silently re-schedule.
      updateMetadataLive((current) => current.scheduledFor === document.metadata.scheduledFor ? { scheduledFor: undefined } : null);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      if (err instanceof PublicationAttemptPendingError) {
        const pending = err.attempt;
        if (pending.commandType === 'schedule') {
          setScheduleAttemptId(pending.attemptId);
          setPublishState({ tag: 'scheduleUnknown', reason: 'publication_pending', detail: t('publish.previousAttemptPending') });
        } else {
          setPublishState({ tag: 'unknown', reason: 'publication_pending', detail: t('publish.previousAttemptPending') });
        }
        return;
      }
      const flow = toPublishFlowError(err);
      // Authored fallbacks carry a key; server/transport words pass through.
      const msg = flow.messageKey ? t(flow.messageKey) : flow.message;
      const isUnknown = scheduleRequestStarted && !isDefinitivePublishRejection(err);
      if (isUnknown) {
        setPublishState({ tag: 'scheduleUnknown', reason: flow.reason, detail: flow.reason === 'network' ? msg : t('publish.retryUnconfirmed') });
        CreatorAnalytics.scheduleUnknown(document.type);
      } else {
        setPublishState({ tag: 'scheduleFailed', reason: flow.reason, error: msg });
        void updatePublicationAttemptState(schedAttemptId, {
          state: 'failed',
          failureCode: publishFailureCode(flow),
          lastCheckedAt: new Date().toISOString(),
        }, scope);
      }
      CreatorAnalytics.publishError(document.type, `Schedule retry failed: ${flow.reason}`);
    }
  }, [document, haptic, reduceMotion, spring.entrance, spring.success, progressWidth, updateMetadataLive, serverDocMetaRef, setPublishState, setScheduleAttemptId, chromeTheme, currentUserId, isCurrentEditor, t]);

  return { handleRetrySchedule };
}
