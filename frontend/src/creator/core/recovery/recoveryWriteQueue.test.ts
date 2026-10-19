import { describe, expect, it, vi } from 'vitest';

import type { JournalEntry } from '../projectStore/projectTypes';
import { RecoveryWriteQueue } from './recoveryWriteQueue';
import type { RecoveryWriteTarget } from './recoveryWriteQueue';

// Deferred-write retry (snap_editor_recovery `scheduleWriteRetry`):
// a recovery-model write that finds the store unwritable is queued and
// retried, never dropped and never allowed to fail the save that
// produced it. The store and the scheduler are faked — no device, no
// real timers.

const makeEntry = (projectId = 'proj_a', timestamp = 1_000): JournalEntry => ({
  projectId,
  action: 'save-draft',
  timestamp,
  lastEditTime: timestamp,
  hasUserEdit: true,
});

/** Drain the microtask queue so fire-and-forget retries settle. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class FakeStore implements RecoveryWriteTarget {
  written: JournalEntry[] = [];
  cleared = 0;
  /** Writes throw while this counter is positive — an unready store. */
  failures = 0;

  async writeRecoveryModel(entry: JournalEntry): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('store not ready');
    }
    this.written.push(entry);
  }

  async clearRecoveryModel(): Promise<void> {
    this.cleared += 1;
  }
}

function harness(options: ConstructorParameters<typeof RecoveryWriteQueue>[1] = {}) {
  const store = new FakeStore();
  const tasks: Array<{ task: () => void; delayMs: number }> = [];
  const unschedule = vi.fn();
  const onWriteRetried = vi.fn();
  const onWriteExhausted = vi.fn();
  const queue = new RecoveryWriteQueue(store, {
    baseDelayMs: 100,
    schedule: (task, delayMs) => {
      tasks.push({ task, delayMs });
      return tasks.length;
    },
    unschedule,
    onWriteRetried,
    onWriteExhausted,
    ...options,
  });
  const runScheduled = async () => {
    tasks.shift()?.task();
    await settle();
  };
  return { queue, store, tasks, unschedule, onWriteRetried, onWriteExhausted, runScheduled };
}

describe('RecoveryWriteQueue', () => {
  it('persists immediately when the store accepts the model', async () => {
    const { queue, store, tasks } = harness();
    const entry = makeEntry();
    await expect(queue.writeRecoveryModel(entry)).resolves.toBe('persisted');
    expect(store.written).toEqual([entry]);
    expect(queue.hasPendingWrite).toBe(false);
    expect(tasks).toHaveLength(0);
  });

  it('defers a rejected write and retries it when the store recovers', async () => {
    const { queue, store, tasks, runScheduled } = harness();
    store.failures = 1;
    const entry = makeEntry();
    await expect(queue.writeRecoveryModel(entry)).resolves.toBe('deferred');
    expect(queue.hasPendingWrite).toBe(true);
    expect(store.written).toHaveLength(0);
    expect(tasks).toEqual([{ task: expect.any(Function), delayMs: 100 }]);

    await runScheduled();
    expect(store.written).toEqual([entry]);
    expect(queue.hasPendingWrite).toBe(false);
    expect(queue.pendingRetryAttempts).toBe(0);
  });

  it('backs off exponentially across retries', async () => {
    const { queue, store, tasks } = harness();
    store.failures = 3;
    await queue.writeRecoveryModel(makeEntry());
    await tasks.shift()!.task(); await settle();
    await tasks.shift()!.task(); await settle();
    // Retry delays pushed so far: 100 (attempt 1), 200 (attempt 2),
    // 400 (attempt 3, still queued).
    expect(tasks.map((t) => t.delayMs)).toEqual([400]);
    expect(queue.pendingRetryAttempts).toBe(3);
    expect(store.written).toHaveLength(0);
  });

  it('keeps only the latest model while a write is deferred (last-write-wins)', async () => {
    const { queue, store, unschedule, runScheduled } = harness();
    store.failures = 2;
    const stale = makeEntry('proj_a', 1_000);
    const fresh = makeEntry('proj_a', 2_000);

    await queue.writeRecoveryModel(stale);
    await queue.writeRecoveryModel(fresh);
    // The stale retry timer is canceled and the fresh model earns a new
    // budget — one retry is scheduled for `fresh`, not a second attempt.
    expect(unschedule).toHaveBeenCalledTimes(1);
    expect(queue.pendingRetryAttempts).toBe(1);

    store.failures = 0;
    await runScheduled();
    // The retried write is the fresh model — the stale revision is gone.
    expect(store.written).toEqual([fresh]);
  });

  it('stops scheduling past the retry budget but keeps the model queued', async () => {
    const { queue, store, tasks, onWriteExhausted, runScheduled } = harness({ maxAttempts: 2 });
    store.failures = 10;
    const entry = makeEntry();

    await queue.writeRecoveryModel(entry);
    await runScheduled(); // retry 1 fails
    await runScheduled(); // retry 2 fails → budget exhausted
    expect(onWriteExhausted).toHaveBeenCalledWith(entry, expect.any(Error));
    expect(tasks).toHaveLength(0);
    expect(queue.hasPendingWrite).toBe(true);

    // A later flush (store ready again) still lands the model.
    store.failures = 0;
    await expect(queue.flushPending()).resolves.toBe(true);
    expect(store.written).toEqual([entry]);
  });

  it('checkpoint drops the queued write so a canceled retry cannot resurrect it', async () => {
    const { queue, store, tasks, runScheduled } = harness();
    store.failures = 1;
    await queue.writeRecoveryModel(makeEntry());
    expect(tasks).toHaveLength(1);

    await queue.clearRecoveryModel();
    expect(store.cleared).toBe(1);
    expect(queue.hasPendingWrite).toBe(false);

    await runScheduled();
    expect(store.written).toHaveLength(0);
  });

  it('discardPending only drops the queued model for the deleted draft', async () => {
    const { queue, store } = harness();
    store.failures = 1;
    await queue.writeRecoveryModel(makeEntry('proj_a'));

    queue.discardPending('proj_b');
    expect(queue.hasPendingWrite).toBe(true);

    queue.discardPending('proj_a');
    expect(queue.hasPendingWrite).toBe(false);
  });

  it('dedupes concurrent flushes onto a single store write', async () => {
    const { queue, store } = harness();
    store.failures = 1;
    const entry = makeEntry();
    await queue.writeRecoveryModel(entry);
    store.failures = 0;
    const [a, b] = await Promise.all([queue.flushPending(), queue.flushPending()]);
    expect([a, b]).toEqual([true, true]);
    expect(store.written).toEqual([entry]);
  });
});
