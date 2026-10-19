import { useCallback, useEffect, useState } from 'react';

import type { SupportConversation } from '../../contracts/support';
import {
  getSupportConversation,
  listSupportMessages } from '../../services/supportConversationApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { DisplayMessage } from '../../components/supportconversation/supportConversationViewModels';

interface UseSupportConversationDataOptions {
  conversationId: string;
  show: (msg: string, type: 'success' | 'error' | 'info') => void;
}

/**
 * useSupportConversationData — owns the conversation + message list data:
 * the initial load effect (with cancellation + reload key), pagination
 * state (cursor/hasMore/isLoadingMore), and the load-more + retry-load
 * handlers. Optimistic pending messages live in `messages` too — the
 * composer hook appends/patches them via `setMessages`.
 */
export function useSupportConversationData({
  conversationId,
  show }: UseSupportConversationDataOptions) {
  const { t } = useAppTranslation('support');
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // ── Load conversation + messages ──
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const [conv, msgsResult] = await Promise.all([
          getSupportConversation(conversationId),
          listSupportMessages(conversationId, 50),
        ]);
        if (cancelled) return;
        setConversation(conv);
        setMessages(msgsResult.items);
        setCursor(msgsResult.nextCursor);
        setHasMore(!!msgsResult.nextCursor);
      } catch {
        if (!cancelled) {
          setLoadError(t('conversation.loadError'));
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [conversationId, reloadKey, t]);

  // ── Load more (newer messages) ──
  // The route pages forward (created_at > cursor, ASC): the first page is
  // the oldest slice, so additional pages continue the thread and must be
  // appended — there is no "load earlier" direction in this contract.
  const handleLoadMore = useCallback(async () => {
    if (!hasMore || isLoadingMore || !cursor) return;
    setIsLoadingMore(true);
    try {
      const result = await listSupportMessages(conversationId, 50, cursor);
      setMessages(prev => [...prev, ...result.items]);
      setCursor(result.nextCursor);
      setHasMore(!!result.nextCursor);
    } catch {
      show(t('conversation.loadMoreError'), 'error');
    } finally {
      setIsLoadingMore(false);
    }
  }, [conversationId, cursor, hasMore, isLoadingMore, show, t]);

  // ── Retry initial load ──
  const handleRetryLoad = useCallback(() => {
    setReloadKey(k => k + 1);
  }, []);

  return {
    conversation,
    setConversation,
    messages,
    setMessages,
    isLoading,
    loadError,
    hasMore,
    isLoadingMore,
    handleLoadMore,
    handleRetryLoad };
}
