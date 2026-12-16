import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useConversationServerSearch,
  resolveConversationSearchCoverage,
} from './useConversationServerSearch';
import type { ChatSearchResult } from '../../services/chatApi';

const searchMessages = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({
  searchConversationMessagesOnApi: (...args: unknown[]) => searchMessages(...args),
}));

const DEBOUNCE_MS = 300;

function renderHook(initialProps: {
  conversationId?: string;
  isActive?: boolean;
  query?: string;
  hasUnloadedHistory?: boolean;
}) {
  const result = { current: undefined as unknown as ReturnType<typeof useConversationServerSearch> };
  function HookHost({ hookProps }: { hookProps: typeof initialProps }) {
    result.current = useConversationServerSearch({
      conversationId: hookProps.conversationId,
      isActive: hookProps.isActive ?? true,
      query: hookProps.query ?? '',
      hasUnloadedHistory: hookProps.hasUnloadedHistory ?? true,
    });
    return null;
  }
  const render = (props: typeof initialProps) => <HookHost hookProps={props} />;
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(render(initialProps)); });
  return {
    result,
    rerender: (props: typeof initialProps) => act(() => renderer.update(render(props))),
    unmount: () => act(() => renderer.unmount()),
  };
}

const match = (messageId: string): ChatSearchResult => ({
  messageId,
  createdAt: '2026-01-05T00:00:00.000Z',
});

/** Flush the debounce window and any in-flight request. */
async function settleDebounces(hook: ReturnType<typeof renderHook>) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 50));
    await Promise.resolve();
    await Promise.resolve();
  });
  void hook;
}

describe('useConversationServerSearch', () => {
  beforeEach(() => {
    searchMessages.mockReset();
    vi.useRealTimers();
  });

  it('queries the conversation search endpoint once the query settles', async () => {
    searchMessages.mockResolvedValue({ query: 'invoice', results: [match('m-1')] });
    const hook = renderHook({ conversationId: 'conv-1', query: 'invoice' });

    await settleDebounces(hook);

    expect(searchMessages).toHaveBeenCalledTimes(1);
    expect(searchMessages).toHaveBeenCalledWith('conv-1', 'invoice', {
      signal: expect.any(AbortSignal),
    });
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.results).toEqual([match('m-1')]);
  });

  it('deboounces rapid typing into one request for the settled query', async () => {
    searchMessages.mockResolvedValue({ query: 'invoice', results: [] });
    const hook = renderHook({ conversationId: 'conv-1', query: 'i' });

    hook.rerender({ conversationId: 'conv-1', query: 'in' });
    hook.rerender({ conversationId: 'conv-1', query: 'inv' });
    hook.rerender({ conversationId: 'conv-1', query: 'invoice' });
    // Still inside the debounce window — nothing has fired yet.
    expect(searchMessages).not.toHaveBeenCalled();

    await settleDebounces(hook);

    expect(searchMessages).toHaveBeenCalledTimes(1);
    expect(searchMessages).toHaveBeenCalledWith('conv-1', 'invoice', expect.any(Object));
  });

  it('skips the endpoint when there is no unloaded history — the loaded scan is the whole conversation', async () => {
    const hook = renderHook({
      conversationId: 'conv-1',
      query: 'invoice',
      hasUnloadedHistory: false,
    });

    await settleDebounces(hook);

    expect(searchMessages).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('skips the endpoint while the search is closed or the query is empty', async () => {
    const closed = renderHook({ conversationId: 'conv-1', isActive: false, query: 'invoice' });
    const empty = renderHook({ conversationId: 'conv-1', query: '   ' });

    await settleDebounces(closed);
    await settleDebounces(empty);

    expect(searchMessages).not.toHaveBeenCalled();
    expect(closed.result.current.status).toBe('idle');
    expect(empty.result.current.status).toBe('idle');
  });

  it('reports searching — never a stale empty — while a new query has not been answered', async () => {
    let resolveFirst!: (value: { query: string; results: ChatSearchResult[] }) => void;
    searchMessages.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );
    searchMessages.mockResolvedValue({ query: 'second', results: [match('m-2')] });

    const hook = renderHook({ conversationId: 'conv-1', query: 'first' });
    await settleDebounces(hook);
    expect(hook.result.current.status).toBe('searching');

    // A new query lands while the first request is still in flight: the
    // state must not answer the new query with the old query's empty.
    hook.rerender({ conversationId: 'conv-1', query: 'second' });
    expect(hook.result.current.status).toBe('searching');
    expect(hook.result.current.results).toEqual([]);

    await act(async () => {
      resolveFirst({ query: 'first', results: [match('m-1')] });
    });
    await settleDebounces(hook);

    // The stale first response is dropped; only the settled query's answer shows.
    expect(searchMessages.mock.calls.some((call) => call[1] === 'first')).toBe(true);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.results).toEqual([match('m-2')]);
  });

  it('exposes a retryable error state and re-issues on retry', async () => {
    searchMessages.mockRejectedValueOnce(new Error('offline'));
    searchMessages.mockResolvedValue({ query: 'invoice', results: [match('m-1')] });

    const hook = renderHook({ conversationId: 'conv-1', query: 'invoice' });
    await settleDebounces(hook);

    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.results).toEqual([]);

    act(() => { hook.result.current.retry(); });
    await settleDebounces(hook);

    expect(searchMessages).toHaveBeenCalledTimes(2);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.results).toEqual([match('m-1')]);
  });

  it('aborts the in-flight request when the conversation switches and never leaks its state', async () => {
    let resolveFirst!: (value: { query: string; results: ChatSearchResult[] }) => void;
    searchMessages.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );
    searchMessages.mockResolvedValue({ query: 'invoice', results: [match('m-9')] });

    const hook = renderHook({ conversationId: 'conv-1', query: 'invoice' });
    await settleDebounces(hook);
    const firstSignal = searchMessages.mock.calls[0][2].signal as AbortSignal;

    hook.rerender({ conversationId: 'conv-2', query: 'invoice' });

    // The switch re-keys the debounced request: when its window closes the
    // previous effect's cleanup aborts the in-flight conv-1 request and the
    // conv-2 request goes out.
    await settleDebounces(hook);
    expect(firstSignal.aborted).toBe(true);

    expect(searchMessages).toHaveBeenCalledTimes(2);
    expect(searchMessages.mock.calls[1][0]).toBe('conv-2');
    expect(hook.result.current.results).toEqual([match('m-9')]);
    // Resolve the abandoned conv-1 response late — it must never surface.
    await act(async () => {
      resolveFirst({ query: 'invoice', results: [match('m-stale')] });
    });
    expect(hook.result.current.results).toEqual([match('m-9')]);
  });

  it('drops a late response that resolves after the conversation switched', async () => {
    let resolveFirst!: (value: { query: string; results: ChatSearchResult[] }) => void;
    searchMessages.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );
    searchMessages.mockResolvedValue({ query: 'invoice', results: [] });

    const hook = renderHook({ conversationId: 'conv-1', query: 'invoice' });
    await settleDebounces(hook);
    hook.rerender({ conversationId: 'conv-2', query: 'invoice' });
    await settleDebounces(hook);

    // The aborted conv-1 response lands anyway (abort does not always
    // reject synchronously in every environment) — it must not surface.
    await act(async () => {
      resolveFirst({ query: 'invoice', results: [match('m-stale')] });
    });

    expect(hook.result.current.results).toEqual([]);
  });
});

