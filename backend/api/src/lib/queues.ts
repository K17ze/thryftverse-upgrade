import { Queue, Worker } from 'bullmq';
import { Redis as IORedis } from 'ioredis';
import { config } from '../config.js';
import { recordBackgroundJob, recordBackgroundJobDuration } from './metrics.js';
import { logger } from './logger.js';
import { configureQueueRateLimits } from './queuePriorities.js';

export interface PushJobData {
  eventId: string;
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string | null;
  route?: Record<string, unknown> | null;
}

export interface AuctionSweepJobData {
  reason: 'interval' | 'manual';
}

export interface LiveLotSweepJobData {
  reason: 'interval' | 'manual';
}

export interface CoOwnOrderExpirySweepJobData {
  reason: 'interval' | 'manual';
}

export interface CoOwnAlertEvaluatorJobData {
  reason: 'interval' | 'manual';
}

export interface CoOwnDripExecutionJobData {
  reason: 'interval' | 'manual';
}

export interface CoOwnPortfolioSnapshotJobData {
  reason: 'scheduled' | 'manual';
}

export interface OnezeWithdrawalExecuteJobData {
  withdrawalId: string;
  initiatedBy: string;
  reason: 'threshold_queue' | 'manual_queue';
}

export interface OnezeMintReserveJobData {
  mintOperationId: string;
  initiatedBy: string;
  reason: 'webhook_confirmed' | 'manual_retry';
}

export interface ReconciliationJobData {
  reason: 'scheduled' | 'manual';
  runDate?: string;
}

export interface OutboxDrainJobData {
  reason: 'scheduled' | 'after_commit' | 'manual';
}

export interface RetentionSweepJobData {
  reason: 'scheduled' | 'manual';
}

export interface AnalyticsAggregationJobData {
  reason: 'scheduled' | 'manual';
}

export interface PushReceiptReconciliationJobData {
  reason: 'scheduled' | 'manual';
}

export interface ScheduledPublicationSweepJobData {
  reason: 'scheduled' | 'manual';
}

export interface ListingScheduleSweepJobData {
  reason: 'scheduled' | 'manual';
}

export interface MediaIngestReconcileJobData {
  reason: 'scheduled' | 'manual';
}

export interface MultipartSessionSweepJobData {
  reason: 'scheduled' | 'manual';
}

export interface OrphanUploadIntentSweepJobData {
  reason: 'scheduled' | 'manual';
}

export interface VerificationSlaSweepJobData {
  reason: 'scheduled' | 'manual';
  batchSize?: number;
}

export interface BackupExpiryJobData {
  reason: 'scheduled' | 'manual';
}

export interface SellerTrustRecomputeJobData {
  reason: 'scheduled' | 'manual';
}

export interface FeedbackEvaluationJobData {
  reason: 'scheduled' | 'manual';
}

export interface DsarExportJobData {
  requestId: string;
  userId: string;
  reason: 'scheduled' | 'manual';
}

export interface MediaIngestJobData {
  assetId: string;
  reason: string;
}

// ---------------------------------------------------------------------------
// Media embedding queue — offline, versioned embedding generation for
// approved media assets. Kept separate from media_ingest so embedding
// backfill volume never blocks derivative generation / moderation.
// ---------------------------------------------------------------------------

export interface MediaEmbeddingJobData {
  mediaAssetId: string;
  imageUrl: string;
  modelId: string;
  modelVersion: string;
  preprocessingVersion: string;
}

// ---------------------------------------------------------------------------
// Importer extraction intelligence queue — ML-assisted structured extraction
// from catalogue photos. Kept separate from catalog_import so extraction
// model latency never blocks the import saga. Every candidate is advisory
// until the seller accepts it through the revision-checked field-decision
// command. Model identity is server-owned; the job carries the runId and
// the server-selected model bundle.
// ---------------------------------------------------------------------------

export interface ImporterExtractionJobData {
  runId: string;
  itemId: string;
  mediaAssetId: string | null;
  modelBundleId: string;
  modelBundleVersion: string;
}

// ---------------------------------------------------------------------------
// Moderation triage queue — ML-assisted moderation triage with a
// human-in-the-loop gate. Kept separate from media_ingest so triage volume
// (which may call an external model) never blocks derivative generation.
// ---------------------------------------------------------------------------

export interface ModerationTriageJobData {
  mediaAssetId: string;
  modelId: string;
  modelVersion: string;
}

// ---------------------------------------------------------------------------
// Catalogue import queue — dedicated queue for network-heavy import jobs.
// Kept separate from infra_ops so import volume never blocks platform sweeps.
// ---------------------------------------------------------------------------

export interface CatalogImportDiscoveryJobData {
  batchId: string;
}

export interface CatalogImportHydrationJobData {
  batchId: string;
  itemId: string;
}

export interface CatalogImportMediaJobData {
  mediaId: string;
}

export interface CatalogImportNormalisationJobData {
  batchId: string;
  itemId: string;
}

export interface CatalogImportPublicationJobData {
  batchId: string;
}

export interface CatalogImportRetentionJobData {
  batchId: string;
}

export interface CatalogImportReconcileJobData {
  itemId: string;
  publicationKey: string;
}

// ---------------------------------------------------------------------------
// Agent run queue — durable execution of agent invocations. Decouples chat
// message creation from model latency: a 30-second provider timeout no
// longer blocks the message response. Each job carries the runId so the
// worker can load the pinned version, deployment, and trigger context from
// the agent_runs table.
// ---------------------------------------------------------------------------

export interface AgentRunJobData {
  runId: string;
  botId: string;
  conversationId: string;
  actorUserId: string;
  triggerMessageId: string | null;
  messageText: string;
}

// ---------------------------------------------------------------------------
// Search indexing queue — periodic full reindex of the listings search
// index (`search_index_sync` repeatable job). Kept separate from infra_ops
// so a multi-minute reindex never starves time-sensitive sweeps (auction
// end, outbox drain) on the concurrency-1 infra worker. Incremental
// per-listing updates bypass the queue entirely via syncSingleListing;
// this queue is the self-healing sweep that repairs index drift.
// ---------------------------------------------------------------------------

export interface SearchIndexSyncJobData {
  reason: 'scheduled' | 'manual';
}

// ---------------------------------------------------------------------------
// Vendor support-sync queue slot (infra_ops job name 'vendor_sync'). Drains
// support_vendor_outbox rows for one vendor — the outbox claim inside the
// handler owns the lease/reclaim semantics, so overlapping drains are safe.
// Producers enqueue vendor events via enqueueVendorEvent (support/
// vendorAdapter.ts) and may kick an immediate drain with
// enqueueVendorSyncJob; the periodic scheduler is the backstop.
// ---------------------------------------------------------------------------

export interface VendorSyncJobData {
  vendorName: string;
}

// ---------------------------------------------------------------------------
// Support agent turn queue — one job per customer message in an `ai_active`
// support conversation. The handler loads the conversation, classifies
// intent/risk, and either generates a cited AI reply or hands off to a human.
// Producers enqueue from POST /support/conversations/:id/messages.
// ---------------------------------------------------------------------------

export interface SupportAgentTurnJobData {
  conversationId: string;
  customerMessageId: string;
}

// ---------------------------------------------------------------------------
// Creator transcription queue — async Whisper STT over creator document
// video clips, materializing document-timeline caption cues.
// ---------------------------------------------------------------------------
export interface CreatorTranscriptionJobData {
  transcriptionId: string;
}

