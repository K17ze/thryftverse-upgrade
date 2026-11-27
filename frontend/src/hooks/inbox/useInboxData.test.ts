/**
 * useInboxData — conversation-list sync ordering and the conversation window.
 *
 * Focus refetches, pull-to-refresh and realtime inbox signals can all call
 * loadConversations/handleRefresh while an earlier fetch is still in
 * flight. Only the newest response may upsert rows or move error/loading
 * state — a slower, staler response must be dropped entirely so it cannot
 * regress lastMessage/unreadCount on conversation rows (the same
 * last-writer-wins contract useConversationMessages applies to message
 * sync via syncRequestIdRef).
 *
 * The window half is the other half of the same hook: the deeper pages of an
 * inbox are reached by carrying the server's cursor back, not by counting
 * rows, and a page that fails must not be reported as a sync failure.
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

interface ConversationLike {
  id: string;
  title: string;
}

interface PageLike {
  items: ConversationLike[];
  hasMore: boolean;
  nextCursor: string | null;
}

/** What the service actually answers: a window, not a bare list. */
function page(items: ConversationLike[], nextCursor: string | null = null): PageLike {
  return { items, hasMore: nextCursor !== null, nextCursor };
}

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
    const first = deferred<PageLike>();
    const second = deferred<PageLike>();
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
      second.resolve(page([freshConversation]));
    });
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
    expect(mocks.upsertConversation).toHaveBeenCalledWith(freshConversation);
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);

    // The stale #1 response lands later — it must be dropped entirely.
    await act(async () => {
      first.resolve(page([staleConversation]));
    });
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
    expect(mocks.upsertConversation).not.toHaveBeenCalledWith(staleConversation);
    // The stale completion must not re-settle the loading bookkeeping the
    // newer sync already owned.
    expect(result.current.isLoading).toBe(false);
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);
  });

  it('does not let a stale failure flip the sync error for the newer sync', async () => {
    const first = deferred<PageLike>();
    const second = deferred<PageLike>();
    mocks.fetchConversationsFromApi
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      void result.current.loadConversations();
    });

    await act(async () => {
      second.resolve(page([freshConversation]));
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
    const focusFetch = deferred<PageLike>();
    const refreshFetch = deferred<PageLike>();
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
      refreshFetch.resolve(page([freshConversation]));
      await refreshPromise;
    });
    expect(mocks.upsertConversation).toHaveBeenCalledWith(freshConversation);
    expect(result.current.refreshing).toBe(false);

    // The older focus fetch resolves after the refresh — dropped.
    await act(async () => {
      focusFetch.resolve(page([staleConversation]));
    });
    expect(mocks.upsertConversation).not.toHaveBeenCalledWith(staleConversation);
    expect(mocks.upsertConversation).toHaveBeenCalledTimes(1);
  });
});

