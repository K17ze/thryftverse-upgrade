'use client';

/**
 * inbox-typing — conversation-keyed typing state for the inbox rail.
 * Port of the mobile inbox-wide typing map (realtimeClient.ts:
 * useInboxTypingEvents + useConversationTyping): the inbox stream
 * already subscribes to every loaded conversation topic for row
 * previews and unread badges, so `chat.typing.update` frames arrive on
 * that shared connection — this module is the consumer that keeps a
 * conversationId → typing-userIds map so each row can render the same
 * typing dots the open thread shows, without per-row state.
 *
 * Entries auto-expire 4s after the last event per (conversation, user)
 * — the thread's staleness rule — and the whole map clears across a
 * resync so a missed isTyping=false can never stick a row's dots.
 * Self-echoes are dropped twice (the backend excludes the actor from
 * fan-out; the writer and the read snapshot both belt-filter), matching
 * the native grammar. Guests and fixture mode never connect — no
 * fabricated typing state.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { INBOX_TOPIC_CAP, useChatRealtime } from './chat-realtime';
import { useConversations } from './queries';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';

// The topic cap itself is imported from chat-realtime (single source —
// it must match useInboxRealtime exactly so this subscription adds no
// topics of its own to the shared stream union).

const typingUsersByConversation = new Map<string, Set<string>>();
const typingListeners = new Set<() => void>();
const typingClearTimers = new Map<string, ReturnType<typeof setTimeout>>();

function notifyTypingListeners() {
  for (const listener of typingListeners) listener();
}

/** Feed one chat.typing.update frame into the map — the mobile
 *  setUserTyping grammar, 4s auto-expiry per (conversation, user). */
function setConversationTyping(
  conversationId: string,
  userId: string,
  isTyping: boolean,
) {
  if (!conversationId || !userId) return;
  const timerKey = `${conversationId}:${userId}`;
  const existing = typingClearTimers.get(timerKey);
  if (existing) {
    clearTimeout(existing);
    typingClearTimers.delete(timerKey);
  }

  if (isTyping) {
    let users = typingUsersByConversation.get(conversationId);
    if (!users) {
      users = new Set();
      typingUsersByConversation.set(conversationId, users);
    }
    users.add(userId);
    typingClearTimers.set(
      timerKey,
      setTimeout(() => {
        users.delete(userId);
        if (users.size === 0) typingUsersByConversation.delete(conversationId);
        typingClearTimers.delete(timerKey);
        notifyTypingListeners();
      }, 4000),
    );
  } else {
    const users = typingUsersByConversation.get(conversationId);
    // Unknown stop-typing events are a no-op — don't churn listeners.
    if (!users || !users.has(userId)) return;
    users.delete(userId);
    if (users.size === 0) typingUsersByConversation.delete(conversationId);
  }
  notifyTypingListeners();
}

/** Reconnect/gap — a missed isTyping=false would stick a row's dots and
 *  SSE has no replay, so drop every entry and let live frames rebuild
 *  the map (same grammar as the thread's clearAllTyping). */
function clearAllConversationTyping() {
  if (typingUsersByConversation.size === 0 && typingClearTimers.size === 0) {
    return;
  }
  for (const t of typingClearTimers.values()) clearTimeout(t);
  typingClearTimers.clear();
  typingUsersByConversation.clear();
  notifyTypingListeners();
}

/**
 * useConversationTyping — the row-side reader. Reactive via
 * useSyncExternalStore; owns no subscription — `useInboxTypingEvents`
 * feeds the shared map. The snapshot re-filters self at read time (a
 * self-echo that arrived before identity resolved is evicted as soon as
 * it does), matching the belt-filter the thread's typing hook applies.
 */
export function useConversationTyping(
  conversationId: string | undefined,
): boolean {
  const { user } = useSessionIdentity();
  const selfId = user?.id;
  return useSyncExternalStore(
    useCallback((onStoreChange) => {
      typingListeners.add(onStoreChange);
      return () => {
        typingListeners.delete(onStoreChange);
      };
    }, []),
    () => {
      if (!conversationId) return false;
      const users = typingUsersByConversation.get(conversationId);
      if (!users) return false;
      for (const userId of users) {
        if (userId !== selfId) return true;
      }
      return false;
    },
    // Typing is live-only ephemera — the SSR/pre-hydration snapshot is
    // never "typing", so server and first client render always agree.
    () => false,
  );
}

/**
 * useInboxTypingEvents — mount once beside `useInboxRealtime` (the
 * InboxSplitView grammar). Subscribes the same capped conversation
 * topic set the inbox stream carries, so `chat.typing.update` frames —
 * already flowing for the open thread — also feed the row map. The
 * stream manager dedupes the union: this second subscriber adds no
 * connection and no topics of its own.
 */
export function useInboxTypingEvents(): void {
  const { user, isGuest } = useSessionIdentity();
  const hydrated = useHydrated();
  const viewerId = user?.id ?? '';
  const { data: conversations } = useConversations();
  const enabled = hydrated && !isGuest && Boolean(viewerId);

  useChatRealtime({
    topics: (conversations ?? [])
      .slice(0, INBOX_TOPIC_CAP)
      .map((c) => `chat.conversation:${c.id}`),
    enabled,
    onEvent: (event) => {
      if (event.type !== 'chat.typing.update') return;
      const payload = event.payload ?? {};
      // The topic is the subscription-scoped truth for which row this
      // frame describes (the backend publishes on
      // `chat.conversation:{id}` and carries the same id in the
      // payload); a payload id that disagrees means the frame is not
      // what it claims — drop it rather than attribute typing wrongly.
      const topic = typeof event.topic === 'string' ? event.topic : '';
      const conversationId = topic.startsWith('chat.conversation:')
        ? topic.slice('chat.conversation:'.length)
        : typeof payload.conversationId === 'string'
          ? payload.conversationId
          : '';
      if (!conversationId) return;
      if (
        typeof payload.conversationId === 'string' &&
        payload.conversationId !== conversationId
      ) {
        return;
      }
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      // Belt-filter the self-echo — the backend already excludes the
      // typer, but a stale frame must never render "you are typing".
      if (!userId || userId === viewerId) return;
      setConversationTyping(conversationId, userId, payload.isTyping === true);
    },
    onResync: clearAllConversationTyping,
  });

  // Disabled (logout, guest flip) — stale entries die with the
  // subscription instead of lingering their last 4s.
  useEffect(() => {
    if (!enabled) clearAllConversationTyping();
  }, [enabled]);
}
