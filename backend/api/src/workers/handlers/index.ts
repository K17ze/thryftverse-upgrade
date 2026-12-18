/**
 * Barrel export for the standalone BullMQ worker handler modules.
 *
 * Each handler is a self-contained extraction of the corresponding inline
 * implementation from `src/index.ts`. They import shared lib modules and the
 * worker runtime helpers directly, so the standalone worker process can run
 * the REAL handler implementations without importing the Fastify monolith.
 */
export { processPushQueueJob } from './pushHandler.js';
export type { PushHandlerDeps } from './pushHandler.js';

export { processPushReceiptReconciliation } from './pushReceiptHandler.js';

export { sweepExpiredAuctions } from './auctionSweepHandler.js';
export type { AuctionSweepHandlerDeps } from './auctionSweepHandler.js';

export { sweepExpiredLiveLots } from './liveLotSweepHandler.js';

export { sweepExpiredCoOwnOrders } from './coOwnOrderExpiryHandler.js';
export type { CoOwnOrderExpiryHandlerDeps } from './coOwnOrderExpiryHandler.js';

export { runPlatformReconciliation } from './reconciliationHandler.js';
export type { ReconciliationHandlerDeps } from './reconciliationHandler.js';

export { processDomainOutboxBatch } from './outboxDrainHandler.js';
export type { OutboxDrainHandlerDeps } from './outboxDrainHandler.js';

export {
  processAuctionOutboxBatch,
  drainAuctionOutboxAfterCommit,
} from './auctionOutboxDrainHandler.js';
export type { AuctionOutboxDrainHandlerDeps } from './auctionOutboxDrainHandler.js';

export { processQueuedOnezeMintReserveAllocation } from './onezeMintReserveHandler.js';
export type { OnezeMintReserveHandlerDeps } from './onezeMintReserveHandler.js';

export { processQueuedOnezeWithdrawalExecution } from './onezeWithdrawalHandler.js';
export type { OnezeWithdrawalHandlerDeps } from './onezeWithdrawalHandler.js';

export { processMediaIngestJob } from './mediaIngestHandler.js';
export type { MediaIngestHandlerDeps } from './mediaIngestHandler.js';

export { reconcileMediaIngestJobs } from './mediaIngestReconcileHandler.js';

export { expireStaleMultipartSessions } from './multipartSessionSweepHandler.js';

export { processMediaEmbeddingJob } from './mediaEmbeddingHandler.js';

export { processModerationTriageJob } from './moderationTriageHandler.js';

export { processImporterExtraction } from './importerExtractionHandler.js';
export type { ImporterExtractionJobData } from './importerExtractionHandler.js';

export { processExtractionIntelligenceJob } from './extractionIntelligenceHandler.js';
export type { ExtractionIntelligenceJobData } from './extractionIntelligenceHandler.js';

export { processCatalogImportDiscovery } from './catalogImportDiscoveryHandler.js';
export type { CatalogImportDiscoveryJobData } from './catalogImportDiscoveryHandler.js';

export { processCatalogImportHydration } from './catalogImportHydrationHandler.js';
export type { CatalogImportHydrationJobData } from './catalogImportHydrationHandler.js';

export { processCatalogImportMedia } from './catalogImportMediaHandler.js';
export type { CatalogImportMediaJobData } from './catalogImportMediaHandler.js';

export { processCatalogImportNormalisation } from './catalogImportNormalisationHandler.js';
export type { CatalogImportNormalisationJobData } from './catalogImportNormalisationHandler.js';

export { processCatalogImportPublication } from './catalogImportPublicationHandler.js';
export type { CatalogImportPublicationJobData } from './catalogImportPublicationHandler.js';

export { processCatalogImportRetention } from './catalogImportRetentionHandler.js';
export type { CatalogImportRetentionJobData } from './catalogImportRetentionHandler.js';

export { processCatalogImportReconcile } from './catalogImportReconcileHandler.js';
export type { CatalogImportReconcileJobData } from './catalogImportReconcileHandler.js';

export { processSupportAgentTurnJob } from './supportAgentTurnHandler.js';
export type { SupportAgentTurnJobData } from './supportAgentTurnHandler.js';

export { processVendorSyncJob } from './vendorSyncHandler.js';
export type { VendorSyncJobData } from './vendorSyncHandler.js';

export { processSlaEscalationJob } from './slaEscalationHandler.js';
export type { SlaEscalationJobData } from './slaEscalationHandler.js';

export { processVerificationSlaSweep } from './verificationSlaSweepHandler.js';
export type {
  VerificationSlaSweepJobData,
  VerificationSlaSweepHandlerDeps,
} from './verificationSlaSweepHandler.js';

export { processRetentionSweep } from './retentionSweepHandler.js';
export type { RetentionSweepJobData } from './retentionSweepHandler.js';

export { aggregateAnalyticsDaily } from './analyticsAggregationHandler.js';
export type { AnalyticsAggregationHandlerDeps } from './analyticsAggregationHandler.js';

export { sweepScheduledPublications } from './scheduledPublicationHandler.js';

export { sweepOrphanedUploadIntents } from './orphanUploadIntentSweepHandler.js';

export { processBackupExpiryCheck } from './backupExpiryHandler.js';
export type { BackupExpiryJobData } from './backupExpiryHandler.js';

export { processMessageEncryptionBackfill } from './messageEncryptionBackfillHandler.js';
export type { MessageEncryptionBackfillJobData } from './messageEncryptionBackfillHandler.js';

export { processDsarExport, cleanupExpiredDsarExports } from './dsarExportHandler.js';
export type { DsarExportJobData } from './dsarExportHandler.js';

export { processSellerTrustRecompute } from './sellerTrustRecomputeHandler.js';
export type { SellerTrustRecomputeJobData } from './sellerTrustRecomputeHandler.js';

export { processAutoFeedbackSweep } from './autoFeedbackHandler.js';
export type { FeedbackEvaluationJobData } from './autoFeedbackHandler.js';

export { evaluateCoOwnPriceAlerts } from './coOwnAlertEvaluatorHandler.js';
export type { CoOwnAlertEvaluatorHandlerDeps } from './coOwnAlertEvaluatorHandler.js';

export { processCoOwnDripReinvestment } from './coOwnDripExecutionHandler.js';
export type { CoOwnDripExecutionHandlerDeps } from './coOwnDripExecutionHandler.js';

export { captureCoOwnPortfolioSnapshots } from './coOwnPortfolioSnapshotHandler.js';
export type { CoOwnPortfolioSnapshotHandlerDeps } from './coOwnPortfolioSnapshotHandler.js';

export { processSearchIndexSync } from './searchIndexSyncHandler.js';
export { processCreatorTranscriptionJob } from './creatorTranscriptionHandler.js';
export type {
  CreatorTranscriptionHandlerDeps,
} from './creatorTranscriptionHandler.js';
export type { SearchIndexSyncJobData } from './searchIndexSyncHandler.js';

export { sweepScheduledListings } from './listingScheduleHandler.js';
export type { ListingScheduleSweepReason } from './listingScheduleHandler.js';
