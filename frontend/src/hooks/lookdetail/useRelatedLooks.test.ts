import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useRelatedLooks } from './useRelatedLooks';

const mocks = vi.hoisted(() => ({ fetchRelated: vi.fn() }));
vi.mock('../../services/looksApi', () => ({
  fetchRelatedLooksFromApi: mocks.fetchRelated,
}));

const LOOK = { id: 'look-1', creator: { id: 'creator-1' } } as never;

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
  return { result, unmount: () => testRenderer.unmount() };
}

function page(ids: string[], nextCursor: string | null) {
  return { items: ids.map((id) => ({ id })), nextCursor };
}

/** Let the effect's promise chain settle through React's state updates. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('related-looks window continuation', () => {
  beforeEach(() => {
    mocks.fetchRelated.mockReset();
  });

  it('keeps the window open when a deeper page fails', async () => {
    mocks.fetchRelated
      .mockResolvedValueOnce(page(['a1', 'a2'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page(['a3'], null));

    const { result, unmount } = renderHook(() => useRelatedLooks(LOOK));
    await settle();

    expect(result.current.relatedLooks.map((l) => l.id)).toEqual(['a1', 'a2']);
    expect(result.current.relatedHasMore).toBe(true);

    await act(async () => { await result.current.loadMoreRelated(); });

    // The rows already on screen survive, and the surface must not claim the
    // exploration ended just because one page was unreachable.
    expect(result.current.relatedLooks.map((l) => l.id)).toEqual(['a1', 'a2']);
    expect(result.current.relatedError).toBe(true);
    expect(result.current.relatedHasMore).toBe(true);

    // Reaching the bottom of the grid repeatedly must not re-read the same page.
    const callsAfterFailure = mocks.fetchRelated.mock.calls.length;
    await act(async () => {
      await result.current.loadMoreRelated();
      await result.current.loadMoreRelated();
    });
    expect(mocks.fetchRelated.mock.calls.length).toBe(callsAfterFailure);

    // The footer's retry is the deliberate ask, and it asks for the same page.
    await act(async () => { result.current.retryLoadMore(); });
    expect(mocks.fetchRelated).toHaveBeenLastCalledWith(
      'look-1',
      expect.objectContaining({ cursor: 'CURSOR_1' }),
    );
    expect(result.current.relatedLooks.map((l) => l.id)).toEqual(['a1', 'a2', 'a3']);
    expect(result.current.relatedError).toBe(false);
    // The server declared exhaustion, so the end state may now be claimed.
    expect(result.current.relatedHasMore).toBe(false);

    unmount();
  });
});
