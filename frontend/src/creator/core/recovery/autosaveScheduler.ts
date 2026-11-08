/**
 * AutosaveScheduler — draft-save cadence for the composer.
 *
 * Snapchat persists Spotlight/Composer drafts continuously so a crash or
 * force-quit never loses work (REA: com.snap.modules.spotlight_drafts +
 * TimelineCameraImportContainerView, whose import container persists the
 * timeline draft on media import — "save-on-import"). The cadence has
 * three parts:
 *
 *  1. Trailing debounce — a save fires `idleMs` after the last edit.
 *     Rapid edits re-arm the timer so a save never lands per keystroke.
 *  2. Max-interval cap — the debounce alone starves persistence during a
 *     continuous edit storm (every new edit pushes the trailing timer
 *     out). Once a burst is `maxIntervalMs` old, a save fires even while
 *     the user is still editing, bounding worst-case work loss.
 *  3. Immediate triggers — `requestSaveNow()` flushes at once, the same
 *     semantics as Snap's save-on-import / save-on-background hooks.
 *
 * A failed save is retried with bounded exponential backoff (the same
 * `scheduleWriteRetry` family of semantics as the recovery write queue):
 * retries are capped, and on exhaustion the dirty flag stays set — the
 * next `noteEdit()` re-arms the cycle rather than dropping the work.
 *
 * Saves never overlap: an edit arriving while a save is in flight marks
 * a rerun that re-arms the idle window once the save settles, so the
 * persisted revision always converges to the newest edit.
 *
 * The module is pure: timer, cancel, and the save thunk are injected, so
 * tests run without platform timers or storage.
 */

export interface AutosaveSchedulerOptions {
  /** Persist the current working document. Return `deferred` when it is temporarily blocked. */
  onSave: () => void | 'deferred' | 'rerun' | Promise<void | 'deferred' | 'rerun'>;
  /** Idle debounce after the last edit. Default 4000 (4s). */
  idleMs?: number;
  /**
   * Hard ceiling on a burst of edits: a save fires at least this often
   * during continuous editing. Default 30000 (30s).
   */
  maxIntervalMs?: number;
  /** Bounded save-failure retries. Default 2 (3 total tries). */
  maxRetries?: number;
  /** Base backoff in ms; doubles each retry. Default 1500. */
  retryBaseDelayMs?: number;
  /** Injectable scheduler — defaults to the platform timer. */
  schedule?: (task: () => void, delayMs: number) => unknown;
  /** Injectable cancel for `schedule`. */
  unschedule?: (timer: unknown) => void;
  /** Called each time a save retry is scheduled (attempt is 1-based). */
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
  /**
   * Called when the retry budget is exhausted. The dirty flag is kept —
   * the next edit re-arms the cycle.
   */
  onExhausted?: (error: unknown) => void;
  /** Called after each successful save. */
  onSaved?: () => void;
}

const DEFAULT_IDLE_MS = 4000;
const DEFAULT_MAX_INTERVAL_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 1500;

export class AutosaveScheduler {
  private readonly onSave: AutosaveSchedulerOptions['onSave'];
  private readonly idleMs: number;
  private readonly maxIntervalMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly schedule: (task: () => void, delayMs: number) => unknown;
  private readonly unschedule: (timer: unknown) => void;
  private readonly onRetry?: AutosaveSchedulerOptions['onRetry'];
  private readonly onExhausted?: AutosaveSchedulerOptions['onExhausted'];
  private readonly onSaved?: AutosaveSchedulerOptions['onSaved'];

  /** Unsaved edits exist. */
  private dirty = false;
  /** A save fired while edits were still landing. */
  private rerunRequested = false;
  private idleTimer: unknown = null;
  private capTimer: unknown = null;
  private retryTimer: unknown = null;
  private retries = 0;
  private inFlight = false;
  private deferred = false;
  private deferredWakeRequested = false;
  private disposed = false;

  constructor(options: AutosaveSchedulerOptions) {
    this.onSave = options.onSave;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.maxIntervalMs = options.maxIntervalMs ?? DEFAULT_MAX_INTERVAL_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_MS;
    this.schedule =
      options.schedule ?? ((task, delayMs) => setTimeout(task, delayMs));
    this.unschedule =
      options.unschedule ??
      ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
    this.onRetry = options.onRetry;
    this.onExhausted = options.onExhausted;
    this.onSaved = options.onSaved;
  }

  /** Whether unsaved edits are waiting on the cadence. */
  get hasPendingEdits(): boolean {
    return this.dirty;
  }

  /** Whether a save is currently in flight. */
  get isSaving(): boolean {
    return this.inFlight;
  }

