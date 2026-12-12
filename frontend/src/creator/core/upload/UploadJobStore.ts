import AsyncStorage from '@react-native-async-storage/async-storage';
import type { UploadJob } from './UploadTypes';
import { getAccountScope, isAccountScopeCurrent } from '../../../lib/accountScope';

const mutationChains = new Map<string, Promise<void>>();

/**
 * Persistent job store for the upload manager.
 *
 * Only job *metadata* + multipart session state is persisted — never the
 * media payload. This keeps AsyncStorage writes small and fast even for
 * large media files. The store is intentionally simple: a single JSON
 * array under one key. Job counts are bounded by the number of assets in
 * a creator project, which is small enough that a full load/save per
 * mutation is acceptable.
 *
 * ## Session persistence
 *
 * For multipart uploads, the full `UploadSession` (including per-part
 * ETags and statuses) is persisted as part of the job. On app restart,
 * `loadJobs()` returns jobs with their sessions intact, so the manager
 * can resume at the last completed part — not byte zero.
 *
 * ## Migration
 *
 * Jobs persisted by the previous (whole-Blob PUT) schema are detected by
 * the absence of `localPath` and are silently discarded. They cannot be
 * resumed by the new multipart-aware manager.
 */
export class UploadJobStore {
  private storageKey: string;
  private readonly accountScope = getAccountScope();
  private readonly scoped: boolean;

  constructor(storageKey?: string) {
    this.scoped = storageKey === undefined;
    // Ownerless legacy data remains at its old key and is never read,
    // adopted, rewritten, or removed. No persistence is available until
    // authentication establishes a verified owner.
    this.storageKey = storageKey ?? (this.accountScope.ownerId
      ? `creator_upload_jobs_v2:${encodeURIComponent(this.accountScope.ownerId)}`
      : '');
  }

  /**
   * Load all persisted jobs. Returns an empty array when none exist.
   * Discards jobs in the old format (missing `localPath`).
   */
  async loadJobs(): Promise<UploadJob[]> {
    if (!this.canAccess()) return [];
    const jobs = await this.readJobs();
    return jobs.map((job) => {
      // A process kill cannot leave an active native/XHR task attached to
      // this JS runtime. Rehydrate transient work as queued so the manager
      // restarts it instead of polling an impossible `uploading` state.
      if (job.status === 'uploading' || job.status === 'initiating'
        || job.status === 'stalled' || job.status === 'confirming') {
        return { ...job, status: 'queued' as const, error: undefined };
      }
      // Versionless jobs completed by the old manager contain only an
      // unverified presign URL. They must re-enter the trusted pipeline.
      if (job.status === 'completed' && (!job.finalizationId || !job.remoteUrl)) {
        return {
          ...job,
          status: 'queued' as const,
          progress: 0,
          remoteUrl: undefined,
          error: undefined,
          retries: 0,
        };
      }
      return job;
    });
  }

  private async readJobs(): Promise<UploadJob[]> {
    if (!this.canAccess()) return [];
    const raw = await AsyncStorage.getItem(this.storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error('Upload queue data is invalid.');
    // Filter out jobs persisted by the old schema (whole-Blob PUT).
    // Old jobs have `localUri` instead of `localPath` and `state`
    // instead of `status`.
    return parsed.filter(
      (j): j is UploadJob =>
        typeof j === 'object' &&
        j !== null &&
        'localPath' in j &&
        'status' in j,
    );
  }

  /** Persist the full job list, replacing any previous value. */
  async saveJobs(jobs: UploadJob[]): Promise<void> {
    if (!this.canAccess()) return;
    await this.enqueueMutation(async () => {
      await this.writeJobs(jobs);
    });
  }

  /** Add a new job and persist. */
  async addJob(job: UploadJob): Promise<void> {
    if (!this.canAccess()) return;
    await this.enqueueMutation(async () => {
      const jobs = await this.readJobs();
      jobs.push(job);
      // The manager starts the transport as soon as addJob resolves. The
      // initial row is therefore the recovery boundary: if it was not
      // durably written, accepting the job would permit an upload that
      // cannot be resumed after process death. Later checkpoints remain
      // best effort so a transient storage outage does not abort bytes
      // already in flight.
      await this.writeJobs(jobs, true);
    });
  }

  /** Apply partial updates to a job and persist. */
  async updateJob(jobId: string, updates: Partial<UploadJob>): Promise<void> {
    if (!this.canAccess()) return;
    try {
      await this.enqueueMutation(async () => {
        const jobs = await this.readJobs();
        const idx = jobs.findIndex((j) => j.id === jobId);
        if (idx === -1) return;
        jobs[idx] = {
          ...jobs[idx],
          ...updates,
          updatedAt: Date.now(),
        };
        await this.writeJobs(jobs);
      });
    } catch {
      // Keep the in-memory transfer running without replacing unread data.
      // A later checkpoint can persist after storage recovers.
    }
  }

  /** Remove a job and persist. */
  async removeJob(jobId: string): Promise<void> {
    if (!this.canAccess()) return;
    await this.enqueueMutation(async () => {
      const jobs = await this.readJobs();
      const next = jobs.filter((j) => j.id !== jobId);
      await this.writeJobs(next);
    });
  }

  /** Return all jobs belonging to a project. */
  async getJobsByProject(projectId: string): Promise<UploadJob[]> {
    const jobs = await this.loadJobs();
    return jobs.filter((j) => j.projectId === projectId);
  }

  /**
   * Return all jobs that may still need work. `completed` and `cancelled`
   * are terminal — a cancelled row that survived a failed removal is dead
   * history, never pending work.
   */
  async getPendingJobs(): Promise<UploadJob[]> {
    const jobs = await this.loadJobs();
    return jobs.filter(
      (j) => j.status !== 'completed' && j.status !== 'cancelled',
    );
  }

  private async writeJobs(jobs: UploadJob[], required = false): Promise<void> {
    if (!this.canAccess()) return;
    try {
      await AsyncStorage.setItem(this.storageKey, JSON.stringify(jobs));
    } catch {
      if (required) throw new Error('Upload job could not be saved for recovery.');
      // Storage failures must not abort an in-flight upload. The manager
      // continues from memory and surfaces transport failures separately.
    }
  }

  private canAccess(): boolean {
    return Boolean(this.storageKey)
      && (!this.scoped || isAccountScopeCurrent(this.accountScope));
  }

  private enqueueMutation(operation: () => Promise<void>): Promise<void> {
    if (!this.storageKey) return Promise.resolve();
    // Serialize by durable key across manager generations. This prevents a
    // late checkpoint from an old same-owner manager racing a new session.
    const previous = mutationChains.get(this.storageKey) ?? Promise.resolve();
    const next = previous.then(async () => {
      if (this.canAccess()) await operation();
    }, async () => {
      if (this.canAccess()) await operation();
    });
    mutationChains.set(this.storageKey, next.catch(() => undefined));
    return next;
  }
}