type CatalogImportJobData =
  | CatalogImportDiscoveryJobData
  | CatalogImportHydrationJobData
  | CatalogImportMediaJobData
  | CatalogImportNormalisationJobData
  | CatalogImportPublicationJobData
  | CatalogImportRetentionJobData
  | CatalogImportReconcileJobData;

type InfraJobData =
  | AuctionSweepJobData
  | LiveLotSweepJobData
  | CoOwnOrderExpirySweepJobData
  | CoOwnAlertEvaluatorJobData
  | CoOwnDripExecutionJobData
  | CoOwnPortfolioSnapshotJobData
  | OnezeWithdrawalExecuteJobData
  | OnezeMintReserveJobData
  | ReconciliationJobData
  | OutboxDrainJobData
  | RetentionSweepJobData
  | AnalyticsAggregationJobData
  | PushReceiptReconciliationJobData
  | ScheduledPublicationSweepJobData
  | ListingScheduleSweepJobData
  | BackupExpiryJobData
  | DsarExportJobData
  | SellerTrustRecomputeJobData
  | FeedbackEvaluationJobData
  | MediaIngestReconcileJobData
  | MultipartSessionSweepJobData
  | OrphanUploadIntentSweepJobData
  | VerificationSlaSweepJobData
  | VendorSyncJobData;

interface QueueHandlers {
  handlePushJob: (job: PushJobData) => Promise<void>;
  handleAuctionSweepJob: (job: AuctionSweepJobData) => Promise<void>;
  handleLiveLotSweepJob: (job: LiveLotSweepJobData) => Promise<void>;
  handleCoOwnOrderExpirySweepJob: (job: CoOwnOrderExpirySweepJobData) => Promise<void>;
  handleCoOwnAlertEvaluatorJob: (job: CoOwnAlertEvaluatorJobData) => Promise<void>;
  handleCoOwnDripExecutionJob: (job: CoOwnDripExecutionJobData) => Promise<void>;
  handleCoOwnPortfolioSnapshotJob: (job: CoOwnPortfolioSnapshotJobData) => Promise<void>;
  handleOnezeWithdrawalExecuteJob: (job: OnezeWithdrawalExecuteJobData) => Promise<void>;
  handleOnezeMintReserveJob: (job: OnezeMintReserveJobData) => Promise<void>;
  handleReconciliationJob: (job: ReconciliationJobData) => Promise<void>;
  handleOutboxDrainJob: (job: OutboxDrainJobData) => Promise<void>;
  handleRetentionSweepJob: (job: RetentionSweepJobData) => Promise<void>;
  handleAnalyticsAggregationJob: (job: AnalyticsAggregationJobData) => Promise<void>;
  handlePushReceiptReconciliationJob: (job: PushReceiptReconciliationJobData) => Promise<void>;
  handleScheduledPublicationSweepJob: (job: ScheduledPublicationSweepJobData) => Promise<void>;
  // Optional so the API's inline worker set compiles without redeclaring
  // it — the dispatch below falls back to the real handler via dynamic
  // import (same pattern as the search-indexing handler) so the
  // listing_schedule_sweep job drains in both run modes.
  handleListingScheduleSweepJob?: (job: ListingScheduleSweepJobData) => Promise<void>;
  handleBackupExpiryJob: (job: BackupExpiryJobData) => Promise<void>;
  handleDsarExportJob: (job: DsarExportJobData) => Promise<void>;
  handleSellerTrustRecomputeJob: (job: SellerTrustRecomputeJobData) => Promise<void>;
  handleFeedbackEvaluationJob: (job: FeedbackEvaluationJobData) => Promise<void>;
  handleMediaIngestReconcileJob: (job: MediaIngestReconcileJobData) => Promise<void>;
  handleMultipartSessionSweepJob: (job: MultipartSessionSweepJobData) => Promise<void>;
  handleOrphanUploadIntentSweepJob: (job: OrphanUploadIntentSweepJobData) => Promise<void>;
  handleVerificationSlaSweepJob: (job: VerificationSlaSweepJobData) => Promise<void>;
  handleMediaIngestJob: (job: MediaIngestJobData) => Promise<void>;
  handleMediaEmbeddingJob: (job: MediaEmbeddingJobData) => Promise<void>;
  handleModerationTriageJob: (job: ModerationTriageJobData) => Promise<void>;
  handleImporterExtractionJob: (job: ImporterExtractionJobData) => Promise<void>;
  handleCatalogImportDiscoveryJob: (job: CatalogImportDiscoveryJobData) => Promise<void>;
  handleCatalogImportHydrationJob: (job: CatalogImportHydrationJobData) => Promise<void>;
  handleCatalogImportMediaJob: (job: CatalogImportMediaJobData) => Promise<void>;
  handleCatalogImportNormalisationJob: (job: CatalogImportNormalisationJobData) => Promise<void>;
  handleCatalogImportPublicationJob: (job: CatalogImportPublicationJobData) => Promise<void>;
  handleCatalogImportRetentionJob: (job: CatalogImportRetentionJobData) => Promise<void>;
  handleCatalogImportReconcileJob: (job: CatalogImportReconcileJobData) => Promise<void>;
  handleAgentRunJob: (job: AgentRunJobData) => Promise<void>;
  // Optional so the API's inline worker set compiles without redeclaring
  // it — the worker falls back to the real handler via dynamic import
  // (same pattern as the search-indexing handler) so the support_agent_turns
  // queue drains in both run modes.
  handleSupportAgentTurnJob?: (job: SupportAgentTurnJobData) => Promise<void>;
  // Optional so the API's inline worker set compiles without redeclaring
  // it — the worker falls back to the real handler via dynamic import
  // (same pattern as the search-indexing handler) so the vendor_sync job
  // drains in both run modes.
  handleVendorSyncJob?: (job: VendorSyncJobData) => Promise<void>;
  // Optional so the API process can start its inline worker set without
  // redeclaring it — the worker falls back to the real handler via dynamic
  // import (same pattern as the agent-run handler in index.ts) so the
  // search_indexing queue is drained in both run modes.
  handleSearchIndexSyncJob?: (job: SearchIndexSyncJobData) => Promise<void>;
  // Optional like handleSearchIndexSyncJob: the API's inline worker set
  // compiles without redeclaring it; the worker falls back to a dynamic
  // import of the real handler so the queue drains in both run modes.
  handleCreatorTranscriptionJob?: (job: CreatorTranscriptionJobData) => Promise<void>;
}

export interface BackgroundJobLogger {
  info: (obj: Record<string, unknown>, msg?: string) => void;
  error: (obj: Record<string, unknown>, msg?: string) => void;
  warn: (obj: Record<string, unknown>, msg?: string) => void;
}

let workerLogger: BackgroundJobLogger | null = null;

function logJobEvent(
  level: 'info' | 'error' | 'warn',
  obj: Record<string, unknown>,
  msg?: string,
): void {
  if (workerLogger) {
    workerLogger[level](obj, msg);
  } else {
    const payload = msg ? { ...obj, msg } : obj;
    if (level === 'error') {
      logger.error(payload, '[queues]');
    } else if (level === 'warn') {
      logger.warn(payload, '[queues]');
    } else {
      logger.info(payload, '[queues]');
    }
  }
}

const queueConnection = new IORedis(config.redisQueueUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy: (times) => Math.min(times * 500, 5000),
});
queueConnection.on('error', (err) => {
  logger.warn({ err: err.message }, '[queues] queueConnection redis error');
});

const workerConnection = new IORedis(config.redisQueueUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy: (times) => Math.min(times * 500, 5000),
});
workerConnection.on('error', (err) => {
  logger.warn({ err: err.message }, '[queues] workerConnection redis error');
});

