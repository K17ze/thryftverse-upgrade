import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

type Envelope = { type: string; payload: unknown; timestamp: string };
const topicHandlers = vi.hoisted(() => new Map<string, Array<(e: Envelope) => void>>());
const fakeRealtimeClient = vi.hoisted(() => ({
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  on: (topic: string, handler: (e: Envelope) => void) => {
    topicHandlers.set(topic, [...(topicHandlers.get(topic) ?? []), handler]);
    return () => {
      topicHandlers.set(topic, (topicHandlers.get(topic) ?? []).filter((h) => h !== handler));
    };
  },
}));
vi.mock('../../platform/realtime', () => ({
  getRealtimeClient: () => fakeRealtimeClient,
  useRealtimeSafe: () => ({ client: fakeRealtimeClient, connectionState: 'connected' }),
}));

import { useChatMessageDeletedEvent } from '../realtimeClient';

const emit = (topic: string, payload: Record<string, unknown>) => {
  (topicHandlers.get(topic) ?? []).forEach((h) =>
    h({ type: 'chat.message.deleted', payload, timestamp: '2026-10-22T00:00:00.000Z' }));
};

describe('useChatMessageDeletedEvent — delete-for-me stays private', () => {
  const onDeleted = vi.fn();
  const Probe = () => {
    useChatMessageDeletedEvent('conv-1', onDeleted, 'me-user');
    return null;
  };

  beforeEach(() => {
    topicHandlers.clear();
    onDeleted.mockReset();
    act(() => { TestRenderer.create(<Probe />); });
  });

  it("ignores another participant's 'me' delete broadcast on the conversation topic", () => {
    emit('chat.conversation:conv-1', { conversationId: 'conv-1', messageId: 'm1', scope: 'me', actorUserId: 'other' });
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('applies delete-for-everyone from the conversation topic', () => {
    emit('chat.conversation:conv-1', { conversationId: 'conv-1', messageId: 'm1', scope: 'everyone', actorUserId: 'other' });
    expect(onDeleted).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm1', scope: 'everyone' }));
  });

  it("applies the actor's own 'me' delete from their user topic, scoped to this conversation", () => {
    emit('chat.user:me-user', { conversationId: 'conv-2', messageId: 'mX', scope: 'me', actorUserId: 'me-user' });
    expect(onDeleted).not.toHaveBeenCalled();
    emit('chat.user:me-user', { conversationId: 'conv-1', messageId: 'm2', scope: 'me', actorUserId: 'me-user' });
    expect(onDeleted).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm2', scope: 'me' }));
  });
});