describe('resolveConversationSearchCoverage', () => {
  const base = {
    hasMatches: false,
    hasQuery: true,
    hasMoreOlder: true,
    olderHistoryError: false,
    syncError: false,
    syncPending: false,
    canLoadOlderHistory: true,
    serverSearchPending: false,
  };

  it('stays idle without a query', () => {
    expect(resolveConversationSearchCoverage({ ...base, hasQuery: false })).toBe('idle');
  });

  it('reports matches whenever the loaded scan found any', () => {
    expect(resolveConversationSearchCoverage({ ...base, hasMatches: true })).toBe('matches');
    // Even mid-failure: found matches are found matches.
    expect(resolveConversationSearchCoverage({
      ...base, hasMatches: true, olderHistoryError: true,
    })).toBe('matches');
  });

  it('claims empty only when the loaded scan is the whole conversation', () => {
    // No older history at all.
    expect(resolveConversationSearchCoverage({ ...base, hasMoreOlder: false })).toBe('empty');
    // Older history exists but cannot be paged and nothing is pending:
    // the deeper pass is not runnable, and the claim falls to what was searched.
    expect(resolveConversationSearchCoverage({
      ...base, canLoadOlderHistory: false, serverSearchPending: false,
    })).toBe('empty');
  });

  it('reports pending while older history can still be paged or a query is in flight', () => {
    expect(resolveConversationSearchCoverage(base)).toBe('pending');
    expect(resolveConversationSearchCoverage({
      ...base, canLoadOlderHistory: false, serverSearchPending: true,
    })).toBe('pending');
    // The head sync has not settled: the loaded window is provisional, so
    // an empty claim would be the false empty — never flash "No matches"
    // while the first sync is still running.
    expect(resolveConversationSearchCoverage({
      ...base, canLoadOlderHistory: false, syncPending: true,
    })).toBe('pending');
  });

  it('reports failed when a page (or the cursorless head sync) blocks the search', () => {
    expect(resolveConversationSearchCoverage({ ...base, olderHistoryError: true })).toBe('failed');
    expect(resolveConversationSearchCoverage({
      ...base, syncError: true, canLoadOlderHistory: false,
    })).toBe('failed');
    // A failed head sync with a working cursor does NOT block: the warm can
    // still page, so the state stays pending rather than failed.
    expect(resolveConversationSearchCoverage({
      ...base, syncError: true, canLoadOlderHistory: true,
    })).toBe('pending');
  });
});