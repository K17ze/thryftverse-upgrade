'use client';

/**
 * useLiveImport — drives one real catalog-import batch through the backend
 * contract (mobile parity: CatalogImportConsentScreen → Progress → Review):
 *
 *   presign package → PUT bytes → finalize → create batch → start
 *   → poll batch to awaiting_seller → seller selects items
 *   → approve(itemIds, attestation) → publish → receipt.
 *
 * The hook owns no UI state beyond the run — the flow steps render from it.
 * Every failure is honest: the run surfaces an error the seller can retry
 * or cancel (the batch is cancelled server-side, nothing half-kept).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as api from '@/lib/api/services/catalogImport';
import { IMPORT_DRAFTS_KEY } from './useImportDrafts';

const POLL_INTERVAL_MS = 3000;
/** After this the run keeps polling but the UI admits it's slow. */
const SLOW_RUN_MS = 60_000;

export type LiveImportStage =
  | 'idle'
  | 'uploading'
  | 'creating'
  | 'processing'
  | 'awaiting_review'
  | 'publishing'
  | 'completed'
  | 'failed';

export interface LiveImportRun {
  stage: LiveImportStage;
  /** Batch status line while processing (server-reported). */
  phaseLabel: string;
  error: string | null;
  batchId: string | null;
  items: api.ImportItemDTO[];
  receipt: api.PublicationReceiptDTO | null;
  /** True after SLOW_RUN_MS still processing — honest "taking longer" note. */
  slow: boolean;
  /** Approval already committed — a retry resumes the publication, never
   *  re-approves (the server would reject a second approve). */
  wasApproved: boolean;
  /** Exclusions the seller confirmed — kept so a retry replays them. */
  pendingExclusions: string[];
}

const TERMINAL = new Set<api.BatchState>(['completed', 'cancelled', 'failed_recoverable']);
const PAUSED = new Set<api.BatchState>(['paused_rate_limit', 'paused_reauth']);
/** Approve auto-enqueues the publication saga — if the batch still reads
 *  'approved' after this window the enqueue dropped and the sync publish
 *  endpoint is the sanctioned resume path. */
const APPROVED_STUCK_MS = 9_000;
/** Hard cap on waiting for the worker-owned saga — past this the run admits
 *  it can't confirm the outcome rather than polling forever. */
const PUBLISH_WAIT_MS = 120_000;

function phaseLabel(status: api.BatchState): string {
  switch (status) {
    case 'created':
    case 'discovering':
      return 'Uploading your file';
    case 'hydrating':
    case 'ingesting_media':
    case 'normalising':
      return 'Reading listings';
    case 'awaiting_operator':
      return 'Queued for review';
    case 'approved':
    case 'publishing':
      return 'Preparing drafts';
    default:
      return 'Working';
  }
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof api.CatalogImportError
    ? cause.message
    : cause instanceof Error
      ? cause.message
      : fallback;
}

/** Item lists are cursor-paginated — follow nextCursor or items beyond the
 *  first page would silently never reach review. Capped well past the
 *  per-batch row budget. */
