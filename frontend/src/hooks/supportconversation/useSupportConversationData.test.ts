import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useSupportConversationData } from './useSupportConversationData';

const mocks = vi.hoisted(() => ({
  getConversation: vi.fn(),
  listMessages: vi.fn(),
}));

vi.mock('../../services/supportConversationApi', () => ({
  getSupportConversation: mocks.getConversation,
  listSupportMessages: mocks.listMessages,
}));

const CONVERSATION = { id: 'case-1' } as never;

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

/** The route pages forward, so a page is a slice of message ids plus the cursor
 *  that continues the thread; `null` is the server saying there is no more. */
function page(ids: string[], nextCursor: string | null) {
  return {
    items: ids.map((id) => ({ id }) as never),
    nextCursor,
  };
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function messageIds(result: { current: { messages: { id: string }[] } }) {
  return result.current.messages.map((m) => m.id);
}

describe('support conversation window continuation', () => {
  beforeEach(() => {
    mocks.getConversation.mockReset().mockResolvedValue(CONVERSATION);
    mocks.listMessages.mockReset();
  });

  it('keeps the thread and its cursor when a continuation page fails', async () => {
    mocks.listMessages
      .mockResolvedValueOnce(page(['m1', 'm2'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page(['m3'], null));

    const { result, unmount } = renderHook(() =>
      useSupportConversationData({ conversationId: 'case-1' }),
    );
    await settle();

    expect(messageIds(result)).toEqual(['m1', 'm2']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.pageError).toBe(false);

    await act(async () => { await result.current.handleLoadMore(); });

    // The messages already read stay on screen, and a page that could not be
    // fetched is not the end of the thread: the cursor is still owed.
    expect(messageIds(result)).toEqual(['m1', 'm2']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.pageError).toBe(true);
    expect(mocks.listMessages.mock.calls.length).toBe(2);

    // The row's retry is the deliberate ask, and it asks for the same page.
    await act(async () => { await result.current.retryLoadMore(); });
    expect(mocks.listMessages).toHaveBeenLastCalledWith('case-1', 50, 'CURSOR_1');
    expect(messageIds(result)).toEqual(['m1', 'm2', 'm3']);
    expect(result.current.pageError).toBe(false);
    // The server said there is nothing further, so the thread may close honestly.
    expect(result.current.hasMore).toBe(false);

    unmount();
  });

  it('does not confuse a failed page with a whole-conversation failure', async () => {
    mocks.listMessages
      .mockResolvedValueOnce(page(['m1'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('offline'));

    const { result, unmount } = renderHook(() =>
      useSupportConversationData({ conversationId: 'case-1' }),
    );
    await settle();
    await act(async () => { await result.current.handleLoadMore(); });

    // The conversation itself is readable: the screen must not swap the thread
    // out for a load-error state because one page was unreachable.
    expect(result.current.loadError).toBeNull();
    expect(result.current.conversation).toBeTruthy();
    expect(result.current.pageError).toBe(true);

    unmount();
  });
});
