import { describe, expect, it, vi } from 'vitest';
import { AutosaveScheduler } from './autosaveScheduler';

// Snap save-cadence parity: the debounce is trailing (save after the
// user pauses), a hard interval cap keeps an edit storm from starving
// persistence, and immediate triggers cover save-on-import/background.
// The clock is injected — no fake timers race the assertions.

const makeClock = () => {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { task: () => void; at: number }>();
  return {
    schedule: (task: () => void, delayMs: number) => {
      const id = ++seq;
      timers.set(id, { task, at: now + delayMs });
      return id;
    },
    unschedule: (id: unknown) => { timers.delete(id as number); },
    pending: () => timers.size,
    advance: (ms: number) => {
      const until = now + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, t]) => t.at <= until)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].task();
      }
      now = until;
    },
  };
};

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('AutosaveScheduler', () => {
  it('saves once after the idle window and re-arms on every edit', async () => {
    const clock = makeClock();
    const onSave = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 100, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.noteEdit();
    clock.advance(50);
    scheduler.noteEdit(); // resets the trailing window
    clock.advance(99);
    expect(onSave).not.toHaveBeenCalled();
    clock.advance(1);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(scheduler.hasPendingEdits).toBe(false);
    scheduler.dispose();
  });

  it('caps a continuous edit storm at maxIntervalMs even while the debounce never elapses', async () => {
    const clock = makeClock();
    const onSave = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 100, maxIntervalMs: 250, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.noteEdit();
    for (let i = 0; i < 4; i++) {
      clock.advance(80); // edits keep arriving inside the idle window
      scheduler.noteEdit();
    }
    // 320ms of edits with no idle gap — the cap fired at 250ms.
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it('requestSaveNow flushes immediately — the save-on-import/background trigger', async () => {
    const clock = makeClock();
    const onSave = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 1000, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.requestSaveNow();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it('retries a failed save with backoff and reports exhaustion without dropping the dirty flag', async () => {
    const clock = makeClock();
    const onSave = vi.fn().mockRejectedValue(new Error('disk'));
    const onRetry = vi.fn();
    const onExhausted = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 10, maxRetries: 2, retryBaseDelayMs: 100, schedule: clock.schedule, unschedule: clock.unschedule, onRetry, onExhausted });
    scheduler.requestSaveNow();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, 100, expect.any(Error));
    clock.advance(100);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenLastCalledWith(2, 200, expect.any(Error));
    clock.advance(200);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(onExhausted).toHaveBeenCalledOnce();
    // The work is not silently dropped — the next edit re-arms the cycle.
    expect(scheduler.hasPendingEdits).toBe(true);
    scheduler.noteEdit();
    clock.advance(10);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(4);
    scheduler.dispose();
  });

  it('parks a deferred save without retrying and resumes on an explicit wake-up', async () => {
    const clock = makeClock();
    let outcome: void | 'deferred' = 'deferred';
    const onSave = vi.fn(() => outcome);
    const onRetry = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 100, schedule: clock.schedule, unschedule: clock.unschedule, onRetry });
    scheduler.noteEdit();
    clock.advance(100);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(scheduler.hasPendingEdits).toBe(true);
    expect(onRetry).not.toHaveBeenCalled();
    expect(clock.pending()).toBe(0);

    // Further edits and lifecycle flushes cannot retry a save whose blocker
    // may have become a permanent deletion after the undo window.
    scheduler.noteEdit();
    scheduler.requestSaveNow();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(clock.pending()).toBe(0);

    outcome = undefined;
    scheduler.wakeDeferred();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(scheduler.hasPendingEdits).toBe(false);
    scheduler.dispose();
  });

  it('never overlaps saves — an edit mid-save re-arms a trailing save', async () => {
    const clock = makeClock();
    let release!: () => void;
    const onSave = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; })).mockResolvedValue(undefined);
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 100, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.requestSaveNow();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(scheduler.isSaving).toBe(true);
    scheduler.noteEdit(); // lands while the first save is in flight
    release();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    clock.advance(100);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(scheduler.hasPendingEdits).toBe(false);
    scheduler.dispose();
  });

  it('markClean cancels a pending save — an explicit save landed outside', async () => {
    const clock = makeClock();
    const onSave = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 100, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.noteEdit();
    scheduler.markClean();
    clock.advance(1000);
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(scheduler.hasPendingEdits).toBe(false);
    scheduler.dispose();
  });

  it('stops firing after dispose', async () => {
    const clock = makeClock();
    const onSave = vi.fn();
    const scheduler = new AutosaveScheduler({ onSave, idleMs: 10, schedule: clock.schedule, unschedule: clock.unschedule });
    scheduler.noteEdit();
    scheduler.dispose();
    clock.advance(1000);
    await flush();
    expect(onSave).not.toHaveBeenCalled();
  });
});