async function fetchAllImportItems(batchId: string): Promise<api.ImportItemDTO[]> {
  const out: api.ImportItemDTO[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const res = await api.fetchImportItems(batchId, {
      limit: 200,
      ...(cursor ? { cursor } : {}),
    });
    out.push(...res.items);
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return out;
}

export function useLiveImport() {
  const qc = useQueryClient();
  const [run, setRun] = useState<LiveImportRun>({
    stage: 'idle',
    phaseLabel: 'Working',
    error: null,
    batchId: null,
    items: [],
    receipt: null,
    slow: false,
    wasApproved: false,
    pendingExclusions: [],
  });
  const mountedRef = useRef(true);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef(0);
  const fileRef = useRef<{ name: string; blob: Blob } | null>(null);
  useEffect(
    () => () => {
      mountedRef.current = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    },
    [],
  );

  const patch = (p: Partial<LiveImportRun>) =>
    setRun((r) => ({ ...r, ...p }));

  /** Polls the batch until the seller can review items, or a terminal /
   *  paused state surfaces the server's own reason. */
  const pollBatch = useCallback((batchId: string): Promise<api.BatchSummaryDTO> => {
    return new Promise((resolve, reject) => {
      const tick = async () => {
        try {
          const { batch } = await api.fetchImportBatch(batchId);
          if (!mountedRef.current) return;
          patch({ phaseLabel: phaseLabel(batch.status), slow: Date.now() - startedAtRef.current > SLOW_RUN_MS });
          if (batch.status === 'awaiting_seller' || batch.status === 'approved') {
            resolve(batch);
            return;
          }
          if (TERMINAL.has(batch.status) || PAUSED.has(batch.status)) {
            reject(
              new api.CatalogImportError(
                new Error(
                  batch.statusReason ??
                    (batch.status === 'cancelled'
                      ? 'The import was cancelled.'
                      : 'The import stopped — retry it or start again.'),
                ),
              ),
            );
            return;
          }
          pollRef.current = setTimeout(() => void tick(), POLL_INTERVAL_MS);
        } catch (cause) {
          reject(cause);
        }
      };
      void tick();
    });
  }, []);

  /** Upload → create → start → poll. Resolves with the reviewable items. */
  const startRun = useCallback(
    async (file: { name: string; blob: Blob }) => {
      fileRef.current = file;
      startedAtRef.current = Date.now();
      patch({
        stage: 'uploading',
        error: null,
        receipt: null,
        items: [],
        slow: false,
        wasApproved: false,
        pendingExclusions: [],
      });
      try {
        const [sources, presign] = await Promise.all([
          api.fetchImportSources(),
          api.presignSellerPackage({
            fileName: file.name,
            contentType: file.blob.type || 'text/csv',
            sizeBytes: file.blob.size,
          }),
        ]);
        const consentVersion =
          sources.find((s) => s.source === 'seller_package')?.legalApprovalVersion ?? 'v1';
        // PUT raw bytes to the presigned URL — no auth headers; the URL
        // carries its own signed params (mobile parity).
        const put = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.blob.type || 'text/csv' },
          body: file.blob,
        });
        if (!put.ok) throw new Error(`Upload failed (${put.status})`);
        await api.finalizeSellerPackage(presign.packageId, {
          objectKey: presign.objectKey,
          fileName: file.name,
          contentType: file.blob.type || 'text/csv',
          sizeBytes: file.blob.size,
        });
        if (!mountedRef.current) return;
        patch({ stage: 'creating' });
        const batch = await api.createImportBatch({
          source: 'seller_package',
          packageId: presign.packageId,
          consentVersion,
        });
        if (!mountedRef.current) return;
        patch({ stage: 'processing', batchId: batch.id });
        await api.startImportBatch(batch.id);
        const done = await pollBatch(batch.id);
        if (!mountedRef.current) return;
        const items = await fetchAllImportItems(batch.id);
        patch({ stage: 'awaiting_review', items });
        void done;
      } catch (cause) {
        if (!mountedRef.current) return;
        patch({ stage: 'failed', error: errorMessage(cause, 'The import failed — try again.') });
      }
    },
    [pollBatch],
  );

  /** Wait for the publication saga to land the receipt. The approve route
   *  enqueues the saga itself, so this polls 'completed'; a batch still
   *  'approved' after the worker window means the enqueue dropped and the
   *  sync publish endpoint is the sanctioned resume (idempotent — a stored
   *  receipt comes straight back if the saga already committed). Never
   *  joins a 'publishing' batch — the worker owns that saga. */
  const waitForPublication = useCallback(
    async (batchId: string): Promise<api.PublicationReceiptDTO> => {
      const deadline = Date.now() + PUBLISH_WAIT_MS;
      let approvedSince: number | null = null;
      for (;;) {
        const { batch } = await api.fetchImportBatch(batchId);
        if (!mountedRef.current) throw new Error('unmounted');
        patch({ phaseLabel: phaseLabel(batch.status) });
        if (batch.status === 'completed') {
          return api.fetchPublicationReceipt(batchId);
        }
        if (batch.status === 'approved') {
          approvedSince ??= Date.now();
          if (Date.now() - approvedSince > APPROVED_STUCK_MS) {
            return api.publishImportBatch(batchId);
          }
        } else if (batch.status !== 'publishing') {
          throw new api.CatalogImportError(
            new Error(
              batch.statusReason ?? 'Publishing stopped — drafts may be partial.',
            ),
          );
        }
        if (Date.now() > deadline) {
          throw new api.CatalogImportError(
            new Error(
              'Publishing is taking longer than expected — new drafts will appear under Imported drafts when it finishes.',
            ),
          );
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    },
    [],
  );

  /** Persist exclusions → selectAll approve (server picks every ready item
   *  not individually excluded) → the saga runs → receipt is the outcome.
   *  Re-entrant: once approval committed, a retry resumes the publication
   *  instead of re-approving (the server rejects a second approve). */
  const confirmRun = useCallback(
    async (excludedIds: string[]) => {
      const batchId = run.batchId;
      if (!batchId) return;
      patch({ stage: 'publishing', error: null, pendingExclusions: excludedIds });
      try {
        if (!run.wasApproved) {
          // Seller exclusions persist server-side so selectAll and the
          // receipt both honour them.
          const excluded = new Set(excludedIds);
          await Promise.all(
            run.items
              .filter((i) => excluded.has(i.id) && i.sellerDecision !== 'excluded')
              .map((i) =>
                api.patchImportItem(i.id, i.fieldRevision, {
                  fields: {},
                  sellerDecision: 'excluded',
                }),
              ),
          );
          await api.approveImportBatch(batchId, {
            selectAll: true,
            attestation: {
              ownsRights: true,
              accurateFacts: true,
              noBuyerData: true,
            },
          });
          patch({ wasApproved: true });
        }
        const receipt = await waitForPublication(batchId);
        if (!mountedRef.current) return;
        patch({ stage: 'completed', receipt });
        // Published items became real draft listings — the shelf and the
        // seller-hub inventory both read them now.
        void qc.invalidateQueries({ queryKey: IMPORT_DRAFTS_KEY });
        void qc.invalidateQueries({ queryKey: ['my-listings'] });
      } catch (cause) {
        if (!mountedRef.current) return;
        patch({ stage: 'failed', error: errorMessage(cause, 'Publishing failed — try again.') });
      }
    },
    [run.batchId, run.items, run.wasApproved, waitForPublication, qc],
  );

  /** Client-side reset only — for "start another import" after a finished
   *  run, where the batch is already terminal and needs no DELETE. */
  const reset = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    fileRef.current = null;
    setRun({
      stage: 'idle',
      phaseLabel: 'Working',
      error: null,
      batchId: null,
      items: [],
      receipt: null,
      slow: false,
      wasApproved: false,
      pendingExclusions: [],
    });
  }, []);

  /** Give up on the batch — cancels it server-side when one exists. */
  const cancelRun = useCallback(async () => {
    const batchId = run.batchId;
    if (batchId) {
      try {
        await api.cancelImportBatch(batchId);
      } catch {
        // A batch that can't be cancelled is already terminal — fine.
      }
    }
    reset();
  }, [run.batchId, reset]);

  /** Refetch the item list — the per-item editor writes through
   *  patchImportItem; coming back to review pulls the fresh readiness and
   *  revisions the server computed. */
  const refreshItems = useCallback(async () => {
    const batchId = run.batchId;
    if (!batchId) return;
    try {
      const items = await fetchAllImportItems(batchId);
      if (!mountedRef.current) return;
      patch({ items });
    } catch {
      // A failed refresh keeps the last known items — the review still
      // works; the next poll or navigation will resync.
    }
  }, [run.batchId]);

  /** Retry the backend-reported recoverable failure on the same batch. */
  const retryBatch = useCallback(async () => {
    const batchId = run.batchId;
    if (!batchId) return;
    patch({ stage: 'processing', error: null });
    try {
      await api.retryImportBatch(batchId);
      const done = await pollBatch(batchId);
      if (!mountedRef.current) return;
      const items = await fetchAllImportItems(batchId);
      patch({ stage: 'awaiting_review', items });
      void done;
    } catch (cause) {
      if (!mountedRef.current) return;
      patch({ stage: 'failed', error: errorMessage(cause, 'The retry failed — start again.') });
    }
  }, [run.batchId, pollBatch]);

  /** One honest retry regardless of where the run died: publication failures
   *  replay confirmRun (re-entrant past approval), mid-pipeline failures hit
   *  the batch's recoverable-retry endpoint, pre-batch failures re-upload. */
  const retry = useCallback(() => {
    if (run.wasApproved || run.pendingExclusions.length > 0) {
      return confirmRun(run.pendingExclusions);
    }
    if (run.batchId) return retryBatch();
    const file = fileRef.current;
    return file ? startRun(file) : undefined;
  }, [
    run.wasApproved,
    run.pendingExclusions,
    run.batchId,
    confirmRun,
    retryBatch,
    startRun,
  ]);

  return { run, startRun, confirmRun, cancelRun, retryBatch, retry, reset, refreshItems };
}
