/**
 * Deferred-write retry for the editor recovery model.
 *
 * Snapchat's `snap_editor_recovery` persists its recovery model through a
 * store that may not be ready when the write lands: `writeRecoveryModel`
 * is retried via `scheduleWriteRetry` instead of being dropped or failing
 * the operation that produced it. This queue implements the same contract
 * for the crash journal:
 *
 *  - `writeRecoveryModel(entry)` attempts the write immediately. When the
 *    target throws (disk pressure, store not yet mounted), the entry is
 *    retained and retried with exponential backoff.
 *  - Last-write-wins: a newer model supersedes any queued write — recovery
 *    only ever needs the most recent session snapshot.
 *  - `flushPending()` drains a deferred write once the store is known to
 *    be ready (recovery-on-launch calls it after init resolves).
 *  - `clearRecoveryModel()` is the checkpoint: it lets an in-flight retry
 *    settle before clearing so a late write cannot land after the
 *    checkpoint and masquerade as a crashed session.
 *  - Retries are bounded. On exhaustion the entry stays queued and the
 *    next `writeRecoveryModel`/`flushPending` re-arms the budget — the
 *    model is never silently discarded while the process lives.
 *
 * The queue is pure: the durable target and the scheduler are injected,
 * so tests run without a device filesystem or real timers.
 */

import type { JournalEntry } from '../projectStore/projectTypes';

/** Durable endpoint the queue retries against. */
export interface RecoveryWriteTarget {
  writeRecoveryModel(entry: JournalEntry): Promise<void>;
  clearRecoveryModel(): Promise<void>;
}

export interface RecoveryWriteQueueOptions {
  /** Retry budget after the initial write. Default 4 (5 total tries). */
  maxAttempts?: number;
  /** Base backoff in ms; each retry doubles it. Default 500. */
  baseDelayMs?: number;
  /** Injectable scheduler — defaults to the platform timer. */
  schedule?: (task: () => void, delayMs: number) => unknown;
  /** Injectable cancel for `schedule`. */
  unschedule?: (timer: unknown) => void;
  /** Called each time a retry is scheduled (attempt is 1-based). */
  onWriteRetried?: (entry: JournalEntry, attempt: number, delayMs: number) => void;
  /** Called when the retry budget is exhausted; the entry stays queued. */
  onWriteExhausted?: (entry: JournalEntry, error: unknown) => void;
}

export type RecoveryWriteResult = 'persisted' | 'deferred';

const DEFAULT_MAX_ATTEMPTS = 4;
const DEFAULT_BASE_DELAY_MS = 500;

export class RecoveryWriteQueue {
  private readonly target: RecoveryWriteTarget;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly schedule: (task: () => void, delayMs: number) => unknown;
  private readonly unschedule: (timer: unknown) => void;
  private readonly onWriteRetried?: RecoveryWriteQueueOptions['onWriteRetried'];
  private readonly onWriteExhausted?: RecoveryWriteQueueOptions['onWriteExhausted'];

  /** The queued recovery model — at most one, latest revision only. */
  private pending: JournalEntry | null = null;
  private timer: unknown = null;
  private retryAttempts = 0;
  /** Serialize every target operation, including initial writes and clears. */
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private timerGeneration = 0;

  constructor(target: RecoveryWriteTarget, options: RecoveryWriteQueueOptions = {}) {
    this.target = target;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.schedule =
      options.schedule ?? ((task, delayMs) => setTimeout(task, delayMs));
    this.unschedule =
      options.unschedule ??
      ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
    this.onWriteRetried = options.onWriteRetried;
    this.onWriteExhausted = options.onWriteExhausted;
  }

  /** Whether a recovery model is queued waiting on a writable store. */
  get hasPendingWrite(): boolean {
    return this.pending !== null;
  }

  /** How many retries have been scheduled for the pending write. */
  get pendingRetryAttempts(): number {
    return this.retryAttempts;
  }

  /**
   * Persist a recovery model. Returns 'persisted' when the write landed
   * before completion, 'deferred' when the store rejected it or a newer
   * operation superseded it. Never throws for a target
   * failure — recovery bookkeeping must not fail the operation it
   * protects.
   */
  async writeRecoveryModel(entry: JournalEntry): Promise<RecoveryWriteResult> {
    // Last-write-wins: a newer model replaces the queued revision and
    // earns a fresh retry budget.
    this.pending = entry;
    const generation = ++this.generation;
    this.retryAttempts = 0;
    this.cancelScheduled();
    return this.enqueue(async () => {
      if (this.generation !== generation) return 'deferred';
      try {
        await this.target.writeRecoveryModel(entry);
        if (this.generation === generation) this.pending = null;
        return 'persisted';
      } catch (error) {
        if (this.generation === generation) this.scheduleRetry(error);
        return 'deferred';
      }
    });
  }

  /**
   * Drain the deferred write. Call when the store becomes ready — e.g.
   * after store init resolves on launch — or from the retry timer.
   * Resolves `true` when nothing remains queued.
   */
  async flushPending(): Promise<boolean> {
    return this.enqueue(async () => {
      const entry = this.pending;
      if (!entry) return true;
      const generation = this.generation;
      try {
        await this.target.writeRecoveryModel(entry);
        if (this.generation === generation) {
          this.pending = null;
          this.retryAttempts = 0;
          this.cancelScheduled();
        }
        return this.pending === null;
      } catch (error) {
        // A newer model may have superseded this entry while the write
        // was in flight — only re-arm when this entry is still pending.
        if (this.generation === generation) this.scheduleRetry(error);
        return false;
      }
    });
  }

  /**
   * Checkpoint — drop any queued write and clear the persisted model.
   * Orders all earlier writes before the clear (a write landing after it would
   * leave a stale marker that reads as a crashed session).
   */
  async clearRecoveryModel(): Promise<void> {
    this.pending = null;
    this.generation += 1;
    this.retryAttempts = 0;
    this.cancelScheduled();
    await this.enqueue(() => this.target.clearRecoveryModel());
  }

  /**
   * Drop the queued write without touching the durable model — e.g. the
   * draft the model belonged to was deleted. When `projectId` is given,
   * only a pending write for that project is discarded; a queued model
   * for a different session is left alone.
   */
  async discardPending(projectId?: string): Promise<void> {
    if (projectId === undefined || this.pending?.projectId === projectId) {
      this.pending = null;
      this.generation += 1;
      this.retryAttempts = 0;
      this.cancelScheduled();
    }
    // The target cannot cancel an already-started write. Wait for it before
    // the caller checks or clears the durable journal for the deleted draft.
    await this.enqueue(async () => {});
  }

  private scheduleRetry(error: unknown): void {
    const entry = this.pending;
    if (!entry) return;
    if (this.retryAttempts >= this.maxAttempts) {
      this.onWriteExhausted?.(entry, error);
      return;
    }
    this.retryAttempts += 1;
    const delayMs = this.baseDelayMs * 2 ** (this.retryAttempts - 1);
    this.onWriteRetried?.(entry, this.retryAttempts, delayMs);
    const timerGeneration = ++this.timerGeneration;
    this.timer = this.schedule(() => {
      if (timerGeneration !== this.timerGeneration) return;
      this.timer = null;
      void this.flushPending();
    }, delayMs);
  }

  private cancelScheduled(): void {
    this.timerGeneration += 1;
    if (this.timer === null) return;
    this.unschedule(this.timer);
    this.timer = null;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}
