/**
 * useInboxData — conversation-list sync request-ordering guard.
 *
 * Focus refetches, pull-to-refresh and realtime inbox signals can all call
 * loadConversations/handleRefresh while an earlier fetch is still in
 * flight. Only the newest response may upsert rows or move error/loading
 * state — a slower, staler response must be dropped entirely so it cannot
 * regress lastMessage/unreadCount on conversation rows (the same
 * last-writer-wins contract useConversationMessages applies to message
 * sync via syncRequestIdRef).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useInboxData } from './useInboxData';

// ── House renderHook (mirrors hooks/useDebouncedValue.test.ts) ──
function renderHook<TResult>(render: () => TResult) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent() {
    result.current = render();
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });

  return {
    result,
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

const mocks = vi.hoisted(() => ({
  upsertConversation: vi.fn(),
  markConversationsLoaded: vi.fn(),
  loadBotsFromApi: vi.fn(async () => undefined),
  fetchConversationsFromApi: vi.fn(),
  refreshListings: vi.fn(async () => undefined),
  reportReady: vi.fn(),
}));

vi.mock('../../context/BackendDataContext', () => ({
  useBackendData: () => ({ refreshListings: mocks.refreshListings }),
}));

vi.mock('../../store/useStore', () => {
  const state = {
    upsertConversation: mocks.upsertConversation,
    markConversationsLoaded: mocks.markConversationsLoaded,
    loadBotsFromApi: mocks.loadBotsFromApi,
  };
  const useStore: any = (selector: (s: typeof state) => unknown) => selector(state);
  return { useStore };
});

vi.mock('../../services/chatApi', () => ({
  fetchConversationsFromApi: (...args: unknown[]) =>
    mocks.fetchConversationsFromApi(...args),
}));

vi.mock('../../performance/visuallyComplete', () => ({
  useVisuallyComplete: () => mocks.reportReady,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const staleConversation = { id: 'conv-stale', title: 'Stale row' };
const freshConversation = { id: 'conv-fresh', title: 'Fresh row' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useInboxData sync ordering', () => {
  it('drops a stale fetch response so it cannot clobber newer rows', async () => {
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    mocks.fetchConversationsFromApi
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const { result } = renderHook(() => useInboxData());
    // Mount → useFocusEffect fires loadConversations #1 (still in flight).
    expect(mocks.fetchConversationsFromApi).toHaveBeenCalledTimes(1);

    // A second sync (realtime inbox signal / manual retry) overlaps it.
    await act(async () => {
      void result.current.loadConversations();
    });
    expect(mocks.fetchConversationsFromApi).toHaveBeenCalledTimes(2);

    // The NEWEST fetch resolves first and owns the writes.
    await act(async () => {
      second.resolve([freshConversation]);
    });
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
    expect(mocks.upsertConversation).toHaveBeenCalledWith(freshConversation);
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);

    // The stale #1 response lands later — it must be dropped entirely.
    await act(async () => {
      first.resolve([staleConversation]);
    });
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
    expect(mocks.upsertConversation).not.toHaveBeenCalledWith(staleConversation);
    // The stale completion must not re-settle the loading bookkeeping the
    // newer sync already owned.
    expect(result.current.isLoading).toBe(false);
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);
  });

  it('does not let a stale failure flip the sync error for the newer sync', async () => {
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    mocks.fetchConversationsFromApi
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      void result.current.loadConversations();
    });

    await act(async () => {
      second.resolve([freshConversation]);
    });
    expect(result.current.syncError).toBe('');

    // The superseded fetch fails late — its error must not surface over
    // the newer sync's success.
    await act(async () => {
      first.reject(new Error('stale network failure'));
    });
    expect(result.current.syncError).toBe('');
    expect(result.current.isLoading).toBe(false);
  });

  it('pull-to-refresh supersedes an in-flight focus fetch', async () => {
    const focusFetch = deferred<unknown[]>();
    const refreshFetch = deferred<unknown[]>();
    mocks.fetchConversationsFromApi
      .mockImplementationOnce(() => focusFetch.promise)
      .mockImplementationOnce(() => refreshFetch.promise);

    const { result } = renderHook(() => useInboxData());
    expect(mocks.fetchConversationsFromApi).toHaveBeenCalledTimes(1);

    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = result.current.handleRefresh();
    });
    // handleRefresh awaits refreshListings() before the conversation fetch —
    // flush the microtasks so the fetch has been issued.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.fetchConversationsFromApi).toHaveBeenCalledTimes(2);

    await act(async () => {
      refreshFetch.resolve([freshConversation]);
      await refreshPromise;
    });
    expect(mocks.upsertConversation).toHaveBeenCalledWith(freshConversation);
    expect(result.current.refreshing).toBe(false);

    // The older focus fetch resolves after the refresh — dropped.
    await act(async () => {
      focusFetch.resolve([staleConversation]);
    });
    expect(mocks.upsertConversation).not.toHaveBeenCalledWith(staleConversation);
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
  });
});