const PUSH_QUEUE_NAME = 'push_notifications';
const INFRA_QUEUE_NAME = 'infra_ops';
const MEDIA_INGEST_QUEUE_NAME = 'media_ingest';
const CATALOG_IMPORT_QUEUE_NAME = 'catalog_import';
const MEDIA_EMBEDDING_QUEUE_NAME = 'media_embedding';
const MODERATION_TRIAGE_QUEUE_NAME = 'moderation_triage';
const IMPORTER_EXTRACTION_QUEUE_NAME = 'importer_extraction';
const SEARCH_INDEXING_QUEUE_NAME = 'search_indexing';
const CREATOR_TRANSCRIPTION_QUEUE_NAME = 'creator_transcription';
export const AGENT_RUN_QUEUE_NAME = 'agent-runs';
export const AGENT_RUN_DLQ_NAME = 'agent-runs-dlq';
export const SUPPORT_AGENT_TURN_QUEUE_NAME = 'support_agent_turns';
const SUPPORT_AGENT_TURN_DLQ_NAME = `${SUPPORT_AGENT_TURN_QUEUE_NAME}-dlq`;
const PUSH_DLQ_NAME = `${PUSH_QUEUE_NAME}-dlq`;
const INFRA_DLQ_NAME = `${INFRA_QUEUE_NAME}-dlq`;
const MEDIA_INGEST_DLQ_NAME = `${MEDIA_INGEST_QUEUE_NAME}-dlq`;
const CATALOG_IMPORT_DLQ_NAME = `${CATALOG_IMPORT_QUEUE_NAME}-dlq`;
const MEDIA_EMBEDDING_DLQ_NAME = `${MEDIA_EMBEDDING_QUEUE_NAME}-dlq`;
const MODERATION_TRIAGE_DLQ_NAME = `${MODERATION_TRIAGE_QUEUE_NAME}-dlq`;
const IMPORTER_EXTRACTION_DLQ_NAME = `${IMPORTER_EXTRACTION_QUEUE_NAME}-dlq`;
const SEARCH_INDEXING_DLQ_NAME = `${SEARCH_INDEXING_QUEUE_NAME}-dlq`;
const CREATOR_TRANSCRIPTION_DLQ_NAME = `${CREATOR_TRANSCRIPTION_QUEUE_NAME}-dlq`;
const DLQ_RETENTION_SECONDS = 7 * 24 * 60 * 60;

export const QUEUE_DLQ_MAP: Record<string, string> = {
  [PUSH_QUEUE_NAME]: PUSH_DLQ_NAME,
  [INFRA_QUEUE_NAME]: INFRA_DLQ_NAME,
  [MEDIA_INGEST_QUEUE_NAME]: MEDIA_INGEST_DLQ_NAME,
  [CATALOG_IMPORT_QUEUE_NAME]: CATALOG_IMPORT_DLQ_NAME,
  [MEDIA_EMBEDDING_QUEUE_NAME]: MEDIA_EMBEDDING_DLQ_NAME,
  [IMPORTER_EXTRACTION_QUEUE_NAME]: IMPORTER_EXTRACTION_DLQ_NAME,
  [SEARCH_INDEXING_QUEUE_NAME]: SEARCH_INDEXING_DLQ_NAME,
  [CREATOR_TRANSCRIPTION_QUEUE_NAME]: CREATOR_TRANSCRIPTION_DLQ_NAME,
  [AGENT_RUN_QUEUE_NAME]: AGENT_RUN_DLQ_NAME,
  [SUPPORT_AGENT_TURN_QUEUE_NAME]: SUPPORT_AGENT_TURN_DLQ_NAME,
};

const pushQueue = new Queue<PushJobData>(PUSH_QUEUE_NAME, {
  connection: queueConnection,
});

const infraQueue = new Queue<InfraJobData>(INFRA_QUEUE_NAME, {
  connection: queueConnection,
});

const pushDlq = new Queue<PushJobData>(PUSH_DLQ_NAME, {
  connection: queueConnection,
});

const infraDlq = new Queue<InfraJobData>(INFRA_DLQ_NAME, {
  connection: queueConnection,
});

const mediaIngestQueue = new Queue<MediaIngestJobData>(MEDIA_INGEST_QUEUE_NAME, {
  connection: queueConnection,
});

const mediaIngestDlq = new Queue<MediaIngestJobData>(MEDIA_INGEST_DLQ_NAME, {
  connection: queueConnection,
});

const catalogImportQueue = new Queue<CatalogImportJobData>(CATALOG_IMPORT_QUEUE_NAME, {
  connection: queueConnection,
});

const catalogImportDlq = new Queue<CatalogImportJobData>(CATALOG_IMPORT_DLQ_NAME, {
  connection: queueConnection,
});

const mediaEmbeddingQueue = new Queue<MediaEmbeddingJobData>(MEDIA_EMBEDDING_QUEUE_NAME, {
  connection: queueConnection,
});

const mediaEmbeddingDlq = new Queue<MediaEmbeddingJobData>(MEDIA_EMBEDDING_DLQ_NAME, {
  connection: queueConnection,
});

const moderationTriageQueue = new Queue<ModerationTriageJobData>(MODERATION_TRIAGE_QUEUE_NAME, {
  connection: queueConnection,
});

const moderationTriageDlq = new Queue<ModerationTriageJobData>(MODERATION_TRIAGE_DLQ_NAME, {
  connection: queueConnection,
});

const importerExtractionQueue = new Queue<ImporterExtractionJobData>(IMPORTER_EXTRACTION_QUEUE_NAME, {
  connection: queueConnection,
});

const importerExtractionDlq = new Queue<ImporterExtractionJobData>(IMPORTER_EXTRACTION_DLQ_NAME, {
  connection: queueConnection,
});

const searchIndexingQueue = new Queue<SearchIndexSyncJobData>(SEARCH_INDEXING_QUEUE_NAME, {
  connection: queueConnection,
});

const searchIndexingDlq = new Queue<SearchIndexSyncJobData>(SEARCH_INDEXING_DLQ_NAME, {
  connection: queueConnection,
});

const creatorTranscriptionQueue = new Queue<CreatorTranscriptionJobData>(CREATOR_TRANSCRIPTION_QUEUE_NAME, {
  connection: queueConnection,
});

const creatorTranscriptionDlq = new Queue<CreatorTranscriptionJobData>(CREATOR_TRANSCRIPTION_DLQ_NAME, {
  connection: queueConnection,
});

export const agentRunQueue = new Queue<AgentRunJobData>(AGENT_RUN_QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  },
});

export const agentRunDlq = new Queue<AgentRunJobData>(AGENT_RUN_DLQ_NAME, {
  connection: queueConnection,
});

export const supportAgentTurnQueue = new Queue<SupportAgentTurnJobData>(SUPPORT_AGENT_TURN_QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2_000 },
    removeOnComplete: { count: 500 },
    removeOnFail: { count: 1_000 },
  },
});

export const supportAgentTurnDlq = new Queue<SupportAgentTurnJobData>(SUPPORT_AGENT_TURN_DLQ_NAME, {
  connection: queueConnection,
});

