import { useCallback, useEffect, useRef, useState } from "react";

import { fetchPinnedMessageFromApi } from "../../services/chatApi";
import { chatConversationTopic } from "../../services/realtimeClient";
import { useRealtimeSafe } from "../../platform/realtime";
import type { Conversation } from "../../domain";

export interface PinnedMessageSummary {
  messageId: string;
  senderLabel: string;
  text: string;
}

/**
 * Pinned message — fetch the conversation's pinned message on mount and
 * whenever a `chat.message.pinned` / `chat.message.unpinned` realtime
 * event lands on the conversation topic, so the bar reflects pins made
 * by other admins without a screen reload. Only group chats support
 * pinning (enforced server-side: group admins/owners only).
 */
export function usePinnedMessage(
  conversationId: string,
  isGroup: boolean,
  conversations: Conversation[],
): { pinnedMessage: PinnedMessageSummary | null; refresh: () => void } {
  const [pinnedMessage, setPinnedMessage] = useState<PinnedMessageSummary | null>(null);
  // Request-ordering guard: pin/unpin realtime events can fire overlapping
  // refetches, and a conversation switch can strand an in-flight fetch for
  // the previous thread. Only the newest request — for the current
  // conversation — may write state (object-identity check, same idiom as
  // syncRequestIdRef in useConversationMessages).
  const pinnedRequestRef = useRef({ seq: 0, conversationId: '' });
  // Render-synced conversation id — closes the window between a
  // conversationId change and the refetch effect firing, so a response for
  // the previous thread is stale from the first render of the new one.
  const activeConversationRef = useRef(conversationId);
  activeConversationRef.current = conversationId;

  const loadPinnedMessage = useCallback(async () => {
    if (!isGroup) return;
    const request = {
      seq: pinnedRequestRef.current.seq + 1,
      conversationId,
    };
    pinnedRequestRef.current = request;
    const isLatestRequest = () =>
      pinnedRequestRef.current === request &&
      request.conversationId === activeConversationRef.current;
    try {
      const result = await fetchPinnedMessageFromApi(conversationId);
      if (!isLatestRequest()) return;
      if (result.pinned) {
        const msg = result.pinned.message as Record<string, unknown>;
        const body = typeof msg.body === 'string' ? msg.body : '';
        const senderId = msg.senderUserId as string | null;
        const senderLabel = senderId
          ? (conversations.find((c) => c.id === conversationId)?.participantIds?.includes(senderId)
            ? 'Participant'
            : 'Someone')
          : 'System';
        setPinnedMessage({
          messageId: result.pinned.messageId,
          senderLabel,
          text: body || '(media)',
        });
      } else {
        setPinnedMessage(null);
      }
    } catch {
      // Silently fail — pinned bar is non-critical.
    }
  }, [conversationId, isGroup, conversations]);

  useEffect(() => {
    void loadPinnedMessage();
  }, [loadPinnedMessage]);

  // Realtime convergence — refetch on pin/unpin events so the bar tracks
  // pins made by other admins on other devices.
  const loadRef = useRef(loadPinnedMessage);
  loadRef.current = loadPinnedMessage;
  const ctx = useRealtimeSafe();
  const client = ctx?.client;
  const topic = isGroup && conversationId ? chatConversationTopic(conversationId) : null;

  useEffect(() => {
    if (!topic || !client) return;
    client.subscribe([topic]);
    const unsubscribe = client.on(topic, (envelope) => {
      if (
        envelope.type === 'chat.message.pinned' ||
        envelope.type === 'chat.message.unpinned'
      ) {
        void loadRef.current();
      }
    });
    return () => {
      unsubscribe();
      client.unsubscribe([topic]);
    };
  }, [client, topic]);

  return { pinnedMessage, refresh: loadPinnedMessage };
}
