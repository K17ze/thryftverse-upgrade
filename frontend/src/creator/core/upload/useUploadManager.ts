import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { UploadJobStore } from './UploadJobStore';
import { UploadManager } from './UploadManager';
import type { QueueUploadParams, UploadJob, UploadEventListener, ProjectProgress } from './UploadTypes';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../../lib/accountScope';

/**
 * Shared singleton store + manager. Created once per JS runtime so that
 * all components subscribing via `useUploadManager` observe the same
 * job state and the same bounded-concurrency queue.
 */
let sharedStore: UploadJobStore | null = null;
let sharedManager: UploadManager | null = null;
let reconciliationStarted = false;
let managerGeneration: number | null = null;
let unsubscribeConnectivity: (() => void) | null = null;

// Account transitions synchronously invalidate the old queue, before a
// render or a subsequent API call can observe the new auth context.
subscribeAccountScope(() => {
  sharedManager?.dispose();
  unsubscribeConnectivity?.();
  unsubscribeConnectivity = null;
  sharedManager = null;
  sharedStore = null;
  managerGeneration = null;
  reconciliationStarted = false;
});

export function getSharedManager(): UploadManager {
  const scope = getAccountScope();
  if (managerGeneration !== scope.generation) {
    sharedManager?.dispose();
    unsubscribeConnectivity?.();
    unsubscribeConnectivity = null;
    sharedManager = null;
    sharedStore = null;
    managerGeneration = scope.generation;
    reconciliationStarted = false;
  }
  if (!sharedStore) sharedStore = new UploadJobStore();
  if (!sharedManager) {
    const isCurrent = () => Boolean(scope.ownerId) && isAccountScopeCurrent(scope);
    sharedManager = new UploadManager(sharedStore, undefined, isCurrent);
    const manager = sharedManager;
    // Wire connectivity gating once for the singleton's lifetime. Going
    // offline aborts in-flight uploads back to 'queued' (auto-resume on
    // reconnect); coming back online kicks the queue. `isConnected` can
    // be null on an ambiguous probe — only an explicit false parks the
    // queue, so a flaky NetInfo read never stalls a healthy upload.
    // `isInternetReachable === false` (interface up but no usable route —
    // captive portal, walled garden) parks the queue too: uploading into
    // a dead pipe burns per-part retries for nothing.
    const deriveOnline = (state: { isConnected: boolean | null; isInternetReachable?: boolean | null }) =>
      state.isConnected !== false && state.isInternetReachable !== false;
    NetInfo.fetch()
      .then((state) => { if (isCurrent()) manager.setOnline(deriveOnline(state)); })
      .catch(() => {
        // NetInfo unavailable (bare bridge) — stay online by default.
      });
    unsubscribeConnectivity = NetInfo.addEventListener((state) => {
      if (isCurrent()) manager.setOnline(deriveOnline(state));
    });
  }
  return sharedManager;
}

export async function resumeCreatorUploads(): Promise<void> {
  await getSharedManager().resumePendingJobs();
}

/**
 * Reconcile persisted upload state on app relaunch. Returns the count of
 * recoverable jobs (queued + uploading + initiating + stalled) so the UI
 * can surface "N uploads resumed" truthfully. Idempotent — safe to call
 * multiple times; only the first call transitions non-queued recoverable
 * jobs to queued.
 */
export async function reconcileCreatorUploads(): Promise<{ resumedCount: number }> {
  return getSharedManager().reconcileOnStartup();
}

/**
 * Ensure upload reconciliation runs exactly once per JS runtime session.
 * Called from the first `useUploadManager` mount. Subsequent calls are
 * no-ops. Returns the resumed count (0 if already reconciled or nothing
 * to resume). Errors are swallowed so a reconciliation failure never
 * crashes the composer — the user can still queue new uploads.
 */
export async function ensureReconciledOnStartup(): Promise<{ resumedCount: number }> {
  if (reconciliationStarted) return { resumedCount: 0 };
  const scope = getAccountScope();
  if (!scope.ownerId) return { resumedCount: 0 };
  reconciliationStarted = true;
  try {
    const result = await reconcileCreatorUploads();
    return isAccountScopeCurrent(scope) ? result : { resumedCount: 0 };
  } catch {
    // Reconciliation failure is non-fatal. Reset the flag so a later
    // explicit retry is possible.
    if (isAccountScopeCurrent(scope)) reconciliationStarted = false;
    return { resumedCount: 0 };
  }
}

/** Parameters accepted by the hook's `queueUpload`. */
export type QueueParams = QueueUploadParams;

