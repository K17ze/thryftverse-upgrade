import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchConversationMessagesFromApi,
  mapApiMessageToConversationMessage,
} from '../../services/chatApi';
import type { Message } from './types';

export type ReferencedMessageContextState =
  | { status: 'loading'; targetId: string; messages: Message[] }
  | { status: 'error'; targetId: string; messages: Message[] }
  | { status: 'unavailable'; targetId: string; messages: Message[] }
  | { status: 'ready'; targetId: string; messages: Message[] };

type StoredContextState = ReferencedMessageContextState & { scopeKey: string };

interface UseReferencedMessageContextOptions {
  conversationId: string | undefined;
  currentUserId?: string;
  messages: Message[];
  /** Returns false when the target is outside the loaded list or can't be addressed. */
  scrollToMessage: (messageId: string) => boolean;
}

/**
 * Owns jumps to referenced messages. Loaded rows keep the existing in-thread
 * scroll; missing rows are fetched into isolated temporary context and never
 * merged into the live paginated history.
 */
export function useReferencedMessageContext({
  conversationId,
  currentUserId,
  messages,
  scrollToMessage,
}: UseReferencedMessageContextOptions) {
  const [storedContext, setStoredContext] = useState<StoredContextState | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const scopeKey = `${conversationId ?? ''}\u0000${currentUserId ?? ''}`;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  // Filter in render as well as clearing in the effect: route/account changes
  // must never flash another scope's referenced content for one frame.
  const context = storedContext?.scopeKey === scopeKey ? storedContext : null;

  const close = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setStoredContext(null);
  }, []);

  useEffect(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setStoredContext(null);
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [scopeKey]);

  const open = useCallback(async (targetId: string) => {
    if (!conversationId) return;
    controllerRef.current?.abort();

    if (messages.some((message) => message.id === targetId) && scrollToMessage(targetId)) {
      controllerRef.current = null;
      setStoredContext(null);
      return;
    }

    const requestConversationId = conversationId;
    const requestScopeKey = scopeKey;
    const controller = new AbortController();
    controllerRef.current = controller;
    const isCurrentRequest = () =>
      controllerRef.current === controller
      && scopeKeyRef.current === requestScopeKey
      && !controller.signal.aborted;

    setStoredContext({ status: 'loading', targetId, messages: [], scopeKey: requestScopeKey });
    try {
      const response = await fetchConversationMessagesFromApi(requestConversationId, {
        aroundMessageId: targetId,
        limit: 7,
        signal: controller.signal,
      });
      if (!isCurrentRequest()) return;
      const mapped = response.messages.map(
        (message) => mapApiMessageToConversationMessage(message, currentUserId),
      ) as Message[];
      if (!mapped.some((message) => message.id === targetId)) {
        setStoredContext({ status: 'unavailable', targetId, messages: [], scopeKey: requestScopeKey });
        return;
      }
      setStoredContext({ status: 'ready', targetId, messages: mapped, scopeKey: requestScopeKey });
    } catch {
      if (isCurrentRequest()) setStoredContext({ status: 'error', targetId, messages: [], scopeKey: requestScopeKey });
    }
  }, [conversationId, currentUserId, messages, scrollToMessage, scopeKey]);

  const retry = useCallback(() => {
    if (context) return open(context.targetId);
    return Promise.resolve();
  }, [context, open]);

  return { context, open, close, retry };
}
