import { startBackgroundWorkers, closeBackgroundQueues } from '../lib/queues.js';
import { logger } from '../lib/logger.js';
// Boot gate: this process runs the moderation triage worker, so an
// undeployable MODERATION_PROVIDER must kill it here — not on first job.
// (The module also self-asserts at import; the explicit call documents the
// worker process depends on it.)
import { assertModerationProviderReady } from '../lib/moderation/moderationService.js';
import { closeDb, db } from '../db/pool.js';
import { closeRedis } from '../lib/redis.js';
import { closeRealtimeConnections } from '../lib/realtime.js';
import {
  processPushQueueJob,
  processPushReceiptReconciliation,
  sweepExpiredAuctions,
  sweepExpiredLiveLots,
  sweepExpiredCoOwnOrders,
  runPlatformReconciliation,
  processDomainOutboxBatch,
  processAuctionOutboxBatch,
  processQueuedOnezeMintReserveAllocation,
  processQueuedOnezeWithdrawalExecution,
  processMediaIngestJob,
  reconcileMediaIngestJobs,
  expireStaleMultipartSessions,
  sweepOrphanedUploadIntents,
  processMediaEmbeddingJob,
  processModerationTriageJob,
  processImporterExtraction,
  processExtractionIntelligenceJob,
  processCatalogImportDiscovery,
  processCatalogImportHydration,
  processCatalogImportMedia,
  processCatalogImportNormalisation,
  processCatalogImportPublication,
  processCatalogImportRetention,
  processCatalogImportReconcile,
  processRetentionSweep,
  processSellerTrustRecompute,
  aggregateAnalyticsDaily,
  sweepScheduledPublications,
  sweepScheduledListings,
  processBackupExpiryCheck,
  processDsarExport,
  evaluateCoOwnPriceAlerts,
  processCoOwnDripReinvestment,
  captureCoOwnPortfolioSnapshots,
  processAutoFeedbackSweep,
  processSearchIndexSync,
  processCreatorTranscriptionJob,
  processSupportAgentTurnJob,
  processVendorSyncJob,
  processVerificationSlaSweep,
} from './handlers/index.js';

/**
 * Standalone BullMQ worker process entry point.
 *
 * This process runs all background job workers without the Fastify API
 * server, so heavy jobs never block the event loop of API instances.
 *
 * The handler implementations live in `src/workers/handlers/` and are
 * self-contained — they import the shared `db` pool singleton, the shared
 * `redis` singleton, and lib helper modules directly, so no dependencies
 * need to be passed in at call-site.
 *
 * In production, this process runs in its own container (see
 * docker-compose.prod.yml `worker` service). The API service should set
 * `RUN_BACKGROUND_WORKERS=false` so it does not start duplicate workers
 * inline.
 */