export interface UseUploadManagerResult {
  jobs: UploadJob[];
  isUploading: boolean;
  /** True when any job is in the server-confirmation phase. */
  isConfirming: boolean;
  /** True when any job has stalled (no progress for an extended period). */
  isStalled: boolean;
  /** True when the device reports no connectivity. Uploads are parked in
   *  'queued' and resume automatically on reconnect — surface this in the
   *  UI as "waiting for connection" rather than a stalled progress bar. */
  isOffline: boolean;
  /**
   * Aggregate completion fraction 0–1 across the project's jobs, based
   * on **real transmitted bytes** (not job count). This is the truthful
   * progress value — no fake interpolation.
   */
  progress: number;
  /** Total bytes across all jobs for the active project. */
  totalBytes: number;
  /** Total uploaded bytes across all jobs for the active project. */
  uploadedBytes: number;
  /** Aggregate rolling throughput (bytes/s) across in-flight jobs.
   *  Undefined until a real rate is measurable. */
  bytesPerSecond?: number;
  /** Estimated seconds remaining for the project's in-flight jobs at the
   *  current rolling rate. Undefined when the rate is unknown or zero. */
  etaSeconds?: number;
  queueUpload: (params: QueueParams) => Promise<string>;
  pauseJob: (jobId: string) => void;
  resumeJob: (jobId: string) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  retryJob: (jobId: string) => Promise<void>;
  isProjectComplete: boolean;
  /**
   * Wait until all jobs for the active project reach a settled state
   * (`completed`, `failed`, or `paused`). Resolves with the latest job
   * list so the caller can inspect `remoteUrl` on each completed job.
   * Pass `opts.signal` / `opts.timeoutMs` to bound the wait — without
   * them the wait can hang indefinitely when a connectivity drop
   * re-queues in-flight jobs (queued is not a settled state).
   */
  waitForCompletion: (opts?: {
    signal?: AbortSignal;
    timeoutMs?: number;
  }) => Promise<UploadJob[]>;
  /** Aggregate progress snapshot for the active project. */
  projectProgress: ProjectProgress;
  /** Remove all completed/failed jobs for the active project from storage. */
  clearProjectJobs: () => Promise<void>;
}

/**
 * React hook that exposes upload state for a project.
 *
 * Subscribes to the shared `UploadManager` and re-renders on any event.
 * When `projectId` is provided, `jobs` and `progress` are filtered to
 * that project; otherwise all jobs are surfaced.
 *
 * Progress is computed from **real bytes**: `sum(progress * sizeBytes) /
 * sum(sizeBytes)`. No fake interpolation, no stage percentages.
 */
