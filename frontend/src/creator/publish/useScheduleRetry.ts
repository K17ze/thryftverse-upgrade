// ── Schedule retry ─────────────────────────────────────────────────
// Retry scheduling after a failure. With the server-owned schedule,
// this re-creates the schedule row (the old row was cancelled on
// retry). Extracted verbatim from useCreatorPublishWorkflow.ts —
// the attempt ID is generated per call and persisted before sending,
// exactly as in the original handler.
import { useCallback, type MutableRefObject } from 'react';
import { withSpring, type SharedValue } from 'react-native-reanimated';
import { schedulePublication } from '../../services/creatorPublicationsApi';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import {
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
import { publishFailureCode, toPublishFlowError } from './publishErrors';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ScheduleRetryParams {
  document: CreatorDocument;
  serverDocMetaRef: MutableRefObject<CreatorDocumentSaveResult | null>;
  haptic: ReturnType<typeof useHaptic>;
  reduceMotion: boolean;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  progressWidth: SharedValue<number>;
  setPublishState: (state: PublishState) => void;
  setScheduleAttemptId: (id: string) => void;
  updateMetadataLive: (updates: Partial<CreatorDocument['metadata']>) => void;
  /** The theme the author is composing in; the published frame's sticker chrome follows it. */
  chromeTheme: 'dark' | 'light';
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
  chromeTheme }: ScheduleRetryParams) {
  const { t } = useAppTranslation('creator');

  // Retry scheduling after a failure. With the new server-owned schedule,
  // this re-creates the schedule row (the old row was cancelled on retry).
  const handleRetrySchedule = useCallback(async () => {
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
      const retryCommand = buildPublishCommand(document, serverMeta, chromeTheme);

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
        // Genuine scheduled post — feeds label the committed outcome
        // "Scheduled", never "Published".
        scheduledFor: document.metadata.scheduledFor ?? null,
      });

      scheduleRequestStarted = true;
      await schedulePublication(document.id, {
        dueAt: document.metadata.scheduledFor,
        publishCommand: retryCommand,
        idempotencyKey: schedAttemptId });

      // Update the persisted schedule attempt to committed.
      await updatePublicationAttemptState(schedAttemptId, {
        state: 'committed',
        lastCheckedAt: new Date().toISOString(),
      });

      progressWidth.value = reduceMotion ? 1 : withSpring(1, spring.success);
      setPublishState({ tag: 'scheduled', dueAt: document.metadata.scheduledFor });
      CreatorAnalytics.publishSuccess(document.type, `scheduled:${document.id}`);
      // Schedule intent is server-owned now — clear it so a later publish
      // doesn't silently re-schedule.
      updateMetadataLive({ scheduledFor: undefined });
    } catch (err: unknown) {
      const flow = toPublishFlowError(err);
      // Authored fallbacks carry a key; server/transport words pass through.
      const msg = flow.messageKey ? t(flow.messageKey) : flow.message;
      const isUnknown = scheduleRequestStarted && flow.reason === 'network';
      if (isUnknown) {
        setPublishState({ tag: 'scheduleUnknown', reason: flow.reason, detail: msg });
        CreatorAnalytics.scheduleUnknown(document.type);
      } else {
        setPublishState({ tag: 'scheduleFailed', reason: flow.reason, error: msg });
        void updatePublicationAttemptState(schedAttemptId, {
          state: 'failed',
          failureCode: publishFailureCode(flow),
          lastCheckedAt: new Date().toISOString(),
        });
      }
      CreatorAnalytics.publishError(document.type, `Schedule retry failed: ${flow.reason}`);
    }
  }, [document, haptic, reduceMotion, spring.entrance, spring.success, progressWidth, updateMetadataLive, serverDocMetaRef, setPublishState, setScheduleAttemptId, chromeTheme, t]);

  return { handleRetrySchedule };
}