export const dlqQueues: Record<string, Queue> = {
  [PUSH_DLQ_NAME]: pushDlq,
  [INFRA_DLQ_NAME]: infraDlq,
  [MEDIA_INGEST_DLQ_NAME]: mediaIngestDlq,
  [CATALOG_IMPORT_DLQ_NAME]: catalogImportDlq,
  [MEDIA_EMBEDDING_DLQ_NAME]: mediaEmbeddingDlq,
  [MODERATION_TRIAGE_DLQ_NAME]: moderationTriageDlq,
  [IMPORTER_EXTRACTION_DLQ_NAME]: importerExtractionDlq,
  [SEARCH_INDEXING_DLQ_NAME]: searchIndexingDlq,
  [CREATOR_TRANSCRIPTION_DLQ_NAME]: creatorTranscriptionDlq,
  [AGENT_RUN_DLQ_NAME]: agentRunDlq,
  [SUPPORT_AGENT_TURN_DLQ_NAME]: supportAgentTurnDlq,
};

export const mainQueues: Record<string, Queue> = {
  [PUSH_QUEUE_NAME]: pushQueue,
  [INFRA_QUEUE_NAME]: infraQueue,
  [MEDIA_INGEST_QUEUE_NAME]: mediaIngestQueue,
  [CATALOG_IMPORT_QUEUE_NAME]: catalogImportQueue,
  [MEDIA_EMBEDDING_QUEUE_NAME]: mediaEmbeddingQueue,
  [MODERATION_TRIAGE_QUEUE_NAME]: moderationTriageQueue,
  [IMPORTER_EXTRACTION_QUEUE_NAME]: importerExtractionQueue,
  [SEARCH_INDEXING_QUEUE_NAME]: searchIndexingQueue,
  [CREATOR_TRANSCRIPTION_QUEUE_NAME]: creatorTranscriptionQueue,
  [AGENT_RUN_QUEUE_NAME]: agentRunQueue,
  [SUPPORT_AGENT_TURN_QUEUE_NAME]: supportAgentTurnQueue,
};

function moveToDlq(
  dlq: Queue,
  queueName: string,
  job: { id?: string; name: string; data: unknown; opts?: { attempts?: number } },
  err: unknown,
): void {
  const maxAttempts = job.opts?.attempts ?? 1;
  const attemptsMade = (job as { attemptsMade?: number }).attemptsMade ?? maxAttempts;
  if (attemptsMade < maxAttempts) {
    return;
  }

  void dlq
    .add(job.name, job.data as Record<string, unknown>, {
      jobId: job.id,
      removeOnFail: { age: DLQ_RETENTION_SECONDS, count: 10_000 },
      removeOnComplete: true,
    })
    .then(() => {
      logJobEvent(
        'error',
        { queue: queueName, dlq: dlq.name, job: job.name, jobId: job.id, err },
        'job_moved_to_dlq',
      );
    })
    .catch((dlqErr) => {
      logJobEvent(
        'error',
        { queue: queueName, job: job.name, jobId: job.id, err: dlqErr },
        'failed_to_move_job_to_dlq',
      );
    });
}

let pushWorker: Worker<PushJobData> | null = null;
let infraWorker: Worker<InfraJobData> | null = null;
let mediaIngestWorker: Worker<MediaIngestJobData> | null = null;
let catalogImportWorker: Worker<CatalogImportJobData> | null = null;
let mediaEmbeddingWorker: Worker<MediaEmbeddingJobData> | null = null;
let moderationTriageWorker: Worker<ModerationTriageJobData> | null = null;
let importerExtractionWorker: Worker<ImporterExtractionJobData> | null = null;
let agentRunWorker: Worker<AgentRunJobData> | null = null;
let supportAgentTurnWorker: Worker<SupportAgentTurnJobData> | null = null;
let searchIndexingWorker: Worker<SearchIndexSyncJobData> | null = null;
let creatorTranscriptionWorker: Worker<CreatorTranscriptionJobData> | null = null;

