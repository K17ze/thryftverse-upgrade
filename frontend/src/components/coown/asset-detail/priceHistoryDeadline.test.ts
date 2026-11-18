import { afterEach, describe, expect, it, vi } from 'vitest';
import { withPriceHistoryDeadline } from './priceHistoryDeadline';

describe('withPriceHistoryDeadline', () => {
  afterEach(() => vi.useRealTimers());

  it('clears the deadline and rejects when the request throws synchronously', async () => {
    vi.useFakeTimers();
    const bounded = withPriceHistoryDeadline(() => { throw new Error('invalid request'); }, 1_000);
    await expect(bounded.promise).rejects.toThrow('invalid request');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a stalled request at the deadline', async () => {
    vi.useFakeTimers();
    let signal!: AbortSignal;
    const bounded = withPriceHistoryDeadline((requestSignal) => {
      signal = requestSignal;
      return new Promise<string>((_resolve, reject) => {
        requestSignal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
      });
    }, 1_000);
    const result = bounded.promise.catch((error: Error) => error);

    await vi.advanceTimersByTimeAsync(1_000);
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ message: 'Price history request timed out' });
    expect(signal.aborted).toBe(true);
    await expect(bounded.promise).rejects.toThrow('Price history request timed out');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores a late result after timeout wins', async () => {
    vi.useFakeTimers();
    let resolveRequest!: (value: string) => void;
    const bounded = withPriceHistoryDeadline(() => new Promise<string>((resolve) => {
      resolveRequest = resolve;
    }), 1_000);
    const result = bounded.promise.catch((error: Error) => error);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toMatchObject({ message: 'Price history request timed out' });
    resolveRequest('late result');
    await expect(bounded.promise).rejects.toThrow('Price history request timed out');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the deadline when the request succeeds', async () => {
    vi.useFakeTimers();
    let signal!: AbortSignal;
    const bounded = withPriceHistoryDeadline((requestSignal) => {
      signal = requestSignal;
      return Promise.resolve('history');
    }, 1_000);

    await expect(bounded.promise).resolves.toBe('history');
    expect(signal.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts on effect cleanup and settles the cancelled request without a deadline timer', async () => {
    vi.useFakeTimers();
    let signal!: AbortSignal;
    const bounded = withPriceHistoryDeadline((requestSignal) => {
      signal = requestSignal;
      return new Promise<string>((_resolve, reject) => {
        requestSignal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
      });
    }, 1_000);
    const result = bounded.promise.catch((error: Error) => error);

    bounded.cancel();
    expect(signal.aborted).toBe(true);
    expect(await result).toMatchObject({ message: 'Request aborted' });
    expect(vi.getTimerCount()).toBe(0);
  });
});
