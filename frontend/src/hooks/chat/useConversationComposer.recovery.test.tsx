import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  upsert: vi.fn(),
  clear: vi.fn(),
  typing: vi.fn(),
  launchGallery: vi.fn(),
  launchCamera: vi.fn(),
  launchDocument: vi.fn(),
  requestGalleryPermission: vi.fn(),
  authGeneration: 1,
  currentUser: null as { id: string } | null,
  conversations: [] as Array<{ id: string; draftText?: string }>,
}));

vi.mock('../../services/chatApi', () => ({
  fetchComposerStateFromApi: mocks.fetch,
  upsertComposerStateOnApi: mocks.upsert,
  clearComposerStateOnApi: mocks.clear,
  setTypingStatus: mocks.typing,
}));
vi.mock('../../store/useStore', () => ({
  getAuthStoreGeneration: () => mocks.authGeneration,
  useStore: { getState: () => ({ conversations: mocks.conversations, currentUser: mocks.currentUser }) },
}));
vi.mock('../../utils/media', () => ({ isVideoUri: () => false }));
vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { All: 'All' },
  requestMediaLibraryPermissionsAsync: mocks.requestGalleryPermission,
  launchImageLibraryAsync: mocks.launchGallery,
  requestCameraPermissionsAsync: vi.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: mocks.launchCamera,
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: mocks.launchDocument }));

import { useConversationComposer } from './useConversationComposer';
import type { Message } from './types';
import type { ChatComposerState } from '../../services/chatApi';

const noop = () => undefined;
const haptic = { light: noop, success: noop };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function renderComposer(
  id: string,
  messagesRef: React.MutableRefObject<Message[]>,
  afterHookRender?: () => void,
) {
  const result = { current: undefined as ReturnType<typeof useConversationComposer> | undefined };
  let conversationId = id;
  let currentUserId: string | undefined;
  function Subject() {
    result.current = useConversationComposer({
      conversationId,
      currentUserId,
      messagesRef,
      show: noop,
      haptic,
      setConversationDraft: noop,
    });
    afterHookRender?.();
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(React.createElement(Subject)); });
  return {
    result,
    rerender(nextId: string, nextUserId?: string) {
      conversationId = nextId;
      currentUserId = nextUserId;
      act(() => renderer.update(React.createElement(Subject)));
    },
    refresh() { act(() => renderer.update(React.createElement(Subject))); },
    unmount() { act(() => renderer.unmount()); },
  };
}

async function settle() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

const emptyState: ChatComposerState = {
  draftText: '', replyToMessageId: null, pendingAttachments: [], activeBotId: null,
  linkedListingId: null, schemaVersion: 1, metadata: {}, createdAt: null, updatedAt: null,
};

