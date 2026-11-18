import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchBook } = vi.hoisted(() => ({ fetchBook: vi.fn() }));
vi.mock('../services/marketApi', () => ({ fetchCoOwnOrderBook: fetchBook }));
vi.mock('../platform/realtime', () => ({ useRealtimeSafe: () => null }));

import { useCoOwnOrderBookStream } from '../hooks/useCoOwnOrderBookStream';
import type { CoOwnOrderBookSnapshot } from '../services/marketApi';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function book(sequence: number): CoOwnOrderBookSnapshot {
  return { bids: [], asks: [], snapshotSequence: sequence, eventSequence: sequence,
    serverTimestamp: '2026-11-11T00:00:00Z', lastExecutionTimestamp: null,
    stalenessThresholdSeconds: 30, reconciliationState: 'reconciled', source: 'live' };
}

describe('order book instrument scope', () => {
  beforeEach(() => fetchBook.mockReset());

  it('never exposes the previous asset on a route switch and ignores its delayed response', async () => {
    const first = deferred<CoOwnOrderBookSnapshot>();
    const second = deferred<CoOwnOrderBookSnapshot>();
    fetchBook.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const seen: Array<[string | null, number | null]> = [];
    function Probe({ asset }: { asset: string }) {
      const { orderBook } = useCoOwnOrderBookStream(asset);
      seen.push([asset, orderBook?.snapshotSequence ?? null]);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe asset="A" />); });
    await act(async () => { renderer.update(<Probe asset="B" />); });
    await act(async () => { first.resolve(book(1)); await first.promise; });
    expect(seen.filter(([asset]) => asset === 'B').every(([, seq]) => seq === null)).toBe(true);
    await act(async () => { second.resolve(book(2)); await second.promise; });
    expect(seen.at(-1)).toEqual(['B', 2]);
    act(() => renderer.unmount());
  });

  it('hides a previously loaded book on the first render of another asset', async () => {
    const second = deferred<CoOwnOrderBookSnapshot>();
    fetchBook.mockResolvedValueOnce(book(1)).mockReturnValueOnce(second.promise);
    const seen: Array<[string, number | null]> = [];
    function Probe({ asset }: { asset: string }) {
      const { orderBook } = useCoOwnOrderBookStream(asset);
      seen.push([asset, orderBook?.snapshotSequence ?? null]);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe asset="A" />); });
    expect(seen.at(-1)).toEqual(['A', 1]);
    await act(async () => { renderer.update(<Probe asset="B" />); });
    expect(seen.filter(([asset]) => asset === 'B').every(([, seq]) => seq === null)).toBe(true);
    act(() => renderer.unmount());
  });

  it('reports initial snapshot failures for the current asset', async () => {
    const pending = deferred<CoOwnOrderBookSnapshot>();
    fetchBook.mockReturnValueOnce(pending.promise);
    let failure = false;
    function Probe() { failure = useCoOwnOrderBookStream('A').hasError; return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    await act(async () => { pending.reject(new Error('offline')); try { await pending.promise; } catch {} });
    expect(failure).toBe(true);
    act(() => renderer.unmount());
  });

  it('does not let a stale refetch cancel the current asset snapshot', async () => {
    const next = deferred<CoOwnOrderBookSnapshot>();
    fetchBook.mockResolvedValueOnce(book(1)).mockReturnValueOnce(next.promise);
    let refetchA!: () => Promise<void>;
    let visible: number | null = null;
    function Probe({ asset }: { asset: string }) {
      const result = useCoOwnOrderBookStream(asset);
      if (asset === 'A') refetchA = result.refetch;
      visible = result.orderBook?.snapshotSequence ?? null;
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe asset="A" />); });
    await act(async () => { renderer.update(<Probe asset="B" />); });
    await act(async () => { await refetchA(); });
    expect(fetchBook).toHaveBeenCalledTimes(2);
    await act(async () => { next.resolve(book(2)); await next.promise; });
    expect(visible).toBe(2);
    act(() => renderer.unmount());
  });
});
