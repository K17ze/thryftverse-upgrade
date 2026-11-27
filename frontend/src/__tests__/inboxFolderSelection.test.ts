import { describe, expect, it } from 'vitest';
import type { Conversation } from '../domain';
import { selectInboxConversations } from '../components/inbox/inboxViewModels';

function conversation(id: string, fields: Partial<Conversation> = {}): Conversation {
  return {
    id,
    type: 'dm',
    lastMessage: 'Is the jacket available?',
    lastMessageTime: '2026-11-21T14:00:00.000Z',
    unread: false,
    messages: [],
    participantIds: ['me', id + '-sender'],
    ...fields,
  };
}

describe('Inbox folder selection', () => {
  const conversations = [
    conversation('active', { unread: true }),
    conversation('archive', { unread: true, lastMessage: 'Shipping on Thursday' }),
    conversation('request', { unread: true, lastMessage: 'Can you ship on Friday?' }),
    conversation('group', { type: 'group', title: 'Weekend market' }),
    conversation('archived-group', { type: 'group', title: 'Old market' }),
  ];
  const baseline = {
    conversations,
    archivedIds: ['archive', 'archived-group'],
    requestIds: ['request'],
    participantNames: new Map([['active-sender', 'Maya']]),
    currentUserId: 'me',
    searchQuery: '',
  };

  it('keeps pending and archived threads out of the active Unread and Groups folders', () => {
    expect(selectInboxConversations({ ...baseline, segment: 'unread' }).map((row) => row.id)).toEqual(['active']);
    expect(selectInboxConversations({ ...baseline, segment: 'groups' }).map((row) => row.id)).toEqual(['group']);
    expect(selectInboxConversations({ ...baseline, segment: 'all' }).map((row) => row.id)).toEqual(['active', 'group']);
  });

  it('applies search inside Requests and Archive', () => {
    expect(selectInboxConversations({ ...baseline, segment: 'requests', searchQuery: 'FRIDAY' }).map((row) => row.id)).toEqual(['request']);
    expect(selectInboxConversations({ ...baseline, segment: 'requests', searchQuery: 'Saturday' })).toEqual([]);
    expect(selectInboxConversations({ ...baseline, segment: 'archived', searchQuery: 'market' }).map((row) => row.id)).toEqual(['archived-group']);
    expect(selectInboxConversations({ ...baseline, segment: 'archived', searchQuery: 'Friday' })).toEqual([]);
  });

  it('finds conversations by sender and by a listing title projected by the server', () => {
    const listing = conversation('listing', {
      context: { listing: { id: 'coat', title: 'Cashmere coat', price: 100, currency: 'GBP', status: 'active' } },
    });
    expect(selectInboxConversations({ ...baseline, segment: 'all', searchQuery: ' Maya ' }).map((row) => row.id)).toEqual(['active']);
    expect(selectInboxConversations({
      ...baseline,
      conversations: [...conversations, listing],
      segment: 'all',
      searchQuery: 'cashmere',
    }).map((row) => row.id)).toEqual(['listing']);
  });

  it('prioritizes pinned threads even when older records omit the pin flag', () => {
    const pinned = conversation('pin', { isPinned: true, lastMessageTime: '2026-11-01T12:00:00.000Z' });
    const ordered = selectInboxConversations({ ...baseline, conversations: [...conversations, pinned], segment: 'all' });
    expect(ordered[0]).toBe(pinned);
  });
});