describe('useConversationComposer recovery', () => {
  beforeEach(() => {
    vi.useRealTimers();
    mocks.fetch.mockReset().mockResolvedValue(emptyState);
    mocks.upsert.mockReset().mockResolvedValue(emptyState);
    mocks.clear.mockReset().mockResolvedValue(undefined);
    mocks.typing.mockReset().mockResolvedValue(undefined);
    mocks.launchGallery.mockReset();
    mocks.launchCamera.mockReset();
    mocks.launchDocument.mockReset();
    mocks.requestGalleryPermission.mockReset().mockResolvedValue({ granted: true });
    mocks.authGeneration = 1;
    mocks.currentUser = null;
    mocks.conversations = [];
  });

  it('keeps keystrokes across a delayed hydration and does not leak a route response', async () => {
    const a = deferred<typeof emptyState>();
    const b = deferred<typeof emptyState>();
    mocks.fetch.mockImplementation((id: string) => id === 'chat-a' ? a.promise : b.promise);
    const messagesRef = { current: [] as Message[] };
    const hook = renderComposer('chat-a', messagesRef);
    await settle();

    act(() => hook.result.current!.setTypingInput('new A text'));
    hook.rerender('chat-b');
    act(() => hook.result.current!.setTypingInput('new B text'));
    await act(async () => {
      a.resolve({ ...emptyState, draftText: 'stale A server text' });
      await Promise.resolve(); await Promise.resolve();
    });
    expect(hook.result.current!.input).toBe('new B text');
    await act(async () => {
      b.resolve({ ...emptyState, draftText: 'older B server text' });
      await Promise.resolve(); await Promise.resolve();
    });
    expect(hook.result.current!.input).toBe('new B text');

    hook.unmount();
    vi.useRealTimers();
  });

  it('retains an offline local draft when the server hydrates an older empty snapshot', async () => {
    mocks.conversations = [{ id: 'chat-local', draftText: 'offline work' }];
    mocks.fetch.mockResolvedValue({ ...emptyState, updatedAt: '2026-11-01T00:00:00Z' });
    const hook = renderComposer('chat-local', { current: [] });
    await settle();
    expect(hook.result.current!.input).toBe('offline work');
    hook.unmount();
  });

  it('does not apply a deferred server reply after the user chose another reply', async () => {
    const target = { id: 'server-reply', text: 'server target', sender: 'other', type: 'text' } as Message;
    const local = { id: 'local-reply', text: 'local target', sender: 'other', type: 'text' } as Message;
    mocks.fetch.mockResolvedValue({ ...emptyState, replyToMessageId: target.id });
    const messagesRef = { current: [] as Message[] };
    const hook = renderComposer('chat-reply', messagesRef);
    await settle();
    act(() => hook.result.current!.setReplyTo(local));
    messagesRef.current = [target];
    hook.refresh();
    expect(hook.result.current!.replyTo?.id).toBe(local.id);
    hook.unmount();
  });

  it('resolves a deferred reply from messages assigned later in the same render', async () => {
    const target = { id: 'arrived-message', text: 'message in history', sender: 'other', type: 'text' } as Message;
    const pendingFetch = deferred<typeof emptyState>();
    mocks.fetch.mockReturnValue(pendingFetch.promise);
    const messagesRef = { current: [] as Message[] };
    let latestMessages: Message[] = [];
    const hook = renderComposer('chat-late-ref', messagesRef, () => {
      // Mirrors ChatScreen: assign the shared ref only after invoking this hook.
      messagesRef.current = latestMessages;
    });
    await settle();
    latestMessages = [target];
    await act(async () => {
      pendingFetch.resolve({ ...emptyState, replyToMessageId: target.id });
      await Promise.resolve(); await Promise.resolve();
    });
    expect(hook.result.current!.replyTo?.id).toBe(target.id);
    hook.unmount();
  });

  it('serializes clear after an in-flight debounced PUT and prevents an empty PUT from resurrecting it', async () => {
    vi.useFakeTimers();
    const pendingPut = deferred<typeof emptyState>();
    mocks.upsert.mockReturnValueOnce(pendingPut.promise);
    const hook = renderComposer('chat-clear', { current: [] });
    await settle();
    act(() => {
      hook.result.current!.setInput('sent text');
      hook.result.current!.setInput('');
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); await Promise.resolve(); });
    expect(mocks.upsert).toHaveBeenCalledTimes(1);

    let clearDone!: Promise<void>;
    act(() => { clearDone = hook.result.current!.clearComposerState('chat-clear'); });
    await settle();
    expect(mocks.clear).not.toHaveBeenCalled();
    await act(async () => { pendingPut.resolve(emptyState); await clearDone; });
    expect(mocks.clear).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); await Promise.resolve(); });
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    hook.unmount();
    vi.useRealTimers();
  });

  it('deletes after same-act text and reply clears, then persists a fresh edit safely', async () => {
    vi.useFakeTimers();
    const reply = { id: 'reply-target', text: 'reply', sender: 'other', type: 'text' } as Message;
    const hook = renderComposer('chat-send-clear', { current: [reply] });
    await settle();

    let deleteDone!: Promise<void>;
    act(() => {
      // Matches useConversationMessages.sendMessage call order exactly.
      hook.result.current!.setInput('message being sent');
      hook.result.current!.setReplyTo(reply);
      hook.result.current!.setInput('');
      hook.result.current!.setReplyTo(null);
      deleteDone = hook.result.current!.clearComposerState('chat-send-clear');
    });
    await act(async () => { await deleteDone; });
    expect(mocks.clear).toHaveBeenCalledTimes(1);

    act(() => hook.result.current!.setInput('new message after send'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); await Promise.resolve(); });
    expect(mocks.upsert).toHaveBeenLastCalledWith('chat-send-clear', {
      draftText: 'new message after send',
      replyToMessageId: null,
    });
    hook.unmount();
    vi.useRealTimers();
  });

  it.each([
    ['non-empty', 'latest text'],
    ['blank', ''],
  ])('flushes the %s snapshot to its old conversation when switching routes', async (_label, snapshot) => {
    const hook = renderComposer('chat-old', { current: [] });
    await settle();
    act(() => hook.result.current!.setInput(snapshot));
    hook.rerender('chat-new');
    await settle();
    expect(mocks.upsert).toHaveBeenCalledWith('chat-old', {
      draftText: snapshot,
      replyToMessageId: null,
    });
    hook.unmount();
  });

  it('flushes the latest snapshot on unmount before the debounce fires', async () => {
    vi.useFakeTimers();
    const hook = renderComposer('chat-unmount', { current: [] });
    await settle();
    act(() => hook.result.current!.setInput('last typed value'));
    hook.unmount();
    await settle();
    expect(mocks.upsert).toHaveBeenCalledWith('chat-unmount', {
      draftText: 'last typed value',
      replyToMessageId: null,
    });
    vi.useRealTimers();
  });

  it('hides staged media synchronously on a retained conversation/account switch and drops the late picker result', async () => {
    const pending = deferred<{ canceled: boolean; assets: unknown[] }>();
    mocks.launchGallery.mockReturnValue(pending.promise);
    const hook = renderComposer('chat-a', { current: [] });
    await settle();

    let picker!: Promise<void>;
    act(() => { picker = hook.result.current!.handleAttachmentSelect('gallery'); });
    await settle();
    expect(mocks.launchGallery).toHaveBeenCalledTimes(1);

    hook.rerender('chat-b');
    expect(hook.result.current!.pendingAttachments).toEqual([]);
    await act(async () => {
      pending.resolve({ canceled: false, assets: [{ uri: 'file:///chat-a.jpg', type: 'image' }] });
      await picker;
    });
    expect(hook.result.current!.pendingAttachments).toEqual([]);
    hook.unmount();
  });

  it('keeps the current staged set when the picker is cancelled', async () => {
    mocks.launchGallery.mockResolvedValue({ canceled: true, assets: [] });
    const hook = renderComposer('chat-cancel', { current: [] });
    await settle();
    act(() => hook.result.current!.appendPickedAttachments([
      { uri: 'file:///kept.jpg', type: 'image' } as import('expo-image-picker').ImagePickerAsset,
    ]));
    await act(async () => { await hook.result.current!.handleAttachmentSelect('gallery'); });
    expect(hook.result.current!.pendingAttachments.map((item) => item.uri)).toEqual(['file:///kept.jpg']);
    hook.unmount();
  });

  it('drops a camera capture that resolves after the conversation changes', async () => {
    const pending = deferred<{ canceled: boolean; assets: unknown[] }>();
    mocks.launchCamera.mockReturnValue(pending.promise);
    const hook = renderComposer('chat-camera-a', { current: [] });
    await settle();
    let picker!: Promise<void>;
    act(() => { picker = hook.result.current!.handleAttachmentSelect('camera'); });
    await settle();

    hook.rerender('chat-camera-b');
    await act(async () => {
      pending.resolve({ canceled: false, assets: [{ uri: 'file:///stale-camera.jpg', type: 'image' }] });
      await picker;
    });
    expect(hook.result.current!.pendingAttachments).toEqual([]);
    hook.unmount();
  });

  it('drops a document picker result after an account switch', async () => {
    const pending = deferred<{ canceled: boolean; assets: Array<{ uri: string; name: string }> }>();
    mocks.launchDocument.mockReturnValue(pending.promise);
    const hook = renderComposer('chat-document', { current: [] });
    await settle();
    let picker!: Promise<void>;
    act(() => { picker = hook.result.current!.handleAttachmentSelect('document'); });
    await settle();

    hook.rerender('chat-document', 'account-b');
    await act(async () => {
      pending.resolve({ canceled: false, assets: [{ uri: 'file:///account-a.pdf', name: 'private.pdf' }] });
      await picker;
    });
    expect(hook.result.current!.pendingDocument).toBeNull();
    hook.unmount();
  });

  it('drops a picker result after an auth generation change even when the account id is unchanged', async () => {
    const pending = deferred<{ canceled: boolean; assets: unknown[] }>();
    mocks.launchGallery.mockReturnValue(pending.promise);
    const hook = renderComposer('chat-auth-generation', { current: [] });
    await settle();
    let picker!: Promise<void>;
    act(() => { picker = hook.result.current!.handleAttachmentSelect('gallery'); });
    await settle();

    mocks.authGeneration += 1;
    hook.rerender('chat-auth-generation');
    expect(hook.result.current!.pendingAttachments).toEqual([]);
    await act(async () => {
      pending.resolve({ canceled: false, assets: [{ uri: 'file:///stale.jpg', type: 'image' }] });
      await picker;
    });
    expect(hook.result.current!.pendingAttachments).toEqual([]);
    hook.unmount();
  });
});