export function useUploadManager(projectId?: string): UseUploadManagerResult {
  const accountScope = useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const manager = getSharedManager();
  const [jobSnapshot, setJobSnapshot] = useState<{ generation: number; jobs: UploadJob[] }>({ generation: -1, jobs: [] });
  const [tick, setTick] = useState(0);
  const tickRef = useRef(0);
  const lastUpdateRef = useRef(0);

  // Re-render on any event. We bump a counter rather than threading
  // per-event updates so the hook stays simple and resilient.
  //
  // Progress events fire on every XHR byte tick — dozens of times per
  // second for a fast connection. Re-rendering on each one swamps the
  // React reconciler and the UI thread. Throttle to ~10 fps (100ms) so
  // the progress bar still feels smooth without burning the JS thread.
  const forceUpdate = useCallback(() => {
    const now = Date.now();
    if (now - lastUpdateRef.current >= 100) {
      lastUpdateRef.current = now;
      tickRef.current += 1;
      setTick(tickRef.current);
    }
  }, []);

  useEffect(() => {
    const listener: UploadEventListener = () => forceUpdate();
    const unsubscribe = manager.subscribe(listener);
    // Reconcile persisted upload state on the first mount of any
    // useUploadManager consumer. The guard inside ensureReconciledOnStartup
    // makes this a no-op after the first call, so multiple consumers
    // mounting in the same session don't trigger redundant reconciliation.
    void ensureReconciledOnStartup();
    // Seed initial job list from the store.
    void (async () => {
      const scope = accountScope;
      if (projectId) {
        const snapshot = await manager.getJobs(projectId);
        if (isAccountScopeCurrent(scope)) setJobSnapshot({ generation: scope.generation, jobs: snapshot });
      } else {
        // Live manager snapshot; the store's load path intentionally turns
        // transient states into queued after process death.
        const all = await manager.getAllJobs();
        if (isAccountScopeCurrent(scope)) setJobSnapshot({ generation: scope.generation, jobs: all });
      }
    })().catch(() => {
      // Keep the last snapshot while a storage read is unavailable.
    });
    return unsubscribe;
  }, [manager, projectId, forceUpdate, accountScope]);

  // Refresh the job snapshot whenever we re-render (post-event).
  useEffect(() => {
    let cancelled = false;
    const scope = accountScope;
    void (async () => {
      const snapshot = projectId
        ? await manager.getJobs(projectId)
        : await manager.getAllJobs();
      if (!cancelled && isAccountScopeCurrent(scope)) {
        setJobSnapshot({ generation: scope.generation, jobs: snapshot });
      }
    })().catch(() => {
      // Keep the last snapshot while a storage read is unavailable.
    });
    return () => {
      cancelled = true;
    };
  }, [manager, projectId, tick, accountScope]);

  const filteredJobs = useMemo(
    () => jobSnapshot.generation === accountScope.generation ? jobSnapshot.jobs : [],
    [jobSnapshot, accountScope.generation],
  );

  const isUploading = useMemo(
    () =>
      filteredJobs.some(
        (j) =>
          j.status === 'uploading' ||
          j.status === 'queued' ||
          j.status === 'initiating' ||
          j.status === 'confirming' ||
          j.status === 'stalled',
      ),
    [filteredJobs],
  );

  /** True when any job is in the server-confirmation phase. */
  const isConfirming = useMemo(
    () => filteredJobs.some((j) => j.status === 'confirming'),
    [filteredJobs],
  );
  /** True when any job has stalled (no progress for an extended period). */
  const isStalled = useMemo(
    () => filteredJobs.some((j) => j.status === 'stalled'),
    [filteredJobs],
  );

  // Connectivity state — refreshed on every event tick (the manager emits
  // `connectivityChanged` when NetInfo flips the gate, which bumps `tick`
  // through the subscriber above and forces a re-render). Read live from
  // the manager so the value is never stale across reconnects.
  const isOffline = !manager.online;

  // Real byte progress: sum(progress * sizeBytes) / sum(sizeBytes).
  const { progress, totalBytes, uploadedBytes } = useMemo(() => {
    if (filteredJobs.length === 0) {
      return { progress: 0, totalBytes: 0, uploadedBytes: 0 };
    }
    let total = 0;
    let uploaded = 0;
    for (const j of filteredJobs) {
      total += j.sizeBytes;
      uploaded += j.progress * j.sizeBytes;
    }
    return {
      progress: total > 0 ? Math.min(1, uploaded / total) : 0,
      totalBytes: total,
      uploadedBytes: uploaded,
    };
  }, [filteredJobs]);

  const projectProgress = useMemo<ProjectProgress>(
    () => ({
      complete: filteredJobs.filter((j) => j.status === 'completed').length,
      total: filteredJobs.length,
      uploadedBytes,
      totalBytes,
      progress,
    }),
    [filteredJobs, uploadedBytes, totalBytes, progress],
  );

  // Rolling throughput + ETA — read live each render (tick bumps on every
  // progress event, throttled to ~10fps above).
  const { bytesPerSecond, etaSeconds } = projectId
    ? manager.getTransferStats(projectId)
    : { bytesPerSecond: undefined, etaSeconds: undefined };

  const isProjectComplete = useMemo(
    () => {
      // A cancelled row that survived a failed removal is terminal —
      // dropped work, not pending work.
      const pending = filteredJobs.filter((j) => j.status !== 'cancelled');
      return pending.length > 0
        && pending.every((j) => j.status === 'completed');
    },
    [filteredJobs],
  );

  const queueUpload = useCallback(
    (params: QueueParams) => manager.queueUpload(params),
    [manager],
  );
  const pauseJob = useCallback((jobId: string) => manager.pauseJob(jobId), [manager]);
  const resumeJob = useCallback(
    (jobId: string) => manager.resumeJob(jobId),
    [manager],
  );
  const cancelJob = useCallback((jobId: string) => manager.cancelJob(jobId), [manager]);
  const retryJob = useCallback((jobId: string) => manager.retryJob(jobId), [manager]);

  const waitForCompletion = useCallback(
    (opts?: { signal?: AbortSignal; timeoutMs?: number }) =>
      manager.waitForProjectCompletion(projectId ?? '', undefined, opts),
    [manager, projectId],
  );

  const clearProjectJobs = useCallback(
    () => manager.clearProjectJobs(projectId ?? ''),
    [manager, projectId],
  );

  // Memoize the return value so the object reference is stable across
  // re-renders when no underlying values have changed. Without this,
  // consumers that include `uploadManager` in useCallback/useEffect
  // dependency arrays would see a new reference on every render, causing
  // those callbacks/effects to re-run unnecessarily — a common source of
  // infinite update loops.
  return useMemo(
    () => ({
      jobs: filteredJobs,
      isUploading,
      isConfirming,
      isStalled,
      isOffline,
      progress,
      totalBytes,
      uploadedBytes,
      bytesPerSecond,
      etaSeconds,
      queueUpload,
      pauseJob,
      resumeJob,
      cancelJob,
      retryJob,
      isProjectComplete,
      waitForCompletion,
      projectProgress,
      clearProjectJobs,
    }),
    [
      filteredJobs,
      isUploading,
      isConfirming,
      isStalled,
      isOffline,
      progress,
      totalBytes,
      uploadedBytes,
      bytesPerSecond,
      etaSeconds,
      queueUpload,
      pauseJob,
      resumeJob,
      cancelJob,
      retryJob,
      isProjectComplete,
      waitForCompletion,
      projectProgress,
      clearProjectJobs,
    ],
  );
}
