import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUnknownOutcomeReconciliation } from './useUnknownOutcomeReconciliation';

function renderHook() {
  const result = { current: undefined as unknown as ReturnType<typeof useUnknownOutcomeReconciliation> };
  function Probe() {
    result.current = useUnknownOutcomeReconciliation();
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { result, unmount: () => act(() => renderer.unmount()) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useUnknownOutcomeReconciliation', () => {
  it('waits for async acknowledgement work before releasing reconciliation', async () => {
    const { result } = renderHook();
    let finishAcknowledgement!: () => void;
    const acknowledgement = new Promise<void>((resolve) => { finishAcknowledgement = resolve; });
    const onAcknowledged = vi.fn(() => acknowledgement);
    let outcome: Awaited<ReturnType<typeof result.current.reconcile<string>>> | undefined;

    await act(async () => {
      const pending = result.current.reconcile({
        lookup: async () => ({ status: 'acknowledged', value: 'offer-1' }),
        onAcknowledged,
        shouldContinue: () => true,
      });
      await Promise.resolve();
      expect(onAcknowledged).toHaveBeenCalledWith('offer-1');
      const concurrent = await result.current.reconcile({
        lookup: async () => ({ status: 'safe_to_retry' }),
        shouldContinue: () => true,
      });
      expect(concurrent).toEqual({ outcome: 'unresolved' });
      finishAcknowledgement();
      outcome = await pending;
    });

    expect(outcome).toEqual({ outcome: 'acknowledged', value: 'offer-1' });
    expect(result.current.isReconciling).toBe(false);
  });

  it('clears the polling interval when a wait reaches its timeout', async () => {
    const { result, unmount } = renderHook();
    const lookup = vi.fn()
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValueOnce({ status: 'safe_to_retry' });
    let pending!: ReturnType<typeof result.current.reconcile<string>>;

    await act(async () => {
      pending = result.current.reconcile({ lookup, shouldContinue: () => true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(vi.getTimerCount()).toBe(2); // the timeout and its continuation check

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
      await pending;
    });

    expect(lookup).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });

  it('clears cancellation timers and releases state when the owner stops while mounted', async () => {
    const { result, unmount } = renderHook();
    let shouldContinue = true;
    const lookup = vi.fn().mockResolvedValue({ status: 'processing' });
    let pending!: ReturnType<typeof result.current.reconcile<string>>;

    await act(async () => {
      pending = result.current.reconcile({ lookup, shouldContinue: () => shouldContinue });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.isReconciling).toBe(true);
    expect(vi.getTimerCount()).toBe(2);

    shouldContinue = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
      await pending;
    });

    expect(result.current.isReconciling).toBe(false);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });

  it('stops reconciliation callbacks after a real unmount during lookup', async () => {
    const { result, unmount } = renderHook();
    let finishLookup!: (value: { status: 'acknowledged'; value: string }) => void;
    const lookup = () => new Promise<{ status: 'acknowledged'; value: string }>((resolve) => {
      finishLookup = resolve;
    });
    const onAcknowledged = vi.fn();
    let pending!: ReturnType<typeof result.current.reconcile<string>>;

    await act(async () => {
      pending = result.current.reconcile({
        lookup,
        onAcknowledged,
        shouldContinue: () => true,
      });
      await Promise.resolve();
    });
    unmount();
    finishLookup({ status: 'acknowledged', value: 'offer-1' });
    await expect(pending).resolves.toEqual({ outcome: 'unresolved' });
    expect(onAcknowledged).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retains reconciliation ownership inside StrictMode', async () => {
    const result = { current: undefined as unknown as ReturnType<typeof useUnknownOutcomeReconciliation> };
    function Probe() {
      result.current = useUnknownOutcomeReconciliation();
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<React.StrictMode><Probe /></React.StrictMode>); });

    const onAcknowledged = vi.fn();
    let outcome!: Awaited<ReturnType<typeof result.current.reconcile<string>>>;
    await act(async () => {
      outcome = await result.current.reconcile({
        lookup: async () => ({ status: 'acknowledged', value: 'offer-1' }),
        onAcknowledged,
        shouldContinue: () => true,
      });
    });

    expect(outcome).toEqual({ outcome: 'acknowledged', value: 'offer-1' });
    expect(onAcknowledged).toHaveBeenCalledWith('offer-1');
    expect(result.current.isReconciling).toBe(false);
    act(() => renderer.unmount());
  });

  it('does not acknowledge a result if the owner stops during lookup', async () => {
    const { result, unmount } = renderHook();
    let shouldContinue = true;
    const onAcknowledged = vi.fn();
    let outcome!: Awaited<ReturnType<typeof result.current.reconcile<string>>>;
    await act(async () => {
      outcome = await result.current.reconcile({
        lookup: async () => {
          shouldContinue = false;
          return { status: 'acknowledged', value: 'offer-1' };
        },
        onAcknowledged,
        shouldContinue: () => shouldContinue,
      });
    });

    expect(outcome).toEqual({ outcome: 'unresolved' });
    expect(onAcknowledged).not.toHaveBeenCalled();
    unmount();
  });

  it('keeps a confirmed outcome when acknowledgement follow-up rejects', async () => {
    const { result, unmount } = renderHook();
    const failure = new Error('local follow-up failed');
    const onAcknowledgedError = vi.fn();
    let outcome!: Awaited<ReturnType<typeof result.current.reconcile<string>>>;
    await act(async () => {
      outcome = await result.current.reconcile({
        lookup: async () => ({ status: 'acknowledged', value: 'offer-1' }),
        onAcknowledged: async () => { throw failure; },
        onAcknowledgedError,
        shouldContinue: () => true,
      });
    });

    expect(outcome).toEqual({ outcome: 'acknowledged', value: 'offer-1' });
    expect(onAcknowledgedError).toHaveBeenCalledWith(failure, 'offer-1');
    unmount();
  });
});