export function startBackgroundWorkers(
  handlers: QueueHandlers,
  logger?: BackgroundJobLogger,
): void {
  if (logger) {
    workerLogger = logger;
  }

  if (!pushWorker) {
    pushWorker = new Worker<PushJobData>(
      PUSH_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: PUSH_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handlePushJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: PUSH_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: PUSH_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: PUSH_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: PUSH_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: PUSH_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: PUSH_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 6,
        limiter: configureQueueRateLimits()[PUSH_QUEUE_NAME],
      }
    );
    pushWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'pushWorker error');
    });
    pushWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(pushDlq, PUSH_QUEUE_NAME, job, err);
      }
    });
  }

  if (!infraWorker) {
    infraWorker = new Worker<InfraJobData>(
      INFRA_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: INFRA_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          if (job.name === 'auction_sweep') {
            await handlers.handleAuctionSweepJob(job.data as AuctionSweepJobData);
          } else if (job.name === 'live_lot_sweep') {
            await handlers.handleLiveLotSweepJob(job.data as LiveLotSweepJobData);
          } else if (job.name === 'coown_order_expiry_sweep') {
            await handlers.handleCoOwnOrderExpirySweepJob(job.data as CoOwnOrderExpirySweepJobData);
          } else if (job.name === 'coown_alert_evaluator') {
            await handlers.handleCoOwnAlertEvaluatorJob(job.data as CoOwnAlertEvaluatorJobData);
          } else if (job.name === 'coown_drip_execution') {
            await handlers.handleCoOwnDripExecutionJob(job.data as CoOwnDripExecutionJobData);
          } else if (job.name === 'coown_portfolio_snapshot') {
            await handlers.handleCoOwnPortfolioSnapshotJob(job.data as CoOwnPortfolioSnapshotJobData);
          } else if (job.name === 'oneze_withdraw_execute') {
            await handlers.handleOnezeWithdrawalExecuteJob(job.data as OnezeWithdrawalExecuteJobData);
          } else if (job.name === 'oneze_mint_reserve_allocate') {
            await handlers.handleOnezeMintReserveJob(job.data as OnezeMintReserveJobData);
          } else if (job.name === 'reconciliation_run') {
            await handlers.handleReconciliationJob(job.data as ReconciliationJobData);
          } else if (job.name === 'domain_outbox_drain') {
            await handlers.handleOutboxDrainJob(job.data as OutboxDrainJobData);
          } else if (job.name === 'retention_sweep') {
            await handlers.handleRetentionSweepJob(job.data as RetentionSweepJobData);
          } else if (job.name === 'analytics_aggregation') {
            await handlers.handleAnalyticsAggregationJob(job.data as AnalyticsAggregationJobData);
          } else if (job.name === 'push_receipt_reconciliation') {
            await handlers.handlePushReceiptReconciliationJob(job.data as PushReceiptReconciliationJobData);
          } else if (job.name === 'scheduled_publication_sweep') {
            await handlers.handleScheduledPublicationSweepJob(job.data as ScheduledPublicationSweepJobData);
          } else if (job.name === 'listing_schedule_sweep') {
            const handleListingScheduleSweep = handlers.handleListingScheduleSweepJob
              ?? (async (j: ListingScheduleSweepJobData) => {
                const { sweepScheduledListings } = await import(
                  '../workers/handlers/listingScheduleHandler.js'
                );
                await sweepScheduledListings(j.reason);
              });
            await handleListingScheduleSweep(job.data as ListingScheduleSweepJobData);
          } else if (job.name === 'backup_expiry_check') {
            await handlers.handleBackupExpiryJob(job.data as BackupExpiryJobData);
          } else if (job.name === 'dsar_export') {
            await handlers.handleDsarExportJob(job.data as DsarExportJobData);
          } else if (job.name === 'seller_trust_recompute') {
            await handlers.handleSellerTrustRecomputeJob(job.data as SellerTrustRecomputeJobData);
          } else if (job.name === 'feedback_evaluation') {
            await handlers.handleFeedbackEvaluationJob(job.data as FeedbackEvaluationJobData);
          } else if (job.name === 'media_ingest_reconcile') {
            await handlers.handleMediaIngestReconcileJob(job.data as MediaIngestReconcileJobData);
          } else if (job.name === 'multipart_session_sweep') {
            await handlers.handleMultipartSessionSweepJob(job.data as MultipartSessionSweepJobData);
          } else if (job.name === 'orphan_upload_intent_sweep') {
            await handlers.handleOrphanUploadIntentSweepJob(job.data as OrphanUploadIntentSweepJobData);
          } else if (job.name === 'verification_sla_sweep') {
            await handlers.handleVerificationSlaSweepJob(job.data as VerificationSlaSweepJobData);
          } else if (job.name === 'vendor_sync') {
            const handleVendorSync = handlers.handleVendorSyncJob
              ?? (await import('../workers/handlers/vendorSyncHandler.js')).processVendorSyncJob;
            await handleVendorSync(job.data as VendorSyncJobData);
          }

          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: INFRA_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: INFRA_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: INFRA_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: INFRA_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: INFRA_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: INFRA_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 1,
      }
    );
    infraWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'infraWorker error');
    });
    infraWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(infraDlq, INFRA_QUEUE_NAME, job, err);
      }
    });
  }

  if (!mediaIngestWorker) {
    mediaIngestWorker = new Worker<MediaIngestJobData>(
      MEDIA_INGEST_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: MEDIA_INGEST_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handleMediaIngestJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MEDIA_INGEST_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: MEDIA_INGEST_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: MEDIA_INGEST_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MEDIA_INGEST_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: MEDIA_INGEST_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: MEDIA_INGEST_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 2,
      }
    );
    mediaIngestWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'mediaIngestWorker error');
    });
    mediaIngestWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(mediaIngestDlq, MEDIA_INGEST_QUEUE_NAME, job, err);
      }
    });
  }

  if (!catalogImportWorker) {
    catalogImportWorker = new Worker<CatalogImportJobData>(
      CATALOG_IMPORT_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: CATALOG_IMPORT_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          if (job.name === 'catalog_import_discover') {
            await handlers.handleCatalogImportDiscoveryJob(job.data as CatalogImportDiscoveryJobData);
          } else if (job.name === 'catalog_import_hydrate') {
            await handlers.handleCatalogImportHydrationJob(job.data as CatalogImportHydrationJobData);
          } else if (job.name === 'catalog_import_media') {
            await handlers.handleCatalogImportMediaJob(job.data as CatalogImportMediaJobData);
          } else if (job.name === 'catalog_import_normalise') {
            await handlers.handleCatalogImportNormalisationJob(job.data as CatalogImportNormalisationJobData);
          } else if (job.name === 'catalog_import_publish') {
            await handlers.handleCatalogImportPublicationJob(job.data as CatalogImportPublicationJobData);
          } else if (job.name === 'catalog_import_retention') {
            await handlers.handleCatalogImportRetentionJob(job.data as CatalogImportRetentionJobData);
          } else if (job.name === 'catalog_import_reconcile') {
            await handlers.handleCatalogImportReconcileJob(job.data as CatalogImportReconcileJobData);
          }

          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: CATALOG_IMPORT_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: CATALOG_IMPORT_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: CATALOG_IMPORT_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: CATALOG_IMPORT_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: CATALOG_IMPORT_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: CATALOG_IMPORT_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 4,
      }
    );
    catalogImportWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'catalogImportWorker error');
    });
    catalogImportWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(catalogImportDlq, CATALOG_IMPORT_QUEUE_NAME, job, err);
      }
    });
  }

  if (!mediaEmbeddingWorker) {
    mediaEmbeddingWorker = new Worker<MediaEmbeddingJobData>(
      MEDIA_EMBEDDING_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: MEDIA_EMBEDDING_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handleMediaEmbeddingJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MEDIA_EMBEDDING_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: MEDIA_EMBEDDING_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: MEDIA_EMBEDDING_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MEDIA_EMBEDDING_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: MEDIA_EMBEDDING_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: MEDIA_EMBEDDING_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 2,
      }
    );
    mediaEmbeddingWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'mediaEmbeddingWorker error');
    });
    mediaEmbeddingWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(mediaEmbeddingDlq, MEDIA_EMBEDDING_QUEUE_NAME, job, err);
      }
    });
  }

  if (!moderationTriageWorker) {
    moderationTriageWorker = new Worker<ModerationTriageJobData>(
      MODERATION_TRIAGE_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: MODERATION_TRIAGE_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handleModerationTriageJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MODERATION_TRIAGE_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: MODERATION_TRIAGE_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: MODERATION_TRIAGE_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: MODERATION_TRIAGE_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: MODERATION_TRIAGE_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: MODERATION_TRIAGE_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 2,
      }
    );
    moderationTriageWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'moderationTriageWorker error');
    });
    moderationTriageWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(moderationTriageDlq, MODERATION_TRIAGE_QUEUE_NAME, job, err);
      }
    });
  }

  if (!importerExtractionWorker) {
    importerExtractionWorker = new Worker<ImporterExtractionJobData>(
      IMPORTER_EXTRACTION_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: IMPORTER_EXTRACTION_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handleImporterExtractionJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: IMPORTER_EXTRACTION_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: IMPORTER_EXTRACTION_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: IMPORTER_EXTRACTION_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: IMPORTER_EXTRACTION_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: IMPORTER_EXTRACTION_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: IMPORTER_EXTRACTION_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 2,
      }
    );
    importerExtractionWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'importerExtractionWorker error');
    });
    importerExtractionWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(importerExtractionDlq, IMPORTER_EXTRACTION_QUEUE_NAME, job, err);
      }
    });
  }

  if (!agentRunWorker) {
    agentRunWorker = new Worker<AgentRunJobData>(
      AGENT_RUN_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: AGENT_RUN_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          await handlers.handleAgentRunJob(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: AGENT_RUN_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: AGENT_RUN_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: AGENT_RUN_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: AGENT_RUN_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: AGENT_RUN_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: AGENT_RUN_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 4,
      }
    );
    agentRunWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'agentRunWorker error');
    });
    agentRunWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(agentRunDlq, AGENT_RUN_QUEUE_NAME, job, err);
      }
    });
  }

  if (!supportAgentTurnWorker) {
    supportAgentTurnWorker = new Worker<SupportAgentTurnJobData>(
      SUPPORT_AGENT_TURN_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: SUPPORT_AGENT_TURN_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          const handleSupportAgentTurn = handlers.handleSupportAgentTurnJob
            ?? (await import('../workers/handlers/supportAgentTurnHandler.js')).processSupportAgentTurnJob;
          await handleSupportAgentTurn(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: SUPPORT_AGENT_TURN_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: SUPPORT_AGENT_TURN_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: SUPPORT_AGENT_TURN_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: SUPPORT_AGENT_TURN_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: SUPPORT_AGENT_TURN_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: SUPPORT_AGENT_TURN_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        concurrency: 4,
      }
    );
    supportAgentTurnWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'supportAgentTurnWorker error');
    });
    supportAgentTurnWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(supportAgentTurnDlq, SUPPORT_AGENT_TURN_QUEUE_NAME, job, err);
      }
    });
  }

  if (!searchIndexingWorker) {
    searchIndexingWorker = new Worker<SearchIndexSyncJobData>(
      SEARCH_INDEXING_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: SEARCH_INDEXING_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          // The handler is optional in QueueHandlers so the API's inline
          // worker set compiles without redeclaring it; fall back to the
          // real implementation via dynamic import (same pattern as the
          // agent-run handler in index.ts) so the queue drains in both
          // run modes.
          const handleSearchIndexSync = handlers.handleSearchIndexSyncJob
            ?? (await import('../workers/handlers/searchIndexSyncHandler.js')).processSearchIndexSync;
          await handleSearchIndexSync(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: SEARCH_INDEXING_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: SEARCH_INDEXING_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: SEARCH_INDEXING_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: SEARCH_INDEXING_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: SEARCH_INDEXING_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: SEARCH_INDEXING_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        // Full reindex is heavyweight and idempotent — serialise it so a
        // retried run never overlaps a still-running one.
        concurrency: 1,
      }
    );
    searchIndexingWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'searchIndexingWorker error');
    });
    searchIndexingWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(searchIndexingDlq, SEARCH_INDEXING_QUEUE_NAME, job, err);
      }
    });
  }

  if (!creatorTranscriptionWorker) {
    creatorTranscriptionWorker = new Worker<CreatorTranscriptionJobData>(
      CREATOR_TRANSCRIPTION_QUEUE_NAME,
      async (job) => {
        const jobStart = Date.now();
        logJobEvent('info', { queue: CREATOR_TRANSCRIPTION_QUEUE_NAME, job: job.name, jobId: job.id }, 'background_job_started');
        try {
          // Same optional-handler fallback as search indexing: the inline
          // API worker set may not declare it, so the real implementation
          // is pulled in via dynamic import and the queue drains either way.
          const handleCreatorTranscription = handlers.handleCreatorTranscriptionJob
            ?? (await import('../workers/handlers/creatorTranscriptionHandler.js')).processCreatorTranscriptionJob;
          await handleCreatorTranscription(job.data);
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: CREATOR_TRANSCRIPTION_QUEUE_NAME,
            job: job.name,
            result: 'completed',
          });
          recordBackgroundJobDuration({
            queue: CREATOR_TRANSCRIPTION_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('info', { queue: CREATOR_TRANSCRIPTION_QUEUE_NAME, job: job.name, jobId: job.id, durationMs }, 'background_job_completed');
        } catch (error) {
          const durationMs = Date.now() - jobStart;
          recordBackgroundJob({
            queue: CREATOR_TRANSCRIPTION_QUEUE_NAME,
            job: job.name,
            result: 'failed',
          });
          recordBackgroundJobDuration({
            queue: CREATOR_TRANSCRIPTION_QUEUE_NAME,
            job: job.name,
            durationSeconds: durationMs / 1000,
          });
          logJobEvent('error', { queue: CREATOR_TRANSCRIPTION_QUEUE_NAME, job: job.name, jobId: job.id, durationMs, err: error }, 'background_job_failed');
          throw error;
        }
      },
      {
        connection: workerConnection,
        // Each job decodes + transcribes up to a document's worth of clips —
        // heavyweight, so keep parallelism modest.
        concurrency: 2,
      }
    );
    creatorTranscriptionWorker.on('error', (err) => {
      logJobEvent('warn', { err: err.message }, 'creatorTranscriptionWorker error');
    });
    creatorTranscriptionWorker.on('failed', (job, err) => {
      if (job) {
        moveToDlq(creatorTranscriptionDlq, CREATOR_TRANSCRIPTION_QUEUE_NAME, job, err);
      }
    });
  }
}

