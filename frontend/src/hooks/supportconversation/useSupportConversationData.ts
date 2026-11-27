import { useCallback, useEffect, useState } from 'react';

import type { SupportConversation } from '../../contracts/support';
import {
  getSupportConversation,
  listSupportMessages } from '../../services/supportConversationApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { DisplayMessage } from '../../components/supportconversation/supportConversationViewModels';

interface UseSupportConversationDataOptions {
  conversationId: string;
}

/**
 * useSupportConversationData — owns the conversation + message list data:
 * the initial load effect (with cancellation + reload key), pagination
 * state (cursor/hasMore/isLoadingMore), and the load-more + retry-load
 * handlers. Optimistic pending messages live in `messages` too — the
 * composer hook appends/patches them via `setMessages`.
 */
export function useSupportConversationData({
  conversationId }: UseSupportConversationDataOptions) {
  const { t } = useAppTranslation('support');
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // ── Load conversation + messages ──
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      setPageError(false);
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
  // `explicitRetry` is the difference between the reader asking for the rest of
  // the thread and asking for the same page again after it failed. A failed page
  // keeps the messages already on screen, keeps the cursor and keeps `hasMore`
  // (the next slice is still owed), and records only the fact that this page
  // failed — no toast, which would vanish before the reader looked at the row.
  const requestMorePage = useCallback(async (explicitRetry: boolean) => {
    if (!hasMore || isLoadingMore || !cursor) return;
    setIsLoadingMore(true);
    if (explicitRetry) setPageError(false);
    try {
      const result = await listSupportMessages(conversationId, 50, cursor);
      setMessages(prev => [...prev, ...result.items]);
      setCursor(result.nextCursor);
      setHasMore(!!result.nextCursor);
      setPageError(false);
    } catch {
      setPageError(true);
    } finally {
      setIsLoadingMore(false);
    }
  }, [conversationId, cursor, hasMore, isLoadingMore]);

  const handleLoadMore = useCallback(() => requestMorePage(false), [requestMorePage]);

  const retryLoadMore = useCallback(() => requestMorePage(true), [requestMorePage]);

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
    pageError,
    handleLoadMore,
    retryLoadMore,
    handleRetryLoad };
}
