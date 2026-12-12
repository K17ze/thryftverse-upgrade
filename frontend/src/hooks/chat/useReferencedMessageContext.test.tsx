import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useReferencedMessageContext } from './useReferencedMessageContext';
import type { Message } from './types';

const fetchMessages = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({
  fetchConversationMessagesFromApi: (...args: unknown[]) => fetchMessages(...args),
  mapApiMessageToConversationMessage: (message: { id: string; body?: string }) => ({
    id: message.id,
    text: message.body ?? '',
    senderId: 'sender',
    sender: 'other',
    timestamp: '2026-01-01T00:00:00.000Z',
    date: '2026-01-01T00:00:00.000Z',
  }),
}));

function renderContextHook(initialProps: {
  conversationId?: string;
  currentUserId?: string;
  messages?: Message[];
  scrollToMessage?: (id: string) => boolean;
}) {
  const result = { current: undefined as unknown as ReturnType<typeof useReferencedMessageContext> };
  function HookHost({ hookProps }: { hookProps: typeof initialProps }) {
    result.current = useReferencedMessageContext({
      conversationId: hookProps.conversationId,
      currentUserId: hookProps.currentUserId,
      messages: hookProps.messages ?? [],
      scrollToMessage: hookProps.scrollToMessage ?? (() => false),
    });
    return null;
  };
  const render = (props: typeof initialProps) => <HookHost hookProps={props} />;
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(render(initialProps)); });
  return {
    result,
    rerender: (props: typeof initialProps) => act(() => renderer.update(render(props))),
    unmount: () => act(() => renderer.unmount()),
  };
}

const payload = (id: string, body = id) => ({ id, body });

describe('useReferencedMessageContext', () => {
  beforeEach(() => { fetchMessages.mockReset(); });

  it('keeps loaded messages in the thread and does not request a context window', async () => {
    const scroll = vi.fn(() => true);
    const hook = renderContextHook({
      conversationId: 'conversation-1',
      messages: [payload('loaded') as unknown as Message],
      scrollToMessage: scroll,
    });

    await act(async () => { await hook.result.current.open('loaded'); });

    expect(scroll).toHaveBeenCalledWith('loaded');
    expect(fetchMessages).not.toHaveBeenCalled();
    expect(hook.result.current.context).toBeNull();
  });

  it('shows a bounded context only when the response includes the exact target', async () => {
    fetchMessages.mockResolvedValue({ messages: [payload('before'), payload('target'), payload('after')] });
    const hook = renderContextHook({ conversationId: 'conversation-1', currentUserId: 'viewer-1' });

    await act(async () => { await hook.result.current.open('target'); });

    expect(fetchMessages).toHaveBeenCalledWith('conversation-1', expect.objectContaining({
      aroundMessageId: 'target',
      limit: 7,
      signal: expect.any(AbortSignal),
    }));
    expect(hook.result.current.context).toMatchObject({
      status: 'ready', targetId: 'target',
      messages: [{ id: 'before' }, { id: 'target' }, { id: 'after' }],
    });
  });

  it('reports unavailable when the server window does not contain the target', async () => {
    fetchMessages.mockResolvedValue({ messages: [payload('newer-1'), payload('newer-2')] });
    const hook = renderContextHook({ conversationId: 'conversation-1' });

    await act(async () => { await hook.result.current.open('removed-or-inaccessible'); });

    expect(hook.result.current.context).toMatchObject({ status: 'unavailable', targetId: 'removed-or-inaccessible', messages: [] });
  });

  it('drops a late response after the conversation route changes and aborts the request', async () => {
    let resolve!: (value: { messages: ReturnType<typeof payload>[] }) => void;
    fetchMessages.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const hook = renderContextHook({ conversationId: 'conversation-1' });
    let request!: Promise<void>;

    act(() => { request = hook.result.current.open('target'); });
    const signal = fetchMessages.mock.calls[0][1].signal as AbortSignal;
    hook.rerender({ conversationId: 'conversation-2' });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolve({ messages: [payload('target')] });
      await request;
    });
    expect(hook.result.current.context).toBeNull();
  });

  it('filters prior account context synchronously and cancels account-scoped requests', async () => {
    let resolve!: (value: { messages: ReturnType<typeof payload>[] }) => void;
    fetchMessages.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const hook = renderContextHook({ conversationId: 'conversation-1', currentUserId: 'viewer-1' });
    let request!: Promise<void>;

    act(() => { request = hook.result.current.open('target'); });
    const signal = fetchMessages.mock.calls[0][1].signal as AbortSignal;
    hook.rerender({ conversationId: 'conversation-1', currentUserId: 'viewer-2' });
    expect(hook.result.current.context).toBeNull();
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolve({ messages: [payload('target')] });
      await request;
    });
    expect(hook.result.current.context).toBeNull();
  });

  it('exposes a retryable error state', async () => {
    fetchMessages.mockRejectedValueOnce(new Error('offline'));
    fetchMessages.mockResolvedValueOnce({ messages: [payload('target')] });
    const hook = renderContextHook({ conversationId: 'conversation-1' });

    await act(async () => { await hook.result.current.open('target'); });
    expect(hook.result.current.context?.status).toBe('error');
    await act(async () => { await hook.result.current.retry(); });
    expect(hook.result.current.context?.status).toBe('ready');
  });
});
