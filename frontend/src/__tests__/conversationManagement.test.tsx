/**
 * Conversation-management lane — truth contract tests.
 *
 * Covers the store layer behind Archived / Muted / Restricted / Quick-reply /
 * Chat-settings surfaces:
 *
 *  - toggle mute/archive hit the real endpoints exactly once, flip local
 *    state optimistically, and roll back (id + mirrored conversation flag)
 *    when the endpoint rejects — the list can never show a state the server
 *    rejected.
 *  - quick-reply CRUD maps to the real endpoints, preserves server ordering,
 *    and keeps load failure distinguishable from an empty list.
 *  - chat-privacy hydration applies the persisted server values over
 *    defaults; setters reject after rollback so the screen can explain why
 *    a toggle snapped back.
 *  - useConversationManagementData gates the management lists: it fetches,
 *    marks loaded, and reports loadError instead of spinning forever.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { setAccountScope } from '../lib/accountScope';
import { useStore } from '../store/useStore';
import { useConversationManagementData } from '../hooks/useConversationManagementData';
import { resolveConversationIdentity } from '../components/chat/ConversationManagementRow';
import enJson from '../i18n/locales/en.json';
import type { Conversation } from '../domain';

const api = vi.hoisted(() => ({
  fetchConversationsFromApi: vi.fn(),
  muteConversationOnApi: vi.fn(),
  unmuteConversationOnApi: vi.fn(),
  archiveConversationOnApi: vi.fn(),
  unarchiveConversationOnApi: vi.fn(),
  fetchQuickRepliesFromApi: vi.fn(),
  createQuickReplyOnApi: vi.fn(),
  updateQuickReplyOnApi: vi.fn(),
  deleteQuickReplyOnApi: vi.fn(),
}));

const account = vi.hoisted(() => ({
  fetchChatPrivacy: vi.fn(),
  updateChatPrivacy: vi.fn(),
}));

vi.mock('../services/chatApi', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...api,
}));

vi.mock('../services/accountApi', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...account,
}));

function resetStore() {
  setAccountScope(null);
  useStore.setState(useStore.getInitialState(), true);
}

function makeConversation(overrides: Partial<Conversation>): Conversation {
  return {
    id: 'c1',
    type: 'dm',
    title: '',
    participantIds: ['me', 'u1'],
    participantProfiles: [{ id: 'u1', username: 'sam', displayName: 'Sam' }],
    messages: [],
    lastMessage: 'hi',
    lastMessageTime: Date.now(),
    ...overrides,
  } as Conversation;
}

// ── Mute / archive toggles ────────────────────────────────────────────────

describe('conversation mute/archive truth', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
  });

  it('unarchive hits the archive DELETE once and drops the id', async () => {
    api.unarchiveConversationOnApi.mockResolvedValue(undefined);
    useStore.setState({
      conversations: [makeConversation({ id: 'c1', isArchived: true })],
      archivedConversationIds: ['c1'],
    });

    await useStore.getState().toggleArchivedConversation('c1');

    expect(api.unarchiveConversationOnApi).toHaveBeenCalledTimes(1);
    expect(api.unarchiveConversationOnApi).toHaveBeenCalledWith('c1');
    expect(api.archiveConversationOnApi).not.toHaveBeenCalled();
    expect(useStore.getState().archivedConversationIds).toEqual([]);
    expect(useStore.getState().conversations[0].isArchived).toBe(false);
  });

  it('failed unarchive rolls the id and the conversation flag back', async () => {
    api.unarchiveConversationOnApi.mockRejectedValue(new Error('offline'));
    useStore.setState({
      conversations: [makeConversation({ id: 'c1', isArchived: true })],
      archivedConversationIds: ['c1'],
    });

    await expect(
      useStore.getState().toggleArchivedConversation('c1')
    ).rejects.toThrow('offline');

    expect(useStore.getState().archivedConversationIds).toEqual(['c1']);
    expect(useStore.getState().conversations[0].isArchived).toBe(true);
  });

  it('archive posts once and mirrors isArchived on the conversation', async () => {
    api.archiveConversationOnApi.mockResolvedValue(undefined);
    useStore.setState({
      conversations: [makeConversation({ id: 'c2' })],
      archivedConversationIds: [],
    });

    await useStore.getState().toggleArchivedConversation('c2');

    expect(api.archiveConversationOnApi).toHaveBeenCalledTimes(1);
    expect(useStore.getState().archivedConversationIds).toEqual(['c2']);
    expect(useStore.getState().conversations[0].isArchived).toBe(true);
  });

  it('unmute hits the mute DELETE once and clears the flag', async () => {
    api.unmuteConversationOnApi.mockResolvedValue(undefined);
    useStore.setState({
      conversations: [makeConversation({ id: 'c3', isMuted: true })],
      mutedConversationIds: ['c3'],
    });

    await useStore.getState().toggleMutedConversation('c3');

    expect(api.unmuteConversationOnApi).toHaveBeenCalledTimes(1);
    expect(useStore.getState().mutedConversationIds).toEqual([]);
    expect(useStore.getState().conversations[0].isMuted).toBe(false);
  });

  it('failed mute rolls back so the muted list stays honest', async () => {
    api.muteConversationOnApi.mockRejectedValue(new Error('500'));
    useStore.setState({
      conversations: [makeConversation({ id: 'c4' })],
      mutedConversationIds: [],
    });

    await expect(
      useStore.getState().toggleMutedConversation('c4')
    ).rejects.toThrow('500');

    expect(useStore.getState().mutedConversationIds).toEqual([]);
    expect(useStore.getState().conversations[0].isMuted).toBe(false);
  });
});

// ── Quick replies ─────────────────────────────────────────────────────────

describe('quick reply CRUD truth', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
  });

  it('load maps role+body, honours sortOrder over array order, marks loaded', async () => {
    api.fetchQuickRepliesFromApi.mockResolvedValue([
      { id: 'q3', role: 'seller', title: 'Postage', body: 'Tracked postage only', sortOrder: 2 },
      { id: 'q2', role: 'seller', title: 'Ships today', body: 'Posting it today', sortOrder: 1 },
      { id: 'q1', role: 'buyer', title: 'Still available?', body: 'Is this still available?', sortOrder: 0 },
    ]);

    await useStore.getState().loadQuickRepliesFromApi();

    const s = useStore.getState();
    expect(s.quickRepliesLoaded).toBe(true);
    expect(s.quickRepliesLoadFailed).toBe(false);
    // sortOrder (2 then 1 in the payload) — not array order — decides.
    expect(s.sellerQuickReplies.map((r) => r.id)).toEqual(['q2', 'q3']);
    expect(s.sellerQuickReplies[0]).toEqual({
      id: 'q2',
      title: 'Ships today',
      message: 'Posting it today',
    });
    expect(s.buyerQuickReplies.map((r) => r.id)).toEqual(['q1']);
  });

  it('load failure sets the failed flag — never a fake empty list', async () => {
    api.fetchQuickRepliesFromApi.mockRejectedValue(new Error('offline'));

    await expect(useStore.getState().loadQuickRepliesFromApi()).rejects.toThrow();

    expect(useStore.getState().quickRepliesLoadFailed).toBe(true);
  });

  it('create hits the endpoint and appends the server-owned reply', async () => {
    api.createQuickReplyOnApi.mockResolvedValue({
      id: 'srv-1',
      role: 'buyer',
      title: 'Bundle?',
      body: 'Do you bundle?',
      sortOrder: 0,
    });
    useStore.setState({ buyerQuickReplies: [], sellerQuickReplies: [] });

    const reply = await useStore.getState().addQuickReplyOnApi('buyer', 'Bundle?', 'Do you bundle?');

    expect(api.createQuickReplyOnApi).toHaveBeenCalledWith({
      role: 'buyer',
      title: 'Bundle?',
      body: 'Do you bundle?',
    });
    expect(reply.id).toBe('srv-1');
    expect(useStore.getState().buyerQuickReplies).toEqual([
      { id: 'srv-1', title: 'Bundle?', message: 'Do you bundle?' },
    ]);
  });

  it('update addresses the row by its server id, not its index', async () => {
    api.updateQuickReplyOnApi.mockResolvedValue(undefined);
    useStore.setState({
      sellerQuickReplies: [
        { id: 'q9', title: 'Old', message: 'old body' },
      ],
    });

    await useStore.getState().updateQuickReplyOnApi('seller', 0, 'New', 'new body');

    expect(api.updateQuickReplyOnApi).toHaveBeenCalledWith('q9', {
      title: 'New',
      body: 'new body',
    });
    expect(useStore.getState().sellerQuickReplies[0]).toEqual({
      id: 'q9',
      title: 'New',
      message: 'new body',
    });
  });

  it('remove deletes by server id and drops the row', async () => {
    api.deleteQuickReplyOnApi.mockResolvedValue(undefined);
    useStore.setState({
      buyerQuickReplies: [
        { id: 'q5', title: 'A', message: 'a' },
        { id: 'q6', title: 'B', message: 'b' },
      ],
    });

    await useStore.getState().removeQuickReplyOnApi('buyer', 0);

    expect(api.deleteQuickReplyOnApi).toHaveBeenCalledWith('q5');
    expect(useStore.getState().buyerQuickReplies.map((r) => r.id)).toEqual(['q6']);
  });
});

// ── Chat privacy ──────────────────────────────────────────────────────────

describe('chat privacy truth', () => {
  beforeEach(() => {
    resetStore();
    setAccountScope('privacy-owner');
    useStore.setState({ currentUser: { id: 'privacy-owner', username: 'privacy-owner', avatar: null }, isAuthenticated: true });
    vi.clearAllMocks();
  });

  it('hydrate overwrites defaults with the persisted server values', async () => {
    account.fetchChatPrivacy.mockResolvedValue({
      readReceiptsEnabled: false,
      allowMessagesFrom: 'following',
      offersInChatEnabled: false,
      orderUpdatesInChatEnabled: false,
    });

    await useStore.getState().hydrateChatPrivacy();

    const s = useStore.getState();
    expect(s.readReceiptsEnabled).toBe(false);
    expect(s.allowMessagesFrom).toBe('following');
    expect(s.offersInChatEnabled).toBe(false);
    expect(s.orderUpdatesInChatEnabled).toBe(false);
  });

  it('hydrate failure leaves the current values untouched', async () => {
    account.fetchChatPrivacy.mockRejectedValue(new Error('offline'));
    useStore.setState({ allowMessagesFrom: 'nobody' });

    await useStore.getState().hydrateChatPrivacy();

    expect(useStore.getState().allowMessagesFrom).toBe('nobody');
  });

  it('toggle persists to the endpoint and resolves', async () => {
    account.updateChatPrivacy.mockResolvedValue({});
    useStore.setState({ readReceiptsEnabled: true });

    await useStore.getState().setReadReceiptsEnabled(false);

    expect(account.updateChatPrivacy).toHaveBeenCalledWith({ readReceiptsEnabled: false });
    expect(useStore.getState().readReceiptsEnabled).toBe(false);
  });

  it('failed toggle rejects after rolling the value back', async () => {
    account.updateChatPrivacy.mockRejectedValue(new Error('500'));
    useStore.setState({ readReceiptsEnabled: true });

    await expect(
      useStore.getState().setReadReceiptsEnabled(true)
    ).rejects.toThrow('500');
    expect(useStore.getState().readReceiptsEnabled).toBe(true);
  });

  it('allowMessagesFrom rollback restores the previous choice', async () => {
    account.updateChatPrivacy.mockRejectedValue(new Error('500'));
    useStore.setState({ allowMessagesFrom: 'following' });

    await expect(
      useStore.getState().setAllowMessagesFrom('nobody')
    ).rejects.toThrow('500');
    expect(useStore.getState().allowMessagesFrom).toBe('following');
  });
});

// ── Identity resolution ───────────────────────────────────────────────────

describe('resolveConversationIdentity', () => {
  // The t seam resolves shipped en.json copy so fallbacks assert the real
  // strings, not re-stated literals.
  const t = ((key: string, opts?: Record<string, unknown>) => {
    let node: unknown = enJson.messaging;
    for (const part of key.split('.')) {
      node = (node as Record<string, unknown>)?.[part];
    }
    let str = typeof node === 'string' ? node : key;
    if (opts) {
      for (const [k, v] of Object.entries(opts)) {
        str = str.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return str;
  }) as never;

  it('names a group by its title, else the shipped fallback', () => {
    const group = makeConversation({ id: 'g1', type: 'group', title: 'Weekend drop' });
    expect(resolveConversationIdentity(group, 'me', t).title).toBe('Weekend drop');

    const untitled = makeConversation({ id: 'g2', type: 'group', title: '  ' });
    expect(resolveConversationIdentity(untitled, 'me', t).title).toBe('Untitled Group');
  });

  it('names a dm by the other participant, else the shipped fallback', () => {
    const dm = makeConversation({ id: 'd1' });
    expect(resolveConversationIdentity(dm, 'me', t).title).toBe('Sam');

    const orphan = makeConversation({ id: 'd2', participantProfiles: [] });
    expect(resolveConversationIdentity(orphan, 'me', t).title).toBe('Conversation');
  });
});

// ── Load gate hook ────────────────────────────────────────────────────────

describe('useConversationManagementData', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
  });

  it('fetches on mount, upserts, and re-derives the archived ids', async () => {
    api.fetchConversationsFromApi.mockResolvedValue({
      items: [
        makeConversation({ id: 'a1', isArchived: true }),
        makeConversation({ id: 'a2', isMuted: true }),
      ],
      hasMore: false,
      nextCursor: null,
    });
    useStore.setState({ conversations: [], conversationsLoaded: false });

    const seen: { ready?: boolean; loadError?: boolean } = {};
    function Probe() {
      const { ready, loadError } = useConversationManagementData();
      seen.ready = ready;
      seen.loadError = loadError;
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });
    // Flush the fetch continuation (and the store subscriber re-render it
    // triggers) inside act as well.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(api.fetchConversationsFromApi).toHaveBeenCalledTimes(1);
    const s = useStore.getState();
    expect(s.conversationsLoaded).toBe(true);
    expect(s.archivedConversationIds).toEqual(['a1']);
    expect(s.mutedConversationIds).toEqual(['a2']);
    expect(seen.ready).toBe(true);
    expect(seen.loadError).toBe(false);

    // Unmount inside act — a live store subscriber from this test would
    // re-render on the next test's store writes outside act and warn.
    act(() => renderer.unmount());
  });

  it('reports loadError and still resolves the gate on fetch failure', async () => {
    api.fetchConversationsFromApi.mockRejectedValue(new Error('offline'));
    useStore.setState({ conversations: [], conversationsLoaded: false });

    const seen: { ready?: boolean; loadError?: boolean } = {};
    function Probe() {
      const { ready, loadError } = useConversationManagementData();
      seen.ready = ready;
      seen.loadError = loadError;
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });
    // Flush the rejected-fetch continuation (and the store subscriber
    // re-render it triggers) inside act as well.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(seen.loadError).toBe(true);
    // Gate resolves so the screen can show an error surface instead of an
    // endless skeleton.
    expect(useStore.getState().conversationsLoaded).toBe(true);

    act(() => renderer.unmount());
  });

  it('follows the cursor so an archived thread deeper than one window is not missing', async () => {
    // These screens act on whole conversations (restore, delete). A projection
    // that stopped at the first page would let a bulk action silently skip rows
    // the user can see are not there.
    api.fetchConversationsFromApi
      .mockResolvedValueOnce({
        items: [makeConversation({ id: 'a1', isArchived: true })],
        hasMore: true,
        nextCursor: '2026-11-25T10:00:00.000Z|a1',
      })
      .mockResolvedValueOnce({
        items: [makeConversation({ id: 'a2', isArchived: true })],
        hasMore: false,
        nextCursor: null,
      });
    useStore.setState({ conversations: [], conversationsLoaded: false });

    function Probe() {
      useConversationManagementData();
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    // The second request names the row the first window ended on.
    expect(api.fetchConversationsFromApi).toHaveBeenCalledTimes(2);
    expect(api.fetchConversationsFromApi).toHaveBeenLastCalledWith({
      before: '2026-11-25T10:00:00.000Z|a1',
      limit: 120,
    });
    // Both threads are in the projection. The store's own ordering owns the
    // sequence of the ids, so what is asserted is that neither one is missing.
    expect([...useStore.getState().archivedConversationIds].sort()).toEqual(['a1', 'a2']);

    act(() => renderer.unmount());
  });
});