describe('useInboxData conversation window', () => {
  it('carries the server cursor back as `before` for the next page', async () => {
    mocks.fetchConversationsFromApi
      .mockResolvedValueOnce(page([freshConversation], '2026-11-25T10:00:00.000Z|conv-fresh'))
      .mockResolvedValueOnce(page([staleConversation]));

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });

    // The first request is the window the inbox starts at — no cursor.
    expect(mocks.fetchConversationsFromApi).toHaveBeenLastCalledWith({});
    expect(result.current.hasMoreConversations).toBe(true);

    await act(async () => {
      result.current.loadMoreConversations();
      await Promise.resolve();
    });

    // Deeper means "after this row", not "page 2".
    expect(mocks.fetchConversationsFromApi).toHaveBeenLastCalledWith({
      before: '2026-11-25T10:00:00.000Z|conv-fresh',
    });
    expect(mocks.upsertConversation).toHaveBeenCalledWith(staleConversation);
    // The second page said the list ends → nothing more may be offered.
    expect(result.current.hasMoreConversations).toBe(false);
    expect(result.current.loadingMoreConversations).toBe(false);
  });

  it('offers no deeper page when the server did not say more exists', async () => {
    mocks.fetchConversationsFromApi.mockResolvedValue(page([freshConversation], null));

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.hasMoreConversations).toBe(false);

    await act(async () => {
      result.current.loadMoreConversations();
      result.current.loadMoreConversations();
      await Promise.resolve();
    });

    // A "load more" that fetches nothing the server has already said does not
    // exist is the false promise this contract exists to prevent.
    expect(mocks.fetchConversationsFromApi).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows on screen when a deeper page fails, and retries the same page', async () => {
    mocks.fetchConversationsFromApi
      .mockResolvedValueOnce(page([freshConversation], 'cursor-1'))
      .mockRejectedValueOnce(new Error('page network failure'))
      .mockResolvedValueOnce(page([staleConversation], 'cursor-2'));

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      result.current.loadMoreConversations();
      await Promise.resolve();
    });

    // A page failure is not a sync failure: the list already showing rows is
    // still truthful, so `syncError` (which would replace it with an error
    // surface) stays empty and the footer's own error state is what moves.
    expect(result.current.paginationError).toBe(true);
    expect(result.current.syncError).toBe('');
    expect(result.current.isLoading).toBe(false);

    // Scrolling does not re-read a page that already failed. Left as the only
    // path, a dropped connection turns the end-of-scroll callback into a request
    // loop behind a list the user is reading.
    const callsAfterFailure = mocks.fetchConversationsFromApi.mock.calls.length;
    await act(async () => {
      result.current.loadMoreConversations();
      result.current.loadMoreConversations();
      await Promise.resolve();
    });
    expect(mocks.fetchConversationsFromApi.mock.calls.length).toBe(callsAfterFailure);

    // The footer's retry does, and asks for the page that failed — not for a
    // page after it.
    await act(async () => {
      result.current.retryConversationPage();
      await Promise.resolve();
    });
    expect(mocks.fetchConversationsFromApi).toHaveBeenLastCalledWith({ before: 'cursor-1' });
    expect(result.current.paginationError).toBe(false);
    expect(mocks.upsertConversation).toHaveBeenCalledWith(staleConversation);
  });

  it('a window failure is the sync error, not a pagination error', async () => {
    mocks.fetchConversationsFromApi.mockRejectedValue(new Error('no conversations'));

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.syncError).toBe('no conversations');
    expect(result.current.paginationError).toBe(false);
    expect(result.current.hasMoreConversations).toBe(false);
  });

  it('a deeper page never raises the list-wide loading gate', async () => {
    const deeper = deferred<PageLike>();
    mocks.fetchConversationsFromApi
      .mockResolvedValueOnce(page([freshConversation], 'cursor-1'))
      .mockImplementationOnce(() => deeper.promise);

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.loadMoreConversations();
      await Promise.resolve();
    });
    // The skeleton belongs to the whole list. A page in flight shows the
    // footer's own treatment while the rows already loaded stay rendered.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadingMoreConversations).toBe(true);

    await act(async () => {
      deeper.resolve(page([staleConversation]));
    });
    expect(result.current.loadingMoreConversations).toBe(false);
    // A page is not the first successful load of the list.
    expect(mocks.markConversationsLoaded).toHaveBeenCalledTimes(1);
  });

  it('pull-to-refresh restarts the window from the top', async () => {
    mocks.fetchConversationsFromApi.mockResolvedValue(page([freshConversation], 'cursor-1'));

    const { result } = renderHook(() => useInboxData());
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      result.current.loadMoreConversations();
      await Promise.resolve();
    });
    expect(mocks.fetchConversationsFromApi).toHaveBeenLastCalledWith({ before: 'cursor-1' });

    await act(async () => {
      await result.current.handleRefresh();
    });

    // The user asked for the top of the list; the window starts there again.
    expect(mocks.fetchConversationsFromApi).toHaveBeenLastCalledWith({});
    expect(mocks.refreshListings).toHaveBeenCalled();
  });
});
