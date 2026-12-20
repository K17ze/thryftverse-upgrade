/**
 * useMoodboardImport — tray of device-media import jobs for the moodboard
 * editor.
 *
 * Owns the job lifecycle (queued → preparing → uploading → finalizing →
 * added | pendingSync | failed), caps concurrency at two uploads, holds jobs
 * in 'queued' while offline and auto-resumes when connectivity returns. The
 * board refresh is kept decoupled via the `onItemAdded` callback so the hook
 * never reaches into board state directly.
 *
 * The add step is NOT the legacy REST route: the caller injects
 * `commitImportedItem` — the editor's mutations-layer handler that submits
 * the `item.add` op through the canonical path (op-log row, post-COMMIT
 * realtime event, offline outbox). When the op lands in the outbox instead
 * of applying, the job ends at 'pendingSync' — durable intent that is never
 * presented as 'added' — and stays dismissible in the tray until the drain
 * lands it. Retry is refused on 'pendingSync' jobs: the op is already
 * persisted, so re-running the job would queue a duplicate add.
 *
 * Scope (AGENTS.md §11 — no implied durability): jobs live in this hook's
 * component state, not a persisted outbox. Queued and failed jobs survive
 * connectivity drops and app-backgrounding WHILE THE EDITOR IS MOUNTED,
 * but leaving the editor (unmount) discards them silently — there is no
 * cross-session resume. A 'pendingSync' job's OP is durable (the board's
 * outbox outlives the tray); only its tray row dies with the editor.
 * Durable offline queuing of the upload itself belongs to the sell-flow
 * mediaUploadQueue (AsyncStorage-backed); this tray is the editor-session
 * surface only.
 *
 * Truthful UI (AGENTS.md §11): a job is marked 'added' only after the
 * server applies the item.add op; failures stay in the tray as 'failed'
 * until retried or dismissed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useConnectivity } from '../../hooks/useConnectivity';
import { namespaceT } from '../../i18n/i18n';
import { useHaptic } from '../../hooks/useHaptic';
import { createStableId } from '../../utils/createStableId';
import {
  importMoodboardAsset,
  type MoodboardImportStage,
  type MoodboardMediaCommitFn } from '../../services/moodboardImportService';
import type { MoodboardItem } from '../../services/moodboardApi';
import type { SelectedAsset } from '../../creator/tools/MediaBrowser/mediaBrowserTypes';

export type MoodboardImportJobStage = MoodboardImportStage | 'queued' | 'failed';

export interface MoodboardImportJob {
  id: string;
  asset: SelectedAsset;
  stage: MoodboardImportJobStage;
  error?: string;
}

export interface MoodboardImportController {
  jobs: MoodboardImportJob[];
  /** Enqueue picked assets — jobs start immediately unless offline. */
  enqueue: (assets: SelectedAsset[]) => void;
  /** Re-run a failed job. */
  retry: (jobId: string) => void;
  /** Remove a job from the tray. */
  dismiss: (jobId: string) => void;
}

export interface UseMoodboardImportArgs {
  /** Board the imported items belong to — '' until the board exists. */
  moodboardId: string;
  /** Imports start only after the current viewer is confirmed as an editor. */
  enabled?: boolean;
  /** The canonical op-path commit for a finalized upload (the editor's
   *  mutations handler). Required — there is no legacy REST fallback. */
  commitImportedItem: MoodboardMediaCommitFn;
  /** Called after each item is committed — receives the placed item and how
   *  far its op got ('applied' | 'queued') so callers (undo history, board
   *  reconcile) can react without claiming more than persisted. The return
   *  is ignored. */
  onItemAdded?: (
    item: MoodboardItem,
    outcome: 'applied' | 'queued',
  ) => void | Promise<unknown>;
}

const MAX_CONCURRENT_IMPORTS = 2;
/** How long a completed job stays visible before leaving the tray. */
const ADDED_DISMISS_MS = 1800;