export async function enqueuePushNotificationJob(
  input: PushJobData,
  options?: { delayMs?: number },
): Promise<void> {
  await pushQueue.add('push_send', input, {
    jobId: `push_${input.eventId}`,
    attempts: 4,
    backoff: {
      type: 'exponential',
      delay: 2_000,
    },
    // Quiet-hours deferral — delivery is delayed to the window's end
    // rather than dropped. Capped at 24h so a malformed window cannot
    // park a notification forever.
    delay: Math.max(0, Math.min(options?.delayMs ?? 0, 86_400_000)),
    removeOnComplete: true,
    removeOnFail: 500,
  });
}

export async function enqueueAuctionSweepJob(reason: 'interval' | 'manual' = 'interval'): Promise<void> {
  const timeBucket = Math.floor(Date.now() / 30_000);

  await infraQueue.add(
    'auction_sweep',
    { reason },
    {
      jobId: `auction_sweep_${timeBucket}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

export async function enqueueLiveLotSweepJob(reason: 'interval' | 'manual' = 'interval'): Promise<void> {
  // The scheduler ticks at ~5s; bucket the jobId so overlapping schedulers
  // (API + standalone worker during deploy overlap) collapse into one run.
  const timeBucket = Math.floor(Date.now() / 5_000);

  await infraQueue.add(
    'live_lot_sweep',
    { reason },
    {
      jobId: `live_lot_sweep_${timeBucket}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

export async function enqueueCoOwnOrderExpirySweepJob(reason: 'interval' | 'manual' = 'interval'): Promise<void> {
  const timeBucket = Math.floor(Date.now() / 30_000);

  await infraQueue.add(
    'coown_order_expiry_sweep',
    { reason },
    {
      jobId: `coown_order_expiry_sweep_${timeBucket}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

export async function enqueueCoOwnAlertEvaluatorJob(reason: 'interval' | 'manual' = 'interval'): Promise<void> {
  // Run every 60 seconds — price alert SLO is "within 2 minutes of trigger".
  const timeBucket = Math.floor(Date.now() / 60_000);

  await infraQueue.add(
    'coown_alert_evaluator',
    { reason },
    {
      jobId: `coown_alert_evaluator_${timeBucket}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

export async function enqueueCoOwnDripExecutionJob(reason: 'interval' | 'manual' = 'interval'): Promise<void> {
  // Run every 5 minutes — DRIP reinvestment is not latency-sensitive.
  const timeBucket = Math.floor(Date.now() / 300_000);

  await infraQueue.add(
    'coown_drip_execution',
    { reason },
    {
      jobId: `coown_drip_execution_${timeBucket}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

export async function enqueueCoOwnPortfolioSnapshotJob(
  reason: CoOwnPortfolioSnapshotJobData['reason'] = 'scheduled',
): Promise<void> {
  // Daily bucket: at most one valuation snapshot sweep per day per reason,
  // so overlapping schedulers (API + standalone worker during deploy
  // overlap) collapse into a single run. A valuation cannot be
  // reconstructed after the fact, so a missed bucket is an honest gap in
  // the series — the upsert on (user_id, snapshot_date) only ever
  // refreshes the day it actually ran on.
  const timeBucket = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  await infraQueue.add(
    'coown_portfolio_snapshot',
    { reason },
    {
      jobId: `coown_portfolio_snapshot_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      // Same bucketed-jobId suppression guard as the other daily sweeps —
      // bound the failed record so a failure early in the bucket doesn't
      // blackhole the rest of the day's capture.
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueOnezeWithdrawalExecuteJob(input: OnezeWithdrawalExecuteJobData): Promise<void> {
  await infraQueue.add(
    'oneze_withdraw_execute',
    input,
    {
      jobId: `oneze_withdraw_execute_${input.withdrawalId}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2_000,
      },
      removeOnComplete: true,
      // Entity-keyed jobId — a retained failed record would swallow a
      // manual_queue retry of the same withdrawal until ~200 newer
      // failures evicted it. 30-min bound keeps the record for debugging
      // while letting an operator retry land.
      removeOnFail: { age: 30 * 60, count: 200 },
    }
  );
}

export async function enqueueOnezeMintReserveJob(input: OnezeMintReserveJobData): Promise<void> {
  await infraQueue.add(
    'oneze_mint_reserve_allocate',
    input,
    {
      jobId: `oneze_mint_reserve_allocate_${input.mintOperationId}`,
      attempts: 6,
      backoff: {
        type: 'exponential',
        delay: 2_000,
      },
      removeOnComplete: true,
      // Same entity-keyed suppression guard — a failed mint allocation
      // must not permanently swallow re-enqueues for that operation.
      removeOnFail: { age: 30 * 60, count: 200 },
    }
  );
}

export async function enqueueReconciliationJob(input: ReconciliationJobData): Promise<void> {
  const normalizedRunDate = input.runDate ?? new Date().toISOString().slice(0, 10);

  await infraQueue.add(
    'reconciliation_run',
    {
      reason: input.reason,
      runDate: input.runDate,
    },
    {
      jobId: `reconciliation_run_${input.reason}_${normalizedRunDate}`,
      removeOnComplete: true,
      // Daily-bucketed jobId — a retained failed record would suppress
      // every same-day re-enqueue. Bound to 5 min so a failed run can be
      // retried within the day (same fix as the other sweep enqueues).
      removeOnFail: { age: 5 * 60, count: 100 },
    }
  );
}

export async function enqueueOutboxDrainJob(
  reason: OutboxDrainJobData['reason'] = 'scheduled',
): Promise<void> {
  const timeBucket = Math.floor(Date.now() / 2_000);
  await infraQueue.add(
    'domain_outbox_drain',
    { reason },
    {
      jobId: `domain_outbox_drain_${timeBucket}`,
      attempts: 5,
      backoff: {
        type: 'exponential',
        delay: 1_000,
      },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueRetentionSweepJob(
  reason: RetentionSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  const timeBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  await infraQueue.add(
    'retention_sweep',
    { reason },
    {
      jobId: `retention_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      // Retained failed jobs suppress in-bucket re-enqueues — bound the
      // record to 5 min so a failure early in the hour doesn't blackhole
      // the whole bucket (see enqueueFeedbackEvaluationJob).
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueAnalyticsAggregationJob(  reason: AnalyticsAggregationJobData['reason'] = 'scheduled',
): Promise<void> {
  const timeBucket = Math.floor(Date.now() / (15 * 60 * 1000));
  await infraQueue.add(
    'analytics_aggregation',
    { reason },
    {
      jobId: `analytics_aggregation_${reason}_${timeBucket}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      // Same bucketed-jobId suppression guard — 5-min bound on failed
      // records so a failed sweep doesn't suppress the 15-min bucket.
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueSellerTrustRecomputeJob(
  reason: SellerTrustRecomputeJobData['reason'] = 'scheduled',
): Promise<void> {
  // Daily bucket: at most one recompute sweep per day per reason, so
  // overlapping schedulers collapse into a single run.
  const timeBucket = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  await infraQueue.add(
    'seller_trust_recompute',
    { reason },
    {
      jobId: `seller_trust_recompute_${reason}_${timeBucket}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      // A failed job kept for `count: 200` would suppress every re-enqueue
      // for the REST OF THE DAILY BUCKET — 24h of silently skipped trust
      // recomputes. Bound to 5 min: enough for debugging, frees the jobId.
      removeOnFail: { age: 5 * 60, count: 200 },
    },
  );
}

export async function enqueueFeedbackEvaluationJob(
  reason: FeedbackEvaluationJobData['reason'] = 'scheduled',
): Promise<void> {
  // Hourly bucket: the feedback window is measured in days, so one sweep
  // per hour is ample — overlapping schedulers collapse into a single run.
  const timeBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  await infraQueue.add(
    'feedback_evaluation',
    { reason },
    {
      jobId: `feedback_evaluation_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      // BullMQ dedupes on jobId while the job record exists, so a retained
      // failed job would suppress every in-bucket re-enqueue until the next
      // hour — an early-bucket failure silently skipped a whole sweep cycle.
      // Bound retention to ~5 minutes: long enough to inspect the failure
      // (the DLQ copy from moveToDlq persists regardless), short enough that
      // a later in-bucket enqueue still lands. `removeOnFail: false` would
      // pin the jobId permanently — strictly worse than the old count cap.
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueuePushReceiptReconciliationJob(
  reason: PushReceiptReconciliationJobData['reason'] = 'scheduled',
): Promise<void> {
  const timeBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  await infraQueue.add(
    'push_receipt_reconciliation',
    { reason },
    {
      jobId: `push_receipt_reconciliation_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueScheduledPublicationSweepJob(
  reason: ScheduledPublicationSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  // Run every 30 seconds — the SLO target is "within 60 seconds of due time".
  const timeBucket = Math.floor(Date.now() / 30_000);
  await infraQueue.add(
    'scheduled_publication_sweep',
    { reason },
    {
      jobId: `scheduled_publication_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueListingScheduleSweepJob(
  reason: ListingScheduleSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  // 30-second bucket — same cadence class as the scheduled-publication
  // sweep (SLO: a due listing goes live within ~60s). Overlapping
  // schedulers (API + standalone worker during deploy overlap) collapse
  // into one run per bucket; the sweep itself claims rows FOR UPDATE
  // SKIP LOCKED so a double-fire is a harmless no-op.
  const timeBucket = Math.floor(Date.now() / 30_000);
  await infraQueue.add(
    'listing_schedule_sweep',
    { reason },
    {
      jobId: `listing_schedule_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueMediaIngestJob(
  input: MediaIngestJobData,
  opts?: { jobId?: string },
): Promise<void> {
  await mediaIngestQueue.add(
    'media_ingest',
    input,
    {
      // `media_ingest_${assetId}` is the natural dedupe key. Callers that
      // must resurrect an asset whose retained failed job would suppress
      // the default id (removeOnFail keeps the record — and its jobId —
      // for 200 entries) pass a distinct jobId; the DB claim inside the
      // pipeline remains the real arbiter, so a duplicate drive is a
      // harmless no-op.
      jobId: opts?.jobId ?? `media_ingest_${input.assetId}`,
      attempts: 5,
      backoff: {
        type: 'exponential',
        delay: 5_000,
      },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueMediaIngestReconcileJob(
  reason: MediaIngestReconcileJobData['reason'] = 'scheduled',
): Promise<void> {
  // One-minute bucket: overlapping schedulers (API + deploy overlap)
  // collapse into a single sweep run.
  const timeBucket = Math.floor(Date.now() / 60_000);
  await infraQueue.add(
    'media_ingest_reconcile',
    { reason },
    {
      jobId: `media_ingest_reconcile_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 15_000,
      },
      removeOnComplete: true,
      // Bound failed-record retention — a retained failure must not
      // suppress the rest of the bucket's sweep (same hazard as
      // seller_trust_recompute / feedback_evaluation).
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueMultipartSessionSweepJob(
  reason: MultipartSessionSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  // Five-minute bucket — expired-session cleanup is hygiene, not latency-
  // sensitive, and overlapping schedulers collapse into one run.
  const timeBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  await infraQueue.add(
    'multipart_session_sweep',
    { reason },
    {
      jobId: `multipart_session_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueOrphanUploadIntentSweepJob(
  reason: OrphanUploadIntentSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  // Five-minute bucket — orphan collection is hygiene, not
  // latency-sensitive, and overlapping schedulers collapse into one run.
  const timeBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  await infraQueue.add(
    'orphan_upload_intent_sweep',
    { reason },
    {
      jobId: `orphan_upload_intent_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueVerificationSlaSweepJob(
  reason: VerificationSlaSweepJobData['reason'] = 'scheduled',
): Promise<void> {
  // Cadence: every 5 minutes — marking SLA breaches and closing expired
  // buyer-decision windows is not second-latency work, and overlapping
  // schedulers collapse into one run per bucket.
  const timeBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  await infraQueue.add(
    'verification_sla_sweep',
    { reason },
    {
      jobId: `verification_sla_sweep_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function enqueueMediaEmbeddingJob(input: MediaEmbeddingJobData): Promise<void> {
  // Deterministic job id: (asset, model, version, preprocessing) is the
  // natural dedup key — re-queuing the same tuple is a no-op.
  const jobId = `media_embedding_${input.mediaAssetId}_${input.modelId}_${input.modelVersion}_${input.preprocessingVersion}`;
  await mediaEmbeddingQueue.add(
    'media_embedding_generate',
    input,
    {
      jobId,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueModerationTriageJob(input: ModerationTriageJobData): Promise<void> {
  // Deterministic job id: (asset, model, version) is the natural dedup key
  // — re-queuing the same tuple is a no-op. A re-triage after a model change
  // uses a different model_version and so produces a new job.
  const jobId = `moderation_triage_${input.mediaAssetId}_${input.modelId}_${input.modelVersion}`;
  await moderationTriageQueue.add(
    'moderation_triage',
    input,
    {
      jobId,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueImporterExtractionJob(input: ImporterExtractionJobData): Promise<void> {
  // Deterministic job id: the runId is unique per run, so re-queuing
  // the same run is a no-op.
  const jobId = `importer_extraction_${input.runId}`;
  await importerExtractionQueue.add(
    'importer_extraction_run',
    input,
    {
      jobId,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 10_000,
      },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

// ---------------------------------------------------------------------------
// Catalogue import enqueue helpers — deterministic job IDs for deduplication.
// ---------------------------------------------------------------------------

export async function enqueueCatalogImportDiscoveryJob(
  input: CatalogImportDiscoveryJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_discover',
    input,
    {
      jobId: `catalog_import_discover_${input.batchId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueCatalogImportHydrationJob(
  input: CatalogImportHydrationJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_hydrate',
    input,
    {
      jobId: `catalog_import_hydrate_${input.itemId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueCatalogImportMediaJob(
  input: CatalogImportMediaJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_media',
    input,
    {
      jobId: `catalog_import_media_${input.mediaId}`,
      attempts: 4,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueCatalogImportNormalisationJob(
  input: CatalogImportNormalisationJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_normalise',
    input,
    {
      jobId: `catalog_import_normalise_${input.itemId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 3_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueCatalogImportPublicationJob(
  input: CatalogImportPublicationJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_publish',
    input,
    {
      jobId: `catalog_import_publish_${input.batchId}`,
      attempts: 2,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueCatalogImportRetentionJob(
  input: CatalogImportRetentionJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_retention',
    input,
    {
      jobId: `catalog_import_retention_${input.batchId}`,
      attempts: 2,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueCatalogImportReconcileJob(
  input: CatalogImportReconcileJobData,
): Promise<void> {
  await catalogImportQueue.add(
    'catalog_import_reconcile',
    input,
    {
      jobId: `catalog_import_reconcile_${input.itemId}_${input.publicationKey}`,
      attempts: 4,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
}

export async function enqueueDsarExportJob(
  input: DsarExportJobData,
): Promise<void> {
  await infraQueue.add(
    'dsar_export',
    input,
    {
      jobId: `dsar_export_${input.requestId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
}

export async function enqueueSearchIndexSyncJob(
  reason: SearchIndexSyncJobData['reason'] = 'scheduled',
): Promise<void> {
  // Hourly bucket: the scheduled reindex runs once per hour, so overlapping
  // schedulers (API + standalone worker during deploy overlap) collapse
  // into a single run.
  const timeBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  await searchIndexingQueue.add(
    'search_index_sync',
    { reason },
    {
      jobId: `search_index_sync_${reason}_${timeBucket}`,
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      // Bound failed-record retention — a retained failure must not
      // suppress the rest of the bucket's reindex (same hazard as
      // seller_trust_recompute / feedback_evaluation).
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

/**
 * Enqueue a vendor outbox drain for one vendor. Producers that write
 * support_vendor_outbox rows (enqueueVendorEvent) should call this after
 * enqueueing for low-latency delivery; the periodic scheduler is the
 * backstop for crash recovery and lease reclaim.
 */

/**
 * Enqueue a creator transcription job. The jobId is the transcription row
 * id, so a retried enqueue for the same row collapses into one BullMQ job;
 * the row-level dedupe in the service is the user-facing guard.
 */
export async function enqueueCreatorTranscriptionJob(
  data: CreatorTranscriptionJobData,
): Promise<void> {
  await creatorTranscriptionQueue.add(
    'creator_transcription',
    data,
    {
      jobId: `creator_transcription_${data.transcriptionId}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 30_000,
      },
      removeOnComplete: true,
      // Retain failures briefly for ops visibility without pinning memory.
      removeOnFail: { age: 60 * 60, count: 100 },
    },
  );
}

export async function enqueueVendorSyncJob(vendorName: string): Promise<void> {
  // 30s bucket: overlapping schedulers and producer kicks collapse into a
  // single drain run; the outbox claim remains the real arbiter.
  const timeBucket = Math.floor(Date.now() / 30_000);
  await infraQueue.add(
    'vendor_sync',
    { vendorName },
    {
      jobId: `vendor_sync_${vendorName}_${timeBucket}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5_000,
      },
      removeOnComplete: true,
      // Bound failed-record retention so a failed drain doesn't suppress
      // the rest of the bucket (same hazard as the sweep enqueues).
      removeOnFail: { age: 5 * 60, count: 100 },
    },
  );
}

export async function closeBackgroundQueues(): Promise<void> {
  if (pushWorker) {
    await pushWorker.close();
    pushWorker = null;
  }

  if (infraWorker) {
    await infraWorker.close();
    infraWorker = null;
  }

  if (mediaIngestWorker) {
    await mediaIngestWorker.close();
    mediaIngestWorker = null;
  }

  if (mediaEmbeddingWorker) {
    await mediaEmbeddingWorker.close();
    mediaEmbeddingWorker = null;
  }

  if (moderationTriageWorker) {
    await moderationTriageWorker.close();
    moderationTriageWorker = null;
  }

  if (importerExtractionWorker) {
    await importerExtractionWorker.close();
    importerExtractionWorker = null;
  }

  if (supportAgentTurnWorker) {
    await supportAgentTurnWorker.close();
    supportAgentTurnWorker = null;
  }
  if (agentRunWorker) {
    await agentRunWorker.close();
    agentRunWorker = null;
  }

  if (searchIndexingWorker) {
    await searchIndexingWorker.close();
    searchIndexingWorker = null;
  }
  if (creatorTranscriptionWorker) {
    await creatorTranscriptionWorker.close();
    creatorTranscriptionWorker = null;
  }

  await pushQueue.close();
  await infraQueue.close();
  await mediaIngestQueue.close();
  await mediaEmbeddingQueue.close();
  await moderationTriageQueue.close();
  await importerExtractionQueue.close();
  await agentRunQueue.close();
  await supportAgentTurnQueue.close();
  await searchIndexingQueue.close();
  await creatorTranscriptionQueue.close();
  await pushDlq.close();
  await infraDlq.close();
  await mediaIngestDlq.close();
  await mediaEmbeddingDlq.close();
  await moderationTriageDlq.close();
  await importerExtractionDlq.close();
  await agentRunDlq.close();
  await supportAgentTurnDlq.close();
  await searchIndexingDlq.close();
  await creatorTranscriptionDlq.close();
  await workerConnection.quit();
  await queueConnection.quit();
}