  /**
   * Register an edit. Re-arms the trailing debounce; the first edit of a
   * burst also arms the max-interval cap so a continuous storm cannot
   * starve persistence.
   */
  noteEdit(): void {
    if (this.disposed) return;
    this.dirty = true;
    if (this.deferred) return;
    if (this.inFlight) {
      // The save in flight already captured its revision — this edit
      // needs a trailing pass once it settles.
      this.rerunRequested = true;
      return;
    }
    this.arm('idleTimer', this.idleMs, () => this.flush());
    this.armCap();
  }

  /**
   * Immediate save trigger — save-on-import / background / exit parity.
   * Bypasses the debounce; the in-flight rerun rule still applies, so a
   * trigger during a save marks a rerun instead of overlapping writes.
   */
  requestSaveNow(): void {
    if (this.disposed) return;
    this.dirty = true;
    if (this.deferred) return;
    this.flush();
  }

  /** Resume a parked save after its external blocker is known to be gone. */
  wakeDeferred(): void {
    if (this.disposed) return;
    if (this.inFlight) {
      this.deferredWakeRequested = true;
      return;
    }
    if (!this.deferred) return;
    this.deferred = false;
    this.dirty = true;
    this.flush();
  }

  /**
   * A save landed through another path (explicit Save & Close). Clears
   * the pending cadence — but an in-flight scheduled save still settles
   * normally, and only a rerun it already requested is preserved.
   */
  markClean(): void {
    this.dirty = false;
    this.deferred = false;
    this.deferredWakeRequested = false;
    this.retries = 0;
    this.cancelTimer('idleTimer');
    this.cancelTimer('capTimer');
    this.cancelTimer('retryTimer');
  }

  /** Stop the cadence. An in-flight save still settles. */
  dispose(): void {
    this.disposed = true;
    this.cancelTimer('idleTimer');
    this.cancelTimer('capTimer');
    this.cancelTimer('retryTimer');
  }

  private flush(): void {
    if (this.disposed || !this.dirty) return;
    if (this.inFlight) {
      // Never overlap writes: the newest revision is picked up when the
      // in-flight save settles.
      this.rerunRequested = true;
      return;
    }
    // The pending save now covers every edit so far — both cadence
    // timers are consumed by this flush.
    this.cancelTimer('idleTimer');
    this.cancelTimer('capTimer');
    this.cancelTimer('retryTimer');
    this.inFlight = true;
    void Promise.resolve()
      .then(() => this.onSave())
      .then((outcome) => {
        if (outcome === 'rerun') {
          // The save covered an older document identity; pick up the
          // current document once this serialization slot is released.
          this.retries = 0;
          this.deferred = false;
          this.rerunRequested = false;
          this.deferredWakeRequested = false;
          if (this.dirty) {
            this.arm('idleTimer', this.idleMs, () => this.flush());
            this.armCap();
          }
          return;
        }
        if (outcome === 'deferred') {
          // A temporary veto (for example, a draft inside its delete-undo
          // window) is neither a successful save nor a storage failure. Keep
          // dirty state but do not spend the failure retry budget. An explicit
          // wake-up or a later edit will try again.
          this.retries = 0;
          this.deferred = true;
          this.rerunRequested = false;
          if (this.deferredWakeRequested) {
            this.deferredWakeRequested = false;
            this.deferred = false;
            this.arm('idleTimer', this.idleMs, () => this.flush());
            this.armCap();
          }
          return;
        }
        this.deferred = false;
        this.deferredWakeRequested = false;
        this.retries = 0;
        this.onSaved?.();
        if (this.rerunRequested) {
          // Edits landed mid-save: stay dirty and re-arm the trailing
          // window rather than racing a second write.
          this.rerunRequested = false;
          this.arm('idleTimer', this.idleMs, () => this.flush());
          this.armCap();
        } else {
          this.dirty = false;
        }
      })
      .catch((error: unknown) => {
        if (this.retries < this.maxRetries) {
          this.retries += 1;
          const delayMs = this.retryBaseDelayMs * 2 ** (this.retries - 1);
          this.onRetry?.(this.retries, delayMs, error);
          this.arm('retryTimer', delayMs, () => this.flush());
        } else {
          // Budget exhausted: keep dirty so the next edit re-arms the
          // cycle — the work is never silently dropped while mounted.
          this.onExhausted?.(error);
        }
      })
      .finally(() => {
        this.inFlight = false;
      });
  }

  /** Arm the burst cap once; a burst's cap survives per-edit re-arms. */
  private armCap(): void {
    if (this.capTimer !== null) return;
    this.arm('capTimer', this.maxIntervalMs, () => this.flush());
  }

  private arm(
    slot: 'idleTimer' | 'capTimer' | 'retryTimer',
    delayMs: number,
    task: () => void,
  ): void {
    this.cancelTimer(slot);
    this[slot] = this.schedule(() => {
      this[slot] = null;
      task();
    }, delayMs);
  }

  private cancelTimer(slot: 'idleTimer' | 'capTimer' | 'retryTimer'): void {
    if (this[slot] === null) return;
    this.unschedule(this[slot]);
    this[slot] = null;
  }
}