export function useMoodboardImport({
  moodboardId,
  enabled = true,
  commitImportedItem,
  onItemAdded,
}: UseMoodboardImportArgs): MoodboardImportController {
  const { isOffline } = useConnectivity();
  const haptic = useHaptic();

  const [jobs, setJobs] = useState<MoodboardImportJob[]>([]);
  // jobsRef mirrors jobs so the async scheduler never reads stale state.
  const jobsRef = useRef<MoodboardImportJob[]>([]);
  const runningRef = useRef(0);
  const isOfflineRef = useRef(isOffline);
  const enabledRef = useRef(enabled);
  const moodboardIdRef = useRef(moodboardId);
  const commitImportedItemRef = useRef(commitImportedItem);
  const onItemAddedRef = useRef(onItemAdded);
  const dismissTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // pump↔runJob reference each other; the ref breaks the declaration cycle
  // while always pointing at the latest committed pump.
  const pumpRef = useRef<() => void>(() => {});

  isOfflineRef.current = isOffline;
  enabledRef.current = enabled;
  moodboardIdRef.current = moodboardId;
  commitImportedItemRef.current = commitImportedItem;
  onItemAddedRef.current = onItemAdded;

  const updateJobs = useCallback(
    (updater: (prev: MoodboardImportJob[]) => MoodboardImportJob[]) => {
      jobsRef.current = updater(jobsRef.current);
      setJobs(jobsRef.current);
    },
    [],
  );

  const patchJob = useCallback(
    (jobId: string, patch: Partial<MoodboardImportJob>) => {
      updateJobs((prev) =>
        prev.map((job) => (job.id === jobId ? { ...job, ...patch } : job)),
      );
    },
    [updateJobs],
  );

  // A completed job lingers briefly so the user sees 'Added', then leaves.
  const scheduleDismiss = useCallback((jobId: string) => {
    const timer = setTimeout(() => {
      dismissTimersRef.current.delete(jobId);
      jobsRef.current = jobsRef.current.filter((job) => job.id !== jobId);
      setJobs(jobsRef.current);
    }, ADDED_DISMISS_MS);
    dismissTimersRef.current.set(jobId, timer);
  }, []);

  const runJob = useCallback(
    async (jobId: string) => {
      // Tray copy comes from the `moodboard` namespace, the same catalogue the
      // tray component reads. Resolved per use so it follows the active language.
      const t = namespaceT('moodboard');
      const job = jobsRef.current.find((j) => j.id === jobId);
      try {
        if (!job) return;
        if (!moodboardIdRef.current) {
          throw new Error(t('hooks.notReady'));
        }
        const committed = await importMoodboardAsset(moodboardIdRef.current, job.asset, {
          onStage: (stage) => {
            patchJob(jobId, { stage });
          },
          commitItem: (input) => commitImportedItemRef.current(input),
        });
        if (committed.outcome === 'queued') {
          // The item.add op is durable in the offline outbox but NOT yet
          // applied — state it as pending, never as 'added'. No success
          // haptic and no auto-dismiss: the tile stays (dismissible) until
          // the reconnect drain lands the item; retry is refused because
          // re-running the job would queue a duplicate add.
          patchJob(jobId, { stage: 'pendingSync', error: undefined });
          void onItemAddedRef.current?.(committed.item, 'queued');
        } else {
          patchJob(jobId, { stage: 'added', error: undefined });
          void onItemAddedRef.current?.(committed.item, 'applied');
          haptic.success();
          scheduleDismiss(jobId);
        }
      } catch (error) {
        patchJob(jobId, {
          stage: 'failed',
          error: error instanceof Error ? error.message : t('hooks.importFailed'),
        });
        haptic.error();
      } finally {
        runningRef.current = Math.max(0, runningRef.current - 1);
        pumpRef.current();
      }
    },
    [patchJob, scheduleDismiss, haptic],
  );

  const pump = useCallback(() => {
    // Offline: jobs stay 'queued' — the reconnect effect re-pumps.
    if (isOfflineRef.current || !enabledRef.current) return;
    for (const job of jobsRef.current) {
      if (runningRef.current >= MAX_CONCURRENT_IMPORTS) break;
      if (job.stage !== 'queued') continue;
      // Mark the job before starting so a second pump pass can't double-run it.
      patchJob(job.id, { stage: 'preparing', error: undefined });
      runningRef.current += 1;
      void runJob(job.id);
    }
  }, [patchJob, runJob]);

  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  // Auto-resume queued jobs when connectivity returns.
  useEffect(() => {
    if (!isOffline) {
      pump();
    }
  }, [isOffline, enabled, pump]);

  // Clear pending auto-dismiss timers on unmount.
  useEffect(() => {
    const timers = dismissTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const enqueue = useCallback(
    (assets: SelectedAsset[]) => {
      if (!enabledRef.current || !assets || assets.length === 0) return;
      const fresh: MoodboardImportJob[] = assets
        .filter(
          (asset) =>
            !!asset &&
            !!asset.uri &&
            (asset.mediaType === 'image' || asset.mediaType === 'video'),
        )
        .map((asset) => ({
          id: createStableId('import'),
          asset,
          stage: 'queued' as const,
        }));
      if (fresh.length === 0) return;
      updateJobs((prev) => [...prev, ...fresh]);
      pump();
    },
    [enabled, updateJobs, pump],
  );

  const retry = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.id === jobId);
      if (!enabledRef.current || !job || job.stage !== 'failed') return;
      patchJob(jobId, { stage: 'queued', error: undefined });
      pump();
    },
    [patchJob, pump],
  );

  const dismiss = useCallback(
    (jobId: string) => {
      const timer = dismissTimersRef.current.get(jobId);
      if (timer) {
        clearTimeout(timer);
        dismissTimersRef.current.delete(jobId);
      }
      updateJobs((prev) => prev.filter((job) => job.id !== jobId));
    },
    [updateJobs],
  );

  return { jobs, enqueue, retry, dismiss };
}