async function main(): Promise<void> {
  logger.info('[workers] starting standalone worker process');

  startBackgroundWorkers(
    {
      handlePushJob: processPushQueueJob,
      handleAuctionSweepJob: async ({ reason }) => {
        await sweepExpiredAuctions(reason);
      },
      handleLiveLotSweepJob: async ({ reason }) => {
        await sweepExpiredLiveLots(reason);
      },
      handleCoOwnOrderExpirySweepJob: async ({ reason }) => {
        await sweepExpiredCoOwnOrders(reason);
      },
      handleCoOwnAlertEvaluatorJob: async ({ reason }) => {
        await evaluateCoOwnPriceAlerts(reason);
      },
      handleCoOwnDripExecutionJob: async ({ reason }) => {
        await processCoOwnDripReinvestment(reason);
      },
      handleCoOwnPortfolioSnapshotJob: async ({ reason }) => {
        await captureCoOwnPortfolioSnapshots(reason);
      },
      handleReconciliationJob: async ({ reason, runDate }) => {
        await runPlatformReconciliation(reason, runDate);
      },
      handleOutboxDrainJob: async () => {
        await processDomainOutboxBatch();
        // T2/R3: ride the ~2s domain_outbox_drain tick so auction_outbox
        // rows orphaned by a crash between COMMIT and the producer's
        // post-commit drain are recovered at drain cadence rather than
        // waiting for the 30s auction_sweep tick. Failure is logged, not
        // thrown — a fault here must not fail the shared drain job (rows
        // stay 'pending' and the next tick retries).
        try {
          await processAuctionOutboxBatch();
        } catch (error) {
          logger.error({ err: error }, '[workers] auction outbox drain failed — rows stay pending for the next drain tick');
        }
      },
      handleOnezeMintReserveJob: async ({ mintOperationId, initiatedBy, reason }) => {
        await processQueuedOnezeMintReserveAllocation({
          mintOperationId,
          initiatedBy,
          reason,
        });
      },
      handleOnezeWithdrawalExecuteJob: async ({ withdrawalId, initiatedBy, reason }) => {
        await processQueuedOnezeWithdrawalExecution({
          withdrawalId,
          initiatedBy,
          reason,
        });
      },
      handleMediaIngestJob: async ({ assetId, reason }) => {
        await processMediaIngestJob({ assetId, reason });
      },
      handleMediaIngestReconcileJob: async ({ reason }) => {
        await reconcileMediaIngestJobs(reason);
      },
      handleMultipartSessionSweepJob: async ({ reason }) => {
        await expireStaleMultipartSessions(reason);
      },
      handleOrphanUploadIntentSweepJob: async ({ reason }) => {
        await sweepOrphanedUploadIntents(reason);
      },
      handleVerificationSlaSweepJob: async (job) => {
        await processVerificationSlaSweep({ reason: job.reason, batchSize: job.batchSize });
      },
      handleMediaEmbeddingJob: async (job) => {
        await processMediaEmbeddingJob(job);
      },
      handleModerationTriageJob: async (job) => {
        await processModerationTriageJob(job);
      },
      handleImporterExtractionJob: async (job) => {
        // Route to the new extraction intelligence handler. The job data
        // shape (runId/modelBundle) is the converged format; the old
        // handler is retained for legacy rows only.
        await processExtractionIntelligenceJob(job as unknown as Parameters<typeof processExtractionIntelligenceJob>[0]);
      },
      handleCatalogImportDiscoveryJob: async ({ batchId }) => {
        await processCatalogImportDiscovery({ batchId });
      },
      handleCatalogImportHydrationJob: async ({ batchId, itemId }) => {
        await processCatalogImportHydration({ batchId, itemId });
      },
      handleCatalogImportMediaJob: async ({ mediaId }) => {
        await processCatalogImportMedia({ mediaId });
      },
      handleCatalogImportNormalisationJob: async ({ batchId, itemId }) => {
        await processCatalogImportNormalisation({ batchId, itemId });
      },
      handleCatalogImportPublicationJob: async ({ batchId }) => {
        await processCatalogImportPublication({ batchId });
      },
      handleCatalogImportRetentionJob: async ({ batchId }) => {
        await processCatalogImportRetention({ batchId });
      },
      handleCatalogImportReconcileJob: async ({ itemId, publicationKey }) => {
        await processCatalogImportReconcile({ itemId, publicationKey });
      },
      handleRetentionSweepJob: async ({ reason }) => {
        await processRetentionSweep({ reason });
      },
      handleSellerTrustRecomputeJob: async ({ reason }) => {
        await processSellerTrustRecompute({ reason });
      },
      handleAnalyticsAggregationJob: async ({ reason }) => {
        await aggregateAnalyticsDaily();
      },
      handlePushReceiptReconciliationJob: async () => {
        await processPushReceiptReconciliation();
      },
      handleScheduledPublicationSweepJob: async ({ reason }) => {
        await sweepScheduledPublications(reason);
      },
      handleListingScheduleSweepJob: async ({ reason }) => {
        await sweepScheduledListings(reason);
      },
      handleBackupExpiryJob: async ({ reason }) => {
        await processBackupExpiryCheck({ reason });
      },
      handleDsarExportJob: async ({ requestId, userId, reason }) => {
        await processDsarExport({ requestId, userId, reason });
      },
      handleFeedbackEvaluationJob: async ({ reason }) => {
        await processAutoFeedbackSweep({ reason });
      },
      handleAgentRunJob: async ({ runId }) => {
        const { processAgentRun } = await import('../botRuntime/index.js');
        await processAgentRun(db, runId);
      },
      handleSupportAgentTurnJob: async (job) => {
        await processSupportAgentTurnJob(job);
      },
      handleSearchIndexSyncJob: async ({ reason }) => {
        await processSearchIndexSync({ reason });
      },
      handleCreatorTranscriptionJob: async (job) => {
        await processCreatorTranscriptionJob(job);
      },
      handleVendorSyncJob: async ({ vendorName }) => {
        await processVendorSyncJob({ vendorName });
      },
    },
    logger,
  );

  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      logger.warn({ signal }, '[workers] shutdown already in progress — ignoring duplicate signal');
      return;
    }
    shuttingDown = true;

    logger.info({ signal }, '[workers] received shutdown signal — stopping workers');

    try {
      await closeBackgroundQueues();
    } catch (error) {
      logger.error({ err: error }, '[workers] error closing background queues');
    }

    try {
      await closeRealtimeConnections();
    } catch (error) {
      logger.error({ err: error }, '[workers] error closing realtime connections');
    }

    try {
      await closeRedis();
    } catch (error) {
      logger.error({ err: error }, '[workers] error closing redis client');
    }

    try {
      await closeDb();
    } catch (error) {
      logger.error({ err: error }, '[workers] error closing database pool');
    }

    logger.info('[workers] shutdown complete — exiting');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  logger.info('[workers] workers are running — press Ctrl+C to stop');
}

main().catch((error) => {
  logger.error({ err: error }, '[workers] fatal error during startup');
  process.exit(1);
});
