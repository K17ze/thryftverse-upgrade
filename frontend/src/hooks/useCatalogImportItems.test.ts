/**
 * useCatalogImportItems.test.ts
 *
 * The review workbench pages a seller's own import batch, and the row count on
 * screen is the seller's progress through that batch. Before this pass the hook
 * wrote a failed page into the same slot as a failed load: the screen's error
 * branch only fires when there are no rows, so a failed page produced an error
 * the seller never saw, left the rows and cursor untouched anyway, and let every
 * further scroll-to-end ask the server for the same page it had just failed.
 *
 * These tests pin the behaviour that replaced it: a page failure is a separate,
 * visible fact that keeps the reviewed rows and the cursor, refuses to re-fire
 * passively, and is retried only when the seller asks.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

const { mockFetchImportItems } = vi.hoisted(() => ({
  mockFetchImportItems: vi.fn(),
}));

vi.mock('../services/catalogImportApi', () => ({
  fetchImportItems: mockFetchImportItems,
}));

import { useCatalogImportItems } from './useCatalogImportItems';
import type { ImportItemDTO } from '../services/catalogImportApi';

const SUMMARY = { ready: 4, needsInput: 1, probableDuplicate: 0, excluded: 0, total: 5 };

const rows = (...ids: string[]): ImportItemDTO[] =>
  ids.map((id) => ({ id }) as unknown as ImportItemDTO);

const page = (ids: string[], nextCursor: string | null) => ({
  items: rows(...ids),
  nextCursor,
  summary: SUMMARY,
});

function renderHook<T>(useHook: () => T) {
  let latest = undefined as unknown as T;
  const Probe = () => {
    latest = useHook();
    return null;
  };
  const tree = TestRenderer.create(React.createElement(Probe));
  return {
    result: { get current() { return latest; } },
    unmount: () => tree.unmount(),
  };
}

const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  mockFetchImportItems.mockReset();
});

describe('useCatalogImportItems window', () => {
  it('keeps reviewed rows and the cursor when a later page fails, and retries only on request', async () => {
    mockFetchImportItems
      .mockResolvedValueOnce(page(['a', 'b'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('server said no'))
      .mockResolvedValueOnce(page(['c', 'd'], null));

    const { result, unmount } = renderHook(() => useCatalogImportItems('batch-1'));
    await settle();

    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.pageError).toBe(false);
    expect(result.current.error).toBe(false);

    // A passive scroll-to-end reaches the page that then fails.
    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.pageError).toBe(true);
    // A page failure is not a load failure: the workbench is not "broken".
    expect(result.current.error).toBe(false);

    // Scrolling on must not keep re-asking for the page that just failed.
    await act(async () => {
      await result.current.loadMore();
    });
    expect(mockFetchImportItems).toHaveBeenCalledTimes(2);

    // Asking for it again re-issues the same cursor, not a fresh window.
    await act(async () => {
      await result.current.retryPage();
    });
    expect(mockFetchImportItems).toHaveBeenLastCalledWith('batch-1', {
      cursor: 'CURSOR_1',
      readiness: undefined,
      decision: undefined,
      limit: 50,
    });

    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(result.current.pageError).toBe(false);
    // Only the server's absent cursor closes the window.
    expect(result.current.hasMore).toBe(false);

    unmount();
  });

  it('keeps a whole-batch failure distinct from a page failure', async () => {
    mockFetchImportItems.mockRejectedValueOnce(new Error('unreachable'));

    const { result, unmount } = renderHook(() => useCatalogImportItems('batch-1'));
    await settle();

    expect(result.current.error).toBe(true);
    expect(result.current.pageError).toBe(false);
    expect(result.current.items).toEqual([]);
    // Nothing has been read, so no page is owed.
    expect(result.current.hasMore).toBe(false);

    unmount();
  });
});
