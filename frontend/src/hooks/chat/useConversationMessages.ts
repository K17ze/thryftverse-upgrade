/**
 * useConversationMessages — message list state, loading, sending, retry, pagination.
 *
 * Owns:
 * - The hydrated message list (local state synced from the store + API)
 * - API sync (fetch, replace) and sync error/loading state
 * - Sending text messages (optimistic → server confirm → failed)
 * - Sending media messages (optimistic → upload → sent/failed)
 * - Retry for failed text and failed upload
 * - Delete (single + bulk) with undo window
 * - Offer auto-send from route params
 * - Push permission prompt after first send
 * - Date separators and unread divider computation
 * - Scroll helpers (scheduleScrollToEnd, scrollToMessage, scrollToBottom)
 *
 * Per spec 16: Human messages dominate; commerce system events use quiet event
 * cards; agent output is a participant with explicit runtime state.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";

import { type FlashListRef } from "@shopify/flash-list";

import { useStore } from "../../store/useStore";
import {
  fetchConversationMessagesFromApi,
  sendConversationMessageOnApi,
  editConversationMessageOnApi,
  deleteConversationMessageOnApi,
  saveMessageInChatOnApi,
  unsaveMessageInChatOnApi,
  mapApiMessageToConversationMessage,
  markConversationReadBatchOnApi,
} from "../../services/chatApi";
import { uploadMedia } from "../../services/mediaUpload";
import { enqueueChatMessage, drainChatOutbox, settleDrainedChatMessage, removeChatOutboxEntry, isDeviceOffline } from "../../services/chatOutbox";
import {
  useChatMessageEvent,
  useChatMessageDeletedEvent,
  useChatMessageEditedEvent,
  useChatMessageSaveEvent,
  useChatReactionEvent,
  useChatReadReceiptEvent,
  useChatPollVotedEvent,
  realtimePayloadToMessage,
  chatConversationTopic,
  type ChatMessageCreatedPayload,
  type ChatPollVotedPayload,
} from "../../services/realtimeClient";
import { useRealtimeResnapshot } from "../../platform/realtime";
import { requestPushPermissionWithSoftAsk } from "../../lib/pushPermission";
import { ApiRequestError, parseApiError } from "../../lib/apiClient";
import { shouldAutoScrollOnIncomingMessage } from "../../utils/chatScrollAnchor";
import { makeStableId, createStableId } from "../../utils/createStableId";
import { t } from "../../i18n";
import { namespaceT } from "../../i18n/i18n";
import { describeChatSenderName } from "../../utils/chatSenderName";
import { localDayKey } from "../../utils/dateFormat";
import type { SupportedCurrencyCode } from "../../constants/currencies";
import { DEFAULT_CURRENCY_CODE } from '../../constants/currencies';
import type { CurrencyDisplayMode } from "../../utils/currency";

import type { Message } from "./types";
import { INITIAL_MESSAGES } from "./types";

// The canonical Message (re-exported from domain/conversation.ts via
// ./types) is the single message shape. This alias is used in
// store-interaction signatures for readability.
type ConversationMessage = Message;

/**
 * The pending status a failed send earns, decided by what the device knows
 * at the moment of failure:
 *
 * - offline → `queued` ("waiting for connection"): the send never left the
 *   device, or its reply was lost to the dropped link. Telling an offline
 *   user "confirming delivery" about a message that was never sent is a
 *   lie of the same family as a fabricated success.
 * - link up → `reconciling` ("confirming delivery"): the outcome is
 *   genuinely unknown — the server may hold the message.
 *
 * Both persist to the durable outbox; the drain settles either one to
 * sent/failed with the same `clientMessageId`, so the label is the only
 * difference the pending state carries.
 */
async function pendingStatusForFailedSend(): Promise<'queued' | 'reconciling'> {
  return (await isDeviceOffline()) ? 'queued' : 'reconciling';
}

/** Strip a message's content fields and mark it deleted-for-everyone so the
 *  row renders the tombstone instead of the payload. */
function toDeletedTombstone(m: Message): Message {
  return {
    ...m,
    text: undefined,
    mediaUri: undefined,
    mediaType: undefined,
    voiceUri: undefined,
    voiceDurationMs: undefined,
    voiceWaveform: undefined,
    replyToMessageId: undefined,
    reactions: undefined,
    isDeleted: true,
    deletedForEveryoneAt: new Date().toISOString(),
  };
}

interface UseConversationMessagesOptions {
  conversationId: string | undefined;
  routeItemId?: string;
  routeOfferPayload?: {
    offerId?: string;
    price: number;
    originalPrice: number;
    expiresAt?: string;
    counterRound?: number;
  } | undefined;
  currentUser?: { id?: string; username?: string } | null;
  hydratedMessages: Message[];
  formatFromFiat: (amount: number, currency?: SupportedCurrencyCode, opts?: { displayMode?: CurrencyDisplayMode }) => string;
  show: (msg: string, type: "success" | "error" | "info") => void;
  haptic: { light: () => void; medium: () => void; success: () => void; selection: () => void };
  onOfferSent: (conversationId: string) => void;
  clearComposerState: (conversationId: string) => Promise<void>;
  navigation: {
    setParams: (params: Record<string, unknown>) => void;
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
  isGroup: boolean;
  conversationUnread?: boolean;
  markConversationRead: (id: string) => void;
  appendConversationMessage: (
    conversationId: string,
    message: ConversationMessage,
  ) => void;
  replaceConversationMessages: (
    conversationId: string,
    messages: ConversationMessage[],
  ) => void;
}

/**
 * A confirmation request emitted by the hook for the calling screen to
 * render via `<ConfirmationSheet>`. Hooks cannot render UI, so they expose
 * a request object and the screen binds it to the sheet.
 *
 * `onCancel` is optional: when present it is invoked by the sheet's cancel
 * button (used for the "delete for me" secondary action in the
 * delete-for-everyone flow); backdrop dismiss always aborts without action.
 */
export interface ConversationConfirmationRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  variant: 'default' | 'danger';
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
}

export function useConversationMessages({
  conversationId,
  routeOfferPayload,
  currentUser,
  hydratedMessages,
  formatFromFiat,
  show,
  haptic,
  onOfferSent,
  clearComposerState,
  navigation,
  conversationUnread,
  markConversationRead,
  appendConversationMessage,
  replaceConversationMessages,
}: UseConversationMessagesOptions) {
  const [messages, setMessages] = useState<Message[]>(hydratedMessages);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  // P0.6: Cursor-based pagination state. oldestCursor is used to fetch
  // older history incrementally; newestCursor is used to detect gaps.
  const [oldestCursor, setOldestCursor] = useState<string | undefined>(undefined);
  const [newestCursor, setNewestCursor] = useState<string | undefined>(undefined);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  // One page of history failed. The messages already read stay on screen and
  // stay true; what stopped is the older window. The list header says so where
  // the reader ran out of history, and its retry is what re-reads that page.
  const [olderHistoryError, setOlderHistoryError] = useState(false);
  const [recentlyDeleted, setRecentlyDeleted] = useState<Message[]>([]);
  const [confirmation, setConfirmation] = useState<ConversationConfirmationRequest | null>(null);
  const clearConfirmation = useCallback(() => setConfirmation(null), []);
  const [composerSending, setComposerSending] = useState(false);

  // Ref mirror of the local message list so async callbacks (e.g.
  // confirmAgentDraft) can read the latest messages without re-subscribing.
  const messagesRef = useRef<Message[]>(messages);
  messagesRef.current = messages;

  const listRef = React.useRef<FlashListRef<Message>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteApiStatusRef = useRef<"pending" | "success" | "error">("pending");
  const wasOfflineRef = useRef(false);
  const wasUnreadOnOpenRef = useRef(false);
  const composerSendingRef = useRef(false);
  const pushPermissionAskedRef = useRef(false);
  const lastBatchReadRef = useRef<string | null>(null);
  // Monotonic request id for head-sync ordering. NetInfo reconnect, AppState
  // foreground, realtime resnapshot and manual retry can all overlap
  // syncMessagesFromApi calls; only the newest response may write state, so
  // a slower, staler fetch can never regress the merged list (e.g. re-mark a
  // confirmed 'sent' message 'failed'). Mirrors the searchEpochRef /
  // peopleReqIdRef staleness pattern in useDiscoverySearch.
  const syncRequestIdRef = useRef(0);
  // Conversation-switch epoch. The same screen instance can be re-paramed
  // with a different conversationId (navigate/deep-link), so request ids
  // alone cannot tell a response for the PREVIOUS thread apart from one for
  // the current one. Bumping this on every conversationId change invalidates
  // every in-flight sync/pagination response for the old thread — its writes
  // (message merge AND `before` cursors) must never land in the new one.
  const conversationEpochRef = useRef(0);
  // Monotonic request id for older-page ordering — same-tick double scroll
  // events can both pass the isLoadingOlder state gate before it commits,
  // and only the newest page fetch may write state.
  const olderPageRequestIdRef = useRef(0);
  // The cursor whose older page already failed. The near-top scroll handler is
  // a passive ask and fires on every scroll event in that region; without this
  // a dropped connection turns reading a thread into a request loop.
  const failedOlderCursorRef = useRef<string | null>(null);
  useEffect(() => {
    conversationEpochRef.current += 1;
    // Pagination cursors and sync flags are per-conversation — carrying them
    // across a switch would fetch the new thread's history `before` the old
    // thread's cursor, and a dropped in-flight sync must not leave the new
    // thread's spinner/error state stuck on the old thread's request.
    setOldestCursor(undefined);
    setNewestCursor(undefined);
    setHasMoreOlder(true);
    setIsLoadingOlder(false);
    setOlderHistoryError(false);
    failedOlderCursorRef.current = null;
    setIsSyncing(false);
    setSyncError(false);
  }, [conversationId]);

  // Tracks how many messages the user has seen when last at the bottom.
  // When the user scrolls up, new messages arriving increment the unread
  // count shown on the scroll-to-bottom FAB (Instagram/WhatsApp pattern).
  const seenMessageCountRef = useRef(0);

  // Sync local messages when hydrated store messages change
  useEffect(() => {
    setMessages(hydratedMessages);
  }, [hydratedMessages]);

  // NetInfo listener — offline state + reconcile on reconnect
  const syncMessagesFromApi = useCallback(async () => {
    if (!conversationId) return;
    // Request-ordering guard: capture the newest sync id AND the
    // conversation epoch. A response that resolves after a newer sync
    // started — or after the conversation switched — is stale and dropped
    // entirely (state writes AND loading/error bookkeeping) so
    // last-writer-wins can no longer regress fresher state or leak one
    // thread's cursors into another.
    const requestId = ++syncRequestIdRef.current;
    const epoch = conversationEpochRef.current;
    const isLatestSync = () =>
      requestId === syncRequestIdRef.current &&
      epoch === conversationEpochRef.current;
    setIsSyncing(true);
    setSyncError(false);
    try {
      const { messages: apiMessages, oldestCursor: oc, newestCursor: nc, hasMore } = await fetchConversationMessagesFromApi(conversationId);
      if (!isLatestSync()) return;
      if (!apiMessages.length) {
        // P1-02: An empty full sync is authoritative — the server has no
        // messages for this conversation. Converge the local state to the
        // empty list instead of retaining stale local messages. In-flight
        // optimistic messages (sending/draft) and offline-queued sends are
        // preserved so a just-sent or waiting bubble is not wiped before
        // the server confirms it.
        const localMessages = messagesRef.current;
        const preserved: Message[] = [];
        for (const m of localMessages) {
          if (m.status === 'sending' || m.status === 'draft' || m.status === 'queued') {
            preserved.push(m);
          }
        }
        replaceConversationMessages(conversationId, preserved as unknown as ConversationMessage[]);
        setHasMoreOlder(Boolean(hasMore));
        setOldestCursor(oc);
        setNewestCursor(nc);
        setOlderHistoryError(false);
        failedOlderCursorRef.current = null;
        return;
      }
      const syncedMessages = apiMessages.map(
        (p) => mapApiMessageToConversationMessage(p, currentUser?.id),
      );

      // P0.3: Sync reconciliation — preserve in-flight optimistic messages
      // and mark unreconciled sent messages as failed instead of wiping them.
      // Building sets of server-confirmed ids and clientMessageIds lets us
      // detect which local messages the server has not yet acknowledged.
      const serverIds = new Set(apiMessages.map((m) => m.id));
      const serverClientIds = new Set(
        apiMessages.map((m) => m.clientMessageId).filter(Boolean) as string[],
      );
      // The synced page is the head of the thread only. Messages the user
      // already paged in below it are confirmed history — absence from page
      // 1 means "older than the window", not "deleted". They prepend before
      // the synced page; their edits/deletes arrive via realtime events.
      const windowStartTs = Math.min(
        ...syncedMessages.map((m) => {
          const ts = Date.parse(m.date ?? '');
          return Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts;
        }),
      );
      const localMessages = messagesRef.current;
      const preservedHistory: Message[] = [];
      const preservedTail: Message[] = [];
      for (const m of localMessages) {
        if (m.status === 'sending' || m.status === 'draft' || m.status === 'queued') {
          // In-flight optimistic messages and offline-queued sends must
          // survive sync — the server has not confirmed them yet. Exception:
          // the server ALREADY carries this message (id or clientMessageId
          // match — e.g. an offer card persisted before the realtime event
          // arrived). The synced copy is authoritative; keeping the echo
          // would render a permanent duplicate 'sending' bubble.
          if (
            serverIds.has(m.id) ||
            (m.clientMessageId && serverClientIds.has(m.clientMessageId))
          ) {
            continue;
          }
          preservedTail.push(m);
          continue;
        }
        if (
          serverIds.has(m.id) ||
          (m.clientMessageId && serverClientIds.has(m.clientMessageId))
        ) {
          continue;
        }
        const localTs = Date.parse(m.date ?? '');
        if (!Number.isNaN(localTs) && localTs < windowStartTs) {
          preservedHistory.push(m);
          continue;
        }
        // A message of mine inside the synced window that the server does
        // not return has failed to persist — mark it failed so the user
        // can retry instead of silently losing it. A *received* message
        // absent in-window was deleted or moderation-filtered server-side
        // — dropping it is the truthful convergence, not "failed". A
        // message already 'failed' (terminal refusal or exhausted
        // retries) stays failed: dropping it would take the retry
        // affordance — and the message itself — away on the next sync.
        if (m.sender === 'me' && (m.status === 'sent' || m.status === 'reconciling' || m.status === 'failed' || !m.status)) {
          preservedTail.push({ ...m, status: 'failed' as const });
        }
      }
      const merged = [...preservedHistory, ...syncedMessages, ...preservedTail] as unknown as ConversationMessage[];

      replaceConversationMessages(conversationId, merged);
      // P0.6: Capture cursors for incremental pagination. When older
      // history survived the resync, the tail cursor still points at the
      // true oldest loaded message — adopting page-1's cursor would make
      // the next loadOlder refetch the preserved span.
      if (preservedHistory.length) {
        // keep oldestCursor/hasMoreOlder as-is — the tail didn't move, and
        // neither does the fact that the page beyond it failed.
      } else {
        setOldestCursor(oc);
        setHasMoreOlder(hasMore ?? Boolean(oc));
        // A fresh window from the top supersedes any older page that failed.
        setOlderHistoryError(false);
        failedOlderCursorRef.current = null;
      }
      setNewestCursor(nc);
    } catch {
      // A stale sync's failure must not flip the error flag for the newer
      // in-flight sync that superseded it.
      if (isLatestSync()) {
        setSyncError(true);
      }
    } finally {
      // Only the newest sync owns the syncing flag — a stale completion must
      // not clear it while a newer fetch is still in flight.
      if (isLatestSync()) {
        setIsSyncing(false);
      }
    }
  }, [conversationId, currentUser?.id, replaceConversationMessages]);

  // Head-sync on open and on conversation switch — the initial fetch the
  // open flow depends on. The inbox maps API conversations with an EMPTY
  // message list ("the thread fetches real history on open" — chatApi.ts),
  // so without this trigger a cold open with connectivity renders the
  // empty state forever, oldestCursor is never seeded (scroll-up
  // pagination is dead) and syncError's retry state is unreachable.
  // NetInfo reconnect / AppState foreground / realtime resnapshot only
  // cover later refreshes. The epoch + request-id guards inside
  // syncMessagesFromApi make this safe to overlap with those triggers, a
  // manual retry, or a conversation switch mid-flight; the epoch-reset
  // effect above runs first on a switch, clearing stale cursors/flags.
  useEffect(() => {
    void syncMessagesFromApi();
  }, [conversationId, syncMessagesFromApi]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(
      (state: { isConnected: boolean | null }) => {
        const isNowOffline = !state.isConnected;
        setIsOffline(isNowOffline);
        if (wasOfflineRef.current && !isNowOffline) {
          void syncMessagesFromApi();
        }
        wasOfflineRef.current = isNowOffline;
      },
    );
    return () => unsubscribe();
  }, [syncMessagesFromApi]);

  // P0.6: Incremental older-history load using the oldestCursor. Prepends
  // older messages to the list without losing scroll position. The caller
  // (onScroll handler) is responsible for preserving the visual anchor.
  //
  // Two asks, because they are not the same ask. The near-top scroll handler
  // continues the history passively and is refused while the page at that
  // cursor has already failed. The header row's retry is deliberate and re-reads
  // that same cursor.
  const requestOlderPage = useCallback(async (explicitRetry: boolean) => {
    if (!conversationId || !oldestCursor || !hasMoreOlder || isLoadingOlder) return;
    if (!explicitRetry && failedOlderCursorRef.current === oldestCursor) return;
    // Same ordering contract as syncMessagesFromApi: capture the page id and
    // the conversation epoch — a response that resolves after a newer page
    // fetch started, or after the conversation switched, is dropped so it
    // can never prepend the wrong thread's history or regress the cursor.
    const requestId = ++olderPageRequestIdRef.current;
    const epoch = conversationEpochRef.current;
    const isLatestPage = () =>
      requestId === olderPageRequestIdRef.current &&
      epoch === conversationEpochRef.current;
    setIsLoadingOlder(true);
    try {
      const { messages: olderMessages, oldestCursor: oc, hasMore } = await fetchConversationMessagesFromApi(
        conversationId,
        { before: oldestCursor },
      );
      if (!isLatestPage()) return;
      if (!olderMessages.length) {
        setHasMoreOlder(hasMore ?? false);
        failedOlderCursorRef.current = null;
        setOlderHistoryError(false);
        return;
      }
      const mapped = olderMessages.map(
        (p) => mapApiMessageToConversationMessage(p, currentUser?.id),
      ) as Message[];
      setMessages((prev) => {
        // Dedup by id — if a resnapshot already loaded some of these.
        const existingIds = new Set(prev.map((m) => m.id));
        const deduped = mapped.filter((m) => !existingIds.has(m.id));
        return [...deduped, ...prev];
      });
      setOldestCursor(oc);
      setHasMoreOlder(hasMore ?? Boolean(oc));
      // A page that landed answered: nothing is outstanding at that cursor.
      failedOlderCursorRef.current = null;
      setOlderHistoryError(false);
    } catch {
      // The history the reader already has stays on screen and stays true.
      // What failed is one page: the list header says so, and its retry
      // re-reads that cursor.
      if (isLatestPage()) {
        failedOlderCursorRef.current = oldestCursor;
        setOlderHistoryError(true);
      }
    } finally {
      // Only the newest page fetch owns the loading flag — a stale
      // completion must not clear it while a newer fetch is in flight.
      if (isLatestPage()) {
        setIsLoadingOlder(false);
      }
    }
  }, [conversationId, oldestCursor, hasMoreOlder, isLoadingOlder, currentUser?.id]);

  const loadOlderMessages = useCallback(() => requestOlderPage(false), [requestOlderPage]);
  /** The header row's deliberate retry of the history page that failed. */
  const retryOlderMessages = useCallback(() => requestOlderPage(true), [requestOlderPage]);

  // AppState listener — sync on foreground
  useEffect(() => {
    const handleAppStateChange = (nextAppState: string) => {
      if (nextAppState === "active") {
        void syncMessagesFromApi();
      }
    };
    const subscription = AppState.addEventListener("change", handleAppStateChange);
    return () => subscription.remove();
  }, [conversationId, syncMessagesFromApi]);

  // Mark conversation read on open + capture initial unread state
  useEffect(() => {
    if (conversationId) {
      wasUnreadOnOpenRef.current = !!conversationUnread;
      markConversationRead(conversationId);
    }
  }, [conversationId, markConversationRead, conversationUnread]);

  // Auto-send offer message when arriving from MakeOfferScreen with an offerPayload.
  // P1-05: The offer entity is created on the server via listingOffersApi and
  // the backend persists the canonical card as a real chat message
  // (`chatmsg_offer_{offerId}` carrying client_message_id `offer_{offerId}` —
  // lib/offerChatCards.ts, driven by the offer.created outbox event). This
  // bubble is the sender's optimistic echo: the server card's
  // chat.message.created event reconciles it in place via clientMessageId
  // (dedupe branch in the realtime handler below), clearing 'sending' on the
  // thread AND the inbox preview, and the counterparty receives the real card
  // with working Accept/Pass/Counter actions.
  const offerPayloadRef = useRef(routeOfferPayload);
  offerPayloadRef.current = routeOfferPayload;
  useEffect(() => {
    if (!routeOfferPayload || !conversationId) return;
    const { offerId, price, originalPrice, expiresAt, counterRound } = routeOfferPayload;
    const clientMessageId = offerId ? `offer_${offerId}` : undefined;
    const serverMessageId = offerId ? `chatmsg_offer_${offerId}` : undefined;
    // Reconcile-first: when the server card already reached the list —
    // realtime beat the navigation hand-off, or a resnapshot hydrated it —
    // patch it in place instead of appending a duplicate bubble.
    const existing = offerId
      ? messagesRef.current.find(
          (m) =>
            m.id === serverMessageId ||
            (clientMessageId !== undefined && m.clientMessageId === clientMessageId) ||
            (m.offer?.offerId !== undefined && m.offer.offerId === offerId),
        )
      : undefined;
    if (existing) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === existing.id
            ? {
                ...m,
                status: "sent" as const,
                offer: {
                  ...m.offer,
                  offerId,
                  price,
                  offerPrice: price,
                  amount: price,
                  originalPrice,
                  expiresAt,
                  counterRound,
                },
              }
            : m,
        ),
      );
      patchStoreMessage(
        { id: existing.id, clientMessageId },
        {
          status: "sent",
          offerPrice: price,
          originalPrice,
          offerStatus: existing.offer?.status ?? "pending",
        },
      );
    } else {
      const localId = makeStableId('offer', 7);
      const sentAt = new Date().toISOString();
      const offerMsg: Message = {
        id: localId,
        type: "offer",
        sender: "me",
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        // `date` is the alias every renderer/separator path reads — an
        // optimistic row without it shows no time and no day separator
        // until the next full resync.
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text:
          (counterRound ?? 0) > 0
            ? `Counter-offer: ${formatFromFiat(price, DEFAULT_CURRENCY_CODE)}`
            : `Offer: ${formatFromFiat(price, DEFAULT_CURRENCY_CODE)}`,
        offer: {
          offerId,
          price,
          offerPrice: price,
          amount: price,
          originalPrice,
          status: "pending",
          expiresAt,
          counterRound,
        },
        status: "sending",
        clientMessageId,
      };
      pushMessage(offerMsg);
      appendToConversationStore(offerMsg, currentUser?.id ?? "me");
    }
    scheduleScrollToEnd();
    navigation.setParams({ offerPayload: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOfferPayload, conversationId]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const scheduleScrollToEnd = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      listRef.current?.scrollToEnd({ animated: true });
    }, 50);
  }, []);

  const pushMessage = useCallback((next: Message) => {
    setMessages((prev) => [...prev, next]);
  }, []);

  // Patch a message already in the conversation store — used to reconcile
  // the send lifecycle (sending → sent/failed/reconciling) and read receipts
  // into the inbox's copy of the last message so the row's delivery glyph
  // stays truthful. Declared before the realtime subscriptions that use it.
  const patchStoreMessage = useCallback(
    (
      match: { id?: string; clientMessageId?: string },
      patch: Partial<ConversationMessage>,
    ) => {
      if (!conversationId) return;
      useStore.getState().patchConversationMessage(conversationId, match, patch);
    },
    [conversationId],
  );

  // Realtime subscription — append incoming messages live.
  // useChatMessageEvent subscribes to the conversation's topic and invokes
  // the handler for each `chat.message.created` event. The handler is held
  // in a ref by the hook so a fresh closure is captured every render without
  // re-subscribing.
  useChatMessageEvent(
    conversationId,
    useCallback(
      (payload: ChatMessageCreatedPayload) => {
        // P0.1: Deduplicate by BOTH server id AND clientMessageId. The
        // realtime event can arrive before the HTTP response, and the
        // optimistic message has a local id (not the server id). If the
        // realtime payload includes clientMessageId, match against the
        // optimistic message's clientMessageId to reconcile instead of
        // appending a duplicate.
        if (messagesRef.current.some((m) => m.id === payload.id)) return;

        // P0.1: If the realtime payload has a clientMessageId, check if we
        // already have an optimistic message with that clientMessageId. If so,
        // reconcile it (update id + status) instead of appending.
        if (payload.clientMessageId) {
          const optimistic = messagesRef.current.find(
            (m) => m.clientMessageId === payload.clientMessageId,
          );
          if (optimistic) {
            // Merge the server's authoritative fields into the echo — for
            // offer cards the confirmed payload carries the real
            // offerPayload snapshot (status/counter-round), so the bubble
            // stops being a sender-local approximation the moment the
            // canonical card lands.
            const confirmed = realtimePayloadToMessage(payload, currentUser?.id);
            setMessages((prev) =>
              prev.map((m) =>
                m.clientMessageId === payload.clientMessageId
                  ? {
                      ...m,
                      id: payload.id,
                      status: "sent" as const,
                      // The server's createdAt is authoritative — adopt it
                      // so the bubble's time/separator matches every other
                      // client instead of the local optimistic clock.
                      date: confirmed.date ?? payload.createdAt ?? m.date,
                      text: confirmed.text ?? m.text,
                      type: confirmed.type ?? m.type,
                      senderId: confirmed.senderId ?? m.senderId,
                      offer: confirmed.offer ?? m.offer,
                      readStatus: "sent" as const,
                    }
                  : m,
              ),
            );
            // Reconcile the inbox store copy too — the optimistic append left
            // a 'sending' row that must not linger once the server confirms.
            patchStoreMessage(
              { clientMessageId: payload.clientMessageId },
              {
                id: payload.id,
                status: "sent",
                readStatus: "sent",
                ...(confirmed.offer
                  ? {
                      offerPrice: confirmed.offer.offerPrice ?? confirmed.offer.price,
                      originalPrice: confirmed.offer.originalPrice,
                      offerStatus:
                        confirmed.offer.status === "countered"
                          ? "pending"
                          : confirmed.offer.status,
                    }
                  : {}),
              },
            );
            return;
          }
        }

        const domainMessage = realtimePayloadToMessage(payload, currentUser?.id);

        // The canonical Message from realtimePayloadToMessage already has
        // the correct shape (sender: 'me' | 'other' | 'system', type enum,
        // lifecycle fields). No mapping is needed — append directly.
        const localMessage: Message = domainMessage;

        // Mark the incoming message as read immediately — the user is
        // viewing the conversation and the message arrived live. Only mark
        // messages from others (not our own echoed back). The local
        // markConversationRead matters as much as the batch API: the inbox
        // tab stays mounted and its realtime handler flags the row unread
        // for the same event — clearing here makes the open thread the
        // last writer so the badge stays honest while reading.
        if (conversationId && localMessage.sender === 'other' && !showScrollToBottom) {
          markConversationRead(conversationId);
          void markConversationReadBatchOnApi(conversationId, {
            upToMessageId: payload.id,
          }).catch(() => undefined);
          lastBatchReadRef.current = payload.id;
        }

        setMessages((prev) => [...prev, localMessage]);

        // Persist into the conversation store so the inbox preview and
        // hydration stay in sync.
        if (conversationId) {
          appendConversationMessage(conversationId, domainMessage);
        }

        // Only auto-scroll when the reader is already at the bottom (or the
        // message is our own echo). A user scrolled up reading history keeps
        // their position; the unread-below FAB carries the new arrivals
        // instead of yanking the viewport (F-chat-anchor).
        if (shouldAutoScrollOnIncomingMessage({
          isAtBottom: !showScrollToBottom,
          isOwnMessage: localMessage.sender === 'me',
        })) {
          scheduleScrollToEnd();
        }
      },
      [conversationId, currentUser?.id, appendConversationMessage, scheduleScrollToEnd, showScrollToBottom, markConversationRead],
    ),
  );

  // P0.9: Consume delete realtime events. `me` scope removes the message for
  // this participant only; `everyone` scope leaves a tombstone in place —
  // deletions are visible events, not silent gaps (Snapchat/iMessage).
  useChatMessageDeletedEvent(
    conversationId,
    useCallback(
      (event: { messageId: string; scope: 'me' | 'everyone'; deletedBy: string }) => {
        setMessages((prev) =>
          event.scope === 'everyone'
            ? prev.map((m) =>
                m.id === event.messageId ? toDeletedTombstone(m) : m,
              )
            : prev.filter((m) => m.id !== event.messageId),
        );
        // Keep the store copy consistent so the next hydration reset can't
        // resurrect the deleted content — tombstone for `everyone`, removal
        // for `me`.
        if (event.scope === 'everyone') {
          const tombstone = toDeletedTombstone({ id: event.messageId } as Message);
          patchStoreMessage(
            { id: event.messageId },
            {
              text: tombstone.text,
              mediaUri: tombstone.mediaUri,
              mediaType: tombstone.mediaType,
              voiceUri: tombstone.voiceUri,
              voiceDurationMs: tombstone.voiceDurationMs,
              voiceWaveform: tombstone.voiceWaveform,
              replyToMessageId: tombstone.replyToMessageId,
              reactions: tombstone.reactions,
              isDeleted: true,
              deletedForEveryoneAt: tombstone.deletedForEveryoneAt,
            },
          );
        } else if (conversationId) {
          useStore.getState().removeConversationMessage(conversationId, event.messageId);
        }
      },
      [conversationId, patchStoreMessage],
    ),
    currentUser?.id,
  );

  // P2-03: Consume message-edited realtime events — another participant
  // (or our own second device) edited a message body. Apply the new text
  // and set isEdited so the row renders the "Edited" marker.
  //
  // Offer card status sync (marketplace P1): when the payload carries an
  // `offer` snapshot the "edit" is a commerce metadata sync emitted by
  // offerChatCards.syncOfferChatCardStatus — merge the offer state so the
  // card flips live on both devices WITHOUT gaining an "Edited" marker.
  // The match falls back to offerId/clientMessageId so a sender's
  // not-yet-reconciled optimistic echo still flips.
  useChatMessageEditedEvent(
    conversationId,
    useCallback(
      (event: {
        messageId: string;
        body: string;
        editedAt: string | null;
        editedBy: string;
        offer?: ChatMessageCreatedPayload['offer'] | null;
      }) => {
        if (event.offer) {
          const offer = event.offer;
          const offerClientMessageId = offer.offerId ? `offer_${offer.offerId}` : undefined;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId ||
              (offer.offerId !== undefined &&
                (m.offer?.offerId === offer.offerId ||
                  m.clientMessageId === offerClientMessageId))
                ? {
                    ...m,
                    id: event.messageId,
                    status: m.status === "sending" ? ("sent" as const) : m.status,
                    text: event.body ?? m.text,
                    offer: { ...m.offer, ...offer },
                  }
                : m,
            ),
          );
          patchStoreMessage(
            { id: event.messageId, clientMessageId: offerClientMessageId },
            {
              id: event.messageId,
              status: "sent",
              text: event.body ?? undefined,
              offerStatus:
                offer.status === "countered" ? "pending" : offer.status ?? undefined,
              offerPrice: offer.offerPrice ?? offer.amount,
              originalPrice: offer.originalPrice,
            },
          );
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === event.messageId
              ? { ...m, text: event.body, isEdited: true, editedAt: event.editedAt ?? m.editedAt }
              : m,
          ),
        );
        patchStoreMessage(
          { id: event.messageId },
          { text: event.body, isEdited: true },
        );
      },
      [patchStoreMessage],
    ),
  );

  // Save-in-chat realtime events — shared, negotiated persistence. The
  // payload carries the full post-change savedBy set, so applying it
  // verbatim keeps the "Saved" marker identical on both sides.
  useChatMessageSaveEvent(
    conversationId,
    useCallback(
      (event: { messageId: string; savedBy: string[]; savedAt?: string | null }) => {
        const savedAt = event.savedAt ?? undefined;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === event.messageId
              ? { ...m, savedBy: event.savedBy, isSavedInChat: event.savedBy.length > 0, savedAt }
              : m,
          ),
        );
        patchStoreMessage(
          { id: event.messageId },
          { savedBy: event.savedBy, isSavedInChat: event.savedBy.length > 0, savedAt },
        );
      },
      [patchStoreMessage],
    ),
  );

  // P0.9: Consume reaction realtime events — update the local message's
  // reactions when another participant adds or removes a reaction.
  // `userIds` is the source of truth and every field derives from it: the
  // count is its length, reactedByMe is membership in it. Bumping only the
  // count (the old shape) would leave the reactor set stale — a who-reacted
  // view rendered from it would name the wrong people, and a duplicated
  // event (replay after reconnect) would double-count.
  useChatReactionEvent(
    conversationId,
    useCallback(
      (event: { messageId: string; emoji: string; userId: string; action: 'added' | 'removed' }) => {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== event.messageId) return m;
            const reactions = [...(m.reactions ?? [])];
            const idx = reactions.findIndex((r) => r.emoji === event.emoji);
            const me = currentUser?.id;
            if (event.action === 'added') {
              if (idx >= 0) {
                const existing = reactions[idx];
                if (existing) {
                  const userIds = existing.userIds.includes(event.userId)
                    ? existing.userIds
                    : [...existing.userIds, event.userId];
                  reactions[idx] = {
                    ...existing,
                    userIds,
                    count: userIds.length,
                    reactedByMe: me ? userIds.includes(me) : existing.reactedByMe,
                  };
                }
              } else {
                reactions.push({
                  emoji: event.emoji,
                  userIds: [event.userId],
                  count: 1,
                  reactedByMe: Boolean(me) && event.userId === me,
                });
              }
            } else {
              if (idx >= 0) {
                const existing = reactions[idx];
                if (existing) {
                  const userIds = existing.userIds.filter((id) => id !== event.userId);
                  if (userIds.length === 0) {
                    reactions.splice(idx, 1);
                  } else {
                    reactions[idx] = {
                      ...existing,
                      userIds,
                      count: userIds.length,
                      reactedByMe: me ? userIds.includes(me) : existing.reactedByMe,
                    };
                  }
                }
              }
            }
            return { ...m, reactions };
          }),
        );
      },
      [currentUser?.id],
    ),
  );

  // P0.9: Consume read receipt realtime events — when another participant
  // reads the conversation, mark all of our messages sent before the read
  // cursor as "read". This closes the second-device read-state gap.
  // Per-message receipts: when messageIds is present, update readBy on
  // those specific messages and derive readStatus from the readBy set.
  useChatReadReceiptEvent(
    conversationId,
    useCallback(
      (event: { userId: string; readAt: string; messageIds?: string[] }) => {
        if (event.userId === currentUser?.id) return; // ignore our own read
        const readAtTime = new Date(event.readAt).getTime();
        const messageIdSet = event.messageIds ? new Set(event.messageIds) : null;

        // Propagate the receipt into the conversation store so the inbox row
        // shows "Read" for the user's own last message after navigating back.
        // Only the newest own message within the read window is patched — the
        // inbox reads only the tail; full per-message state is reconciled by
        // the next API sync (readBy is mapped server-side).
        const convo = useStore.getState().conversations.find((c) => c.id === conversationId);
        const lastOwn = convo
          ? [...convo.messages].reverse().find((m) => m.sender === 'me')
          : undefined;
        if (lastOwn && lastOwn.status !== 'sending' && lastOwn.status !== 'failed') {
          const msgTime = lastOwn.date ? new Date(lastOwn.date).getTime() : 0;
          const inWindow = messageIdSet
            ? messageIdSet.has(lastOwn.id)
            : msgTime > 0 && msgTime <= readAtTime;
          if (inWindow && lastOwn.readStatus !== 'read') {
            patchStoreMessage(
              { id: lastOwn.id },
              {
                readStatus: 'read',
                readBy: [...new Set([...(lastOwn.readBy ?? []), event.userId])],
              },
            );
          }
        }

        setMessages((prev) =>
          prev.map((m) => {
            if (m.sender !== 'me') {
              if (!messageIdSet) return m;
              if (!messageIdSet.has(m.id)) return m;
              const readBy = [...new Set([...(m.readBy ?? []), event.userId])];
              return { ...m, readBy };
            }
            // P0.4: Sending/failed messages have no `date` (msgTime = 0),
            // which would always satisfy `msgTime <= readAtTime` and
            // incorrectly mark them as read. Skip them explicitly.
            if (m.status === 'sending' || m.status === 'failed') return m;

            if (messageIdSet) {
              if (!messageIdSet.has(m.id)) return m;
              const readBy = [...new Set([...(m.readBy ?? []), event.userId])];
              if (m.readStatus !== 'read') {
                return { ...m, readBy, readStatus: 'read' as const };
              }
              return { ...m, readBy };
            }

            const msgTime = m.date ? new Date(m.date).getTime() : 0;
            if (msgTime <= readAtTime && m.readStatus !== 'read') {
              const readBy = [...new Set([...(m.readBy ?? []), event.userId])];
              return { ...m, readBy, readStatus: 'read' as const };
            }
            return m;
          }),
        );
      },
      [currentUser?.id, conversationId, patchStoreMessage],
    ),
  );

  // Live poll convergence — the backend publishes `chat.poll.voted` on both
  // vote and unvote carrying the post-change `voteCounts` plus the voter's
  // full vote set (`voterVotes`). Every member's PollMessageBubble applies
  // the counts; the voter's own devices sync `myVotes` verbatim so "your
  // vote" stays consistent across devices.
  useChatPollVotedEvent(
    conversationId,
    useCallback(
      (event: ChatPollVotedPayload) => {
        const applyVote = (m: Message): Message => {
          if (m.id !== event.messageId || !m.poll) return m;
          return {
            ...m,
            poll: {
              ...m.poll,
              voteCounts: event.voteCounts ?? m.poll.voteCounts,
              myVotes:
                event.userId === currentUser?.id && event.voterVotes
                  ? event.voterVotes
                  : m.poll.myVotes,
            },
          };
        };
        setMessages((prev) => prev.map(applyVote));
        // Mirror into the conversation store so a hydration reset can't
        // resurrect stale counts — the store row supplies the rest of the
        // poll snapshot the patch needs.
        if (conversationId) {
          const stored = useStore
            .getState()
            .conversations.find((c) => c.id === conversationId)
            ?.messages.find((m) => m.id === event.messageId);
          const next = stored ? applyVote(stored) : undefined;
          if (next?.poll) {
            patchStoreMessage({ id: event.messageId }, { poll: next.poll });
          }
        }
      },
      [conversationId, currentUser?.id, patchStoreMessage],
    ),
  );

  // Realtime resnapshot — when the bridge signals that canonical state for
  // this conversation should be refetched (e.g. after a gap was replayed),
  // re-sync the full message list from the API.
  const needsResnapshot = useRealtimeResnapshot(
    conversationId ? chatConversationTopic(conversationId) : "",
  );
  useEffect(() => {
    if (needsResnapshot) {
      void syncMessagesFromApi();
    }
  }, [needsResnapshot, syncMessagesFromApi]);

  // P0.14: Drain the chat outbox on mount — in case messages were queued
  // while offline and the user is now opening the conversation. The drain's
  // settlement lands immediately (wave 9 R2): a reconciled send flips the
  // open thread's bubble to 'sent', a terminal refusal (400 scam block /
  // 403 block-or-membership-loss) to 'failed' — no waiting for the next
  // sync. Other conversations' rows settle in the store only.
  useEffect(() => {
    void drainChatOutbox(
      (settledConversationId, clientMessageId) => {
        settleDrainedChatMessage(settledConversationId, clientMessageId, 'sent');
        if (settledConversationId !== conversationId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...m, status: "sent" as const }
              : m,
          ),
        );
      },
      (rejectedConversationId, clientMessageId) => {
        settleDrainedChatMessage(rejectedConversationId, clientMessageId, 'failed');
        if (rejectedConversationId !== conversationId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...m, status: "failed" as const }
              : m,
          ),
        );
      },
      // Retries exhausted: the row has left the pending set, so no automatic
      // attempt will ever carry it again. Mirrors the rejection settlement —
      // the bubble shows the failure with its retry affordance — but the
      // cause differs: a manual retry re-sends with the same clientMessageId
      // and can still succeed, where a terminal refusal can never succeed.
      (exhaustedConversationId, clientMessageId) => {
        settleDrainedChatMessage(exhaustedConversationId, clientMessageId, 'failed');
        if (exhaustedConversationId !== conversationId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...m, status: "failed" as const }
              : m,
          ),
        );
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NOTE: confirmAgentDraft is defined after `appendToConversationStore`
  // below, because it performs the canonical server send and only then
  // inserts the confirmed message into the conversation store.

  const appendToConversationStore = useCallback(
    (next: Message, senderIdOverride?: string) => {
      if (!conversationId) return;
      appendConversationMessage(conversationId, {
        id: next.id,
        senderId:
          senderIdOverride ?? (next.sender === "me" ? (currentUser?.id ?? "me") : "system"),
        text: next.text,
        offerPrice: next.offer?.offerPrice ?? next.offer?.price,
        originalPrice: next.offer?.originalPrice,
        offerStatus: next.offer?.status === "countered" ? "pending" : next.offer?.status,
        isSystem: senderIdOverride === "system",
        timestamp: next.timestamp ?? next.date ?? "just now",
        // Carry the message's real timestamps through — hardcoding
        // "just now" here discarded the ISO send time, which poisoned
        // `lastMessageTime` ordering and the hydrated `date` alias.
        date: next.date ?? next.timestamp ?? "just now",
        type:
          next.type === "offer"
            ? "offer"
            : next.type === "voice"
              ? "voice"
              : "text",
        sender: next.sender === "me" ? "me" : "other",
        mediaUri: next.mediaUri,
        mediaType: next.mediaType,
        posterUri: next.posterUri,
        uploadStatus: next.uploadStatus,
        // Lifecycle fields — carried through so the inbox row can render a
        // truthful delivery state ("Sending" / "Failed") for in-flight and
        // failed sends, and later reconciliation can match by clientMessageId.
        status: next.status,
        readStatus: next.readStatus,
        clientMessageId: next.clientMessageId,
        voiceUri: next.voiceUri,
        voiceDurationMs: next.voiceDurationMs,
      });
    },
    [conversationId, appendConversationMessage, currentUser?.id],
  );

  // Per spec 16: agent drafts are ephemeral local state. Confirming a draft
  // performs the canonical server send exactly once; only on server success
  // does the message enter the conversation store with status "sent". On
  // failure the draft is marked "failed" with a retry affordance.
  const confirmAgentDraft = useCallback(
    async (messageId: string) => {
      const draftMsg = messagesRef.current.find(
        (m) => m.id === messageId && m.isAgent && (m.status === "draft" || m.status === "failed"),
      );
      if (!draftMsg || !conversationId) return;

      // Mark as sending while the server request is in flight.
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, status: "sending" as const } : m,
        ),
      );
      haptic.light();

      try {
        // Canonical server send — exactly once. The agent identity is
        // preserved via metadata so the backend can attribute the message.
        // P0-MSG-2: reuse the draft's clientMessageId so a retry after a
        // dropped response replays the original message instead of
        // duplicating it.
        const clientMessageId = draftMsg.clientMessageId ?? createStableId('cmsg');
        const serverMsg = await sendConversationMessageOnApi(
          conversationId,
          draftMsg.text ?? "",
          { agentId: draftMsg.senderId },
          clientMessageId,
          undefined,
          currentUser?.id,
        );

        // Replace the local draft with the server-confirmed message.
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? { ...m, id: serverMsg.id, status: "sent" as const, moderationState: serverMsg.moderationState }
              : m,
          ),
        );

        // NOW insert into the conversation store — only after the server
        // confirms. The draft was never in the store, so this is the first
        // and only store insertion.
        appendToConversationStore(
          { ...draftMsg, id: serverMsg.id, status: "sent", moderationState: serverMsg.moderationState },
          draftMsg.senderId,
        );
      } catch {
        // Mark as failed with retry affordance. Retry reuses the same
        // clientMessageId so it is idempotent (P0-MSG-2).
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, status: "failed" as const } : m,
          ),
        );
        show(namespaceT('messaging')('outcomes.agentDraftSendFailed'), "error");
      }
    },
    [conversationId, haptic, show, appendToConversationStore, currentUser?.id],
  );

  // Retry handler for failed agent drafts — re-invokes confirmAgentDraft,
  // which re-attempts the canonical server send.
  const retryAgentDraft = useCallback(
    (messageId: string) => {
      void confirmAgentDraft(messageId);
    },
    [confirmAgentDraft],
  );

  const sendMessage = useCallback(
    (input: string, replyTo: Message | null, setInput: (v: string) => void, setReplyTo: (m: Message | null) => void) => {
      const trimmed = input.trim();
      if (!trimmed || !conversationId) return;
      if (composerSendingRef.current) return;
      composerSendingRef.current = true;

      haptic.light();

      setComposerSending(true);

      const localId = makeStableId('msg', 7);
      // P0-MSG-2: stable clientMessageId generated BEFORE the first send and
      // reused on every retry. The backend deduplicates on
      // (conversation_id, sender_user_id, client_message_id) and replays the
      // original message, so a dropped response followed by retry cannot
      // create a duplicate row.
      const clientMessageId = createStableId('cmsg');
      const sentAt = new Date().toISOString();
      const outgoing: Message = {
        id: localId,
        type: "text",
        sender: "me",
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text: trimmed,
        status: "sending",
        clientMessageId,
      };

      if (replyTo) {
        outgoing.replyToMessageId = replyTo.id;
      }

      pushMessage(outgoing);
      appendToConversationStore(outgoing, currentUser?.id ?? "me");
      scheduleScrollToEnd();

      if (!pushPermissionAskedRef.current) {
        pushPermissionAskedRef.current = true;
        requestPushPermissionWithSoftAsk("chat").catch(() => undefined);
      }

      performance.mark("chat:send");

      sendConversationMessageOnApi(conversationId, trimmed, undefined, clientMessageId, {
        replyToMessageId: replyTo?.id,
      }, currentUser?.id)
        .then((serverMsg) => {
          // A held row is real and belongs to this sender, but nobody else
          // received it — carry the server's verdict on the row itself rather
          // than relabelling it as a delivered message.
          setMessages((prev) =>
            prev.map((m) =>
              m.id === localId
                ? {
                    ...m,
                    id: serverMsg.id,
                    status: "sent" as const,
                    // Adopt the server's authoritative send time — the
                    // optimistic local clock can drift from createdAt.
                    date: serverMsg.date ?? m.date,
                    moderationState: serverMsg.moderationState,
                  }
                : m,
            ),
          );
          patchStoreMessage(
            { clientMessageId },
            { id: serverMsg.id, status: "sent", readStatus: "sent", date: serverMsg.date, moderationState: serverMsg.moderationState },
          );
          // The send succeeded — clear any outbox row for this
          // clientMessageId so a retry that won never leaves a 'failed'
          // row claiming a delivery that no longer needs one. No-op when
          // the first send never had a row.
          removeChatOutboxEntry(clientMessageId).catch(() => undefined);
          performance.mark("chat:delivered");
        })
        .catch(async (err: unknown) => {
          if (err instanceof ApiRequestError && err.status === 400) {
            show(
              namespaceT('messaging')('safety.scamBlockToast'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === localId ? { ...m, status: "failed" as const } : m,
              ),
            );
            patchStoreMessage({ clientMessageId }, { status: "failed" });
            return;
          }
          // Terminal rejections — never reconciling, never outbox-queued.
          // Retrying a recipient-block, a privacy refusal, or a
          // revoked-membership send can never succeed; leaving the bubble
          // 'reconciling' would promise a delivery that is impossible.
          if (err instanceof ApiRequestError && err.status === 403) {
            const code = parseApiError(err).code;
            show(
              code === 'BLOCKED_BY_RECIPIENT'
                ? namespaceT('messaging')('outcomes.blockedByRecipient')
                : code === 'MESSAGING_NOT_ALLOWED'
                  ? namespaceT('messaging')('outcomes.messagingNotAllowed')
                  : namespaceT('messaging')('outcomes.conversationClosed'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === localId ? { ...m, status: "failed" as const } : m,
              ),
            );
            patchStoreMessage({ clientMessageId }, { status: "failed" });
            return;
          }
          // P0.2: A dropped response is an UNKNOWN outcome, not a known
          // failure. The server may have accepted the message. The pending
          // label names what the device knows: offline → "queued" (the send
          // never left; the outbox replays it on reconnect), link up →
          // "reconciling" (genuinely unknown). The next sync or realtime
          // event reconciles via clientMessageId either way.
          const pendingStatus = await pendingStatusForFailedSend();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === localId ? { ...m, status: pendingStatus } : m,
            ),
          );
          patchStoreMessage({ clientMessageId }, { status: pendingStatus });
          // P0.14: Persist to the durable outbox so the message is flushed
          // automatically when connectivity returns. The clientMessageId
          // ensures idempotent replay — the server will return the original
          // message if the send actually succeeded, or create it now.
          enqueueChatMessage({
            conversationId,
            clientMessageId,
            text: trimmed,
            replyToMessageId: replyTo?.id,
          }).catch(() => undefined);
        })
        .finally(() => {
          composerSendingRef.current = false;
          setComposerSending(false);
        });

      setInput("");
      setReplyTo(null);

      clearComposerState(conversationId).catch(() => undefined);

      // P0.15/anti-AI policy: Demo agent auto-injection removed from production.
      // The report (§8.9) states: "never inject mock AI replies into production
      // history." Agent drafts that auto-appear after every user message are
      // mock output. When a real agent runtime exists, it will be invoked
      // explicitly by the user, not auto-injected after every send.
    },
    [
      conversationId,
      haptic,
      show,
      pushMessage,
      appendToConversationStore,
      patchStoreMessage,
      scheduleScrollToEnd,
      clearComposerState,
      currentUser?.username,
      currentUser?.id,
    ],
  );

  const sendMediaMessage = useCallback(
    async (msgId: string, uri: string, mediaType: "image" | "video", caption?: string, existingCanonicalUrl?: string, stableClientMessageId?: string, replyToMessageId?: string) => {
      if (!conversationId) return;
      // P0-MSG-2: stable clientMessageId for idempotent media send/retry.
      // Reuse the id stamped on the optimistic message so a manual retry
      // after an unknown server outcome deduplicates on the backend instead
      // of creating a second message.
      const clientMessageId = stableClientMessageId ?? createStableId('cmsg');

      // P0.7: If a canonical URL from a previous successful upload already
      // exists (retry scenario), reuse it — do NOT re-upload. Re-uploading
      // would create duplicate media_assets rows and waste bandwidth. The
      // canonical URL is immutable once finalized.
      let canonicalUrl: string;
      if (existingCanonicalUrl && existingCanonicalUrl.startsWith('http')) {
        canonicalUrl = existingCanonicalUrl;
      } else {
        // P0.4: Upload via the canonical media platform BEFORE sending the
        // message. The raw file:/// URI is only valid on the sender's device.
        // uploadMedia() does presign → PUT → finalize → returns a canonical
        // publicUrl that recipients and second devices can read.
        try {
          const uploaded = await uploadMedia(uri, 'uploads');
          canonicalUrl = uploaded.publicUrl;
        } catch {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, uploadStatus: "failed" as const } : m,
            ),
          );
          patchStoreMessage({ id: msgId, clientMessageId }, { uploadStatus: "failed" });
          show(namespaceT('messaging')('outcomes.mediaUploadFailed'), "error");
          return;
        }
      }

      // P0-MSG-1: send a discriminated media payload with the CANONICAL URL
      // (not the local file:/// URI). The canonical URL is readable by all
      // devices and recipients.
      sendConversationMessageOnApi(
        conversationId,
        caption ?? "",
        { mediaUri: canonicalUrl, mediaType },
        clientMessageId,
        { type: mediaType, mediaUri: canonicalUrl, ...(replyToMessageId ? { replyToMessageId } : {}) },
        currentUser?.id,
      )
        .then((serverMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    id: serverMsg.id,
                    status: "sent" as const,
                    uploadStatus: "sent" as const,
                    mediaUri: canonicalUrl,
                    date: serverMsg.date ?? m.date,
                    moderationState: serverMsg.moderationState,
                  }
                : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { id: serverMsg.id, status: "sent", uploadStatus: "sent", mediaUri: canonicalUrl, date: serverMsg.date, moderationState: serverMsg.moderationState },
          );
          // The send succeeded — clear any outbox row for this
          // clientMessageId (no-op when the first send never had one).
          removeChatOutboxEntry(clientMessageId).catch(() => undefined);
        })
        .catch(async (err: unknown) => {
          // Terminal rejections mirror the text/document paths — a scam
          // block (400) or a recipient-block/membership loss (403) can
          // never succeed on retry. Queueing it to the outbox would
          // promise an impossible delivery: the drain drops 400s but
          // backoff-retries 403s until exhaustion, leaving the bubble
          // 'reconciling' forever. Fail visibly instead.
          if (err instanceof ApiRequestError && (err.status === 400 || err.status === 403)) {
            show(
              err.status === 400
                ? namespaceT('messaging')('safety.scamBlockToast')
                : namespaceT('messaging')('outcomes.cannotSend'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId ? { ...m, status: "failed" as const, uploadStatus: "sent" as const, mediaUri: canonicalUrl } : m,
              ),
            );
            patchStoreMessage(
              { id: msgId, clientMessageId },
              { status: "failed", uploadStatus: "sent", mediaUri: canonicalUrl },
            );
            return;
          }
          // P0.4: The upload succeeded but the message send response was
          // dropped — this is an UNKNOWN outcome, not a known failure. The
          // server may have created the message. The pending label names
          // what the device knows (offline → queued, link up →
          // reconciling) and the message goes to the durable outbox so the
          // drain can replay with the same clientMessageId (server dedups)
          // and canonical URL (no re-upload needed).
          const pendingStatus = await pendingStatusForFailedSend();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, status: pendingStatus, uploadStatus: "sent" as const, mediaUri: canonicalUrl } : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { status: pendingStatus, uploadStatus: "sent", mediaUri: canonicalUrl },
          );
          enqueueChatMessage({
            conversationId,
            clientMessageId,
            text: caption ?? "",
            ...(replyToMessageId ? { replyToMessageId } : {}),
            metadata: { mediaUri: canonicalUrl, type: mediaType },
          });
        });

      if (!pushPermissionAskedRef.current) {
        pushPermissionAskedRef.current = true;
        requestPushPermissionWithSoftAsk("chat").catch(() => undefined);
      }
    },
    [conversationId, show, currentUser?.id, patchStoreMessage],
  );

  // Documents ride the same upload → canonical-URL → typed-send pipeline as
  // media — the only difference is the message type and the display
  // metadata (name/mime) the bubble needs to render the file row.
  const sendDocumentMessage = useCallback(
    async (
      msgId: string,
      doc: { uri: string; name: string; mimeType?: string },
      existingCanonicalUrl?: string,
      stableClientMessageId?: string,
      caption?: string,
    ) => {
      if (!conversationId) return;
      const clientMessageId = stableClientMessageId ?? createStableId('cmsg');

      let canonicalUrl: string;
      if (existingCanonicalUrl && existingCanonicalUrl.startsWith('http')) {
        canonicalUrl = existingCanonicalUrl;
      } else {
        try {
          const uploaded = await uploadMedia(doc.uri, 'uploads', {
            contentType: doc.mimeType,
            fileName: doc.name,
          });
          canonicalUrl = uploaded.publicUrl;
        } catch {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, uploadStatus: "failed" as const } : m,
            ),
          );
          patchStoreMessage({ id: msgId, clientMessageId }, { uploadStatus: "failed" });
          show(namespaceT('messaging')('outcomes.documentUploadFailed'), "error");
          return;
        }
      }

      sendConversationMessageOnApi(
        conversationId,
        // The file name is the body a document send falls back to; a caption the
        // writer added is what they actually meant to say.
        caption || doc.name,
        {
          mediaUri: canonicalUrl,
          mediaType: 'document',
          documentUri: canonicalUrl,
          documentName: doc.name,
          documentMimeType: doc.mimeType,
        },
        clientMessageId,
        {
          type: 'document',
          mediaUri: canonicalUrl,
          documentName: doc.name,
          documentMimeType: doc.mimeType,
        },
        currentUser?.id,
      )
        .then((serverMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    id: serverMsg.id,
                    uploadStatus: "sent" as const,
                    status: "sent" as const,
                    documentUri: canonicalUrl,
                    date: serverMsg.date ?? m.date,
                    moderationState: serverMsg.moderationState,
                  }
                : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { id: serverMsg.id, status: "sent", uploadStatus: "sent", documentUri: canonicalUrl, date: serverMsg.date, moderationState: serverMsg.moderationState },
          );
          // The send succeeded — clear any outbox row for this
          // clientMessageId (no-op when the first send never had one).
          removeChatOutboxEntry(clientMessageId).catch(() => undefined);
        })
        .catch(async (err: unknown) => {
          // Terminal rejections mirror the text path — a block/membership
          // loss can never succeed on retry.
          if (err instanceof ApiRequestError && (err.status === 400 || err.status === 403)) {
            show(
              err.status === 400
                ? namespaceT('messaging')('safety.scamBlockToast')
                : namespaceT('messaging')('outcomes.cannotSend'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId ? { ...m, status: "failed" as const, uploadStatus: "sent" as const, documentUri: canonicalUrl } : m,
              ),
            );
            patchStoreMessage(
              { id: msgId, clientMessageId },
              { status: "failed", uploadStatus: "sent", documentUri: canonicalUrl },
            );
            return;
          }
          // Upload succeeded, send outcome unknown — the pending label
          // names what the device knows (offline → queued, link up →
          // reconciling); don't fail.
          const pendingStatus = await pendingStatusForFailedSend();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, status: pendingStatus, uploadStatus: "sent" as const, documentUri: canonicalUrl } : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { status: pendingStatus, uploadStatus: "sent", documentUri: canonicalUrl },
          );
          enqueueChatMessage({
            conversationId,
            clientMessageId,
            text: doc.name,
            metadata: {
              mediaUri: canonicalUrl,
              type: 'document',
              documentUri: canonicalUrl,
              documentName: doc.name,
              documentMimeType: doc.mimeType,
            },
          });
        });
    },
    [conversationId, show, currentUser?.id, patchStoreMessage],
  );

  // ---------------------------------------------------------------------------
  // Voice messages — report 19. Recording preview → presign → PUT → finalize
  // → voice send with idempotent clientMessageId. Unknown-outcome sends use
  // the durable outbox, just like media and text.
  // ---------------------------------------------------------------------------
  const sendVoiceMessage = useCallback(
    async (msgId: string, draft: { uri: string; fileName: string; contentType: string; durationMs: number; sizeBytes: number }, existingCanonicalUrl?: string, stableClientMessageId?: string) => {
      if (!conversationId) return;
      // P0-MSG-2: reuse the clientMessageId stamped on the optimistic voice
      // bubble so a retry after an unknown outcome deduplicates server-side.
      const clientMessageId = stableClientMessageId ?? createStableId('cmsg');

      let canonicalUrl: string;
      if (existingCanonicalUrl && existingCanonicalUrl.startsWith('http')) {
        canonicalUrl = existingCanonicalUrl;
      } else {
        try {
          const uploaded = await uploadMedia(draft.uri, 'voice');
          canonicalUrl = uploaded.publicUrl;
        } catch {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, uploadStatus: "failed" as const } : m,
            ),
          );
          patchStoreMessage({ id: msgId, clientMessageId }, { uploadStatus: "failed" });
          show(namespaceT('messaging')('outcomes.voiceUploadFailed'), "error");
          return;
        }
      }

      const voiceMetadata = {
        durationMs: draft.durationMs,
        bytes: draft.sizeBytes,
        container: 'm4a' as const,
        codec: 'aac' as const,
      };

      sendConversationMessageOnApi(
        conversationId,
        '',
        { mediaUri: canonicalUrl, mediaType: 'voice' as const, ...voiceMetadata },
        clientMessageId,
        { type: 'voice' as const, mediaUri: canonicalUrl },
        currentUser?.id,
      )
        .then((serverMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    id: serverMsg.id,
                    status: "sent" as const,
                    uploadStatus: "sent" as const,
                    voiceUri: canonicalUrl,
                    date: serverMsg.date ?? m.date,
                    moderationState: serverMsg.moderationState,
                  }
                : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { id: serverMsg.id, status: "sent", uploadStatus: "sent", voiceUri: canonicalUrl, date: serverMsg.date, moderationState: serverMsg.moderationState },
          );
          // The send succeeded — clear any outbox row for this
          // clientMessageId (no-op when the first send never had one).
          removeChatOutboxEntry(clientMessageId).catch(() => undefined);
        })
        .catch(async (err: unknown) => {
          // Terminal rejections mirror the text/media/document paths — a
          // scam block (400) or a recipient-block/membership loss (403)
          // can never succeed on retry, so the bubble must fail visibly
          // instead of entering the pending state + the outbox and
          // promising a delivery that is impossible.
          if (err instanceof ApiRequestError && (err.status === 400 || err.status === 403)) {
            show(
              err.status === 400
                ? namespaceT('messaging')('safety.scamBlockToast')
                : namespaceT('messaging')('outcomes.cannotSend'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId ? { ...m, status: "failed" as const, uploadStatus: "sent" as const, voiceUri: canonicalUrl } : m,
              ),
            );
            patchStoreMessage(
              { id: msgId, clientMessageId },
              { status: "failed", uploadStatus: "sent", voiceUri: canonicalUrl },
            );
            return;
          }
          // Upload succeeded, send outcome unknown — the pending label
          // names what the device knows (offline → queued, link up →
          // reconciling); don't fail.
          const pendingStatus = await pendingStatusForFailedSend();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, status: pendingStatus, uploadStatus: "sent" as const, voiceUri: canonicalUrl } : m,
            ),
          );
          patchStoreMessage(
            { id: msgId, clientMessageId },
            { status: pendingStatus, uploadStatus: "sent", voiceUri: canonicalUrl },
          );
          enqueueChatMessage({
            conversationId,
            clientMessageId,
            text: '',
            metadata: { mediaUri: canonicalUrl, type: 'voice', ...voiceMetadata },
          });
        });
    },
    [conversationId, show, currentUser?.id, patchStoreMessage],
  );

  const createVoiceMessage = useCallback(
    (draft: { uri: string; fileName: string; contentType: string; durationMs: number; sizeBytes: number }): Message => {
      // P0-06: Generate the clientMessageId BEFORE creating the optimistic
      // bubble so retry reuses the same id — the server dedups on
      // (conversation_id, sender_user_id, client_message_id).
      const clientMessageId = createStableId('cmsg');
      const sentAt = new Date().toISOString();
      return {
        id: makeStableId('msg_voice', 7),
        type: 'voice',
        sender: 'me',
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text: '',
        voiceUri: draft.uri,
        voiceDurationMs: draft.durationMs,
        voiceContainer: 'm4a',
        voiceCodec: 'aac',
        uploadStatus: 'uploading',
        clientMessageId,
      };
    },
    [currentUser?.username],
  );

  const handleSendVoice = useCallback(
    async (draft: { uri: string; fileName: string; contentType: string; durationMs: number; sizeBytes: number }) => {
      if (!conversationId) return;
      const outgoing = createVoiceMessage(draft);
      pushMessage(outgoing);
      appendToConversationStore(outgoing, currentUser?.id ?? 'me');
      haptic.success();
      scheduleScrollToEnd();
      sendVoiceMessage(outgoing.id, draft, undefined, outgoing.clientMessageId);
    },
    [conversationId, createVoiceMessage, pushMessage, appendToConversationStore, currentUser?.id, haptic, scheduleScrollToEnd, sendVoiceMessage],
  );

  const handleRetryUpload = useCallback(
    (msgId: string) => {
      setMessages((prev) => {
        const msg = prev.find((m) => m.id === msgId);
        if (!msg || msg.uploadStatus === "uploading") return prev;

        if (msg.type === 'voice' && msg.voiceUri && msg.voiceDurationMs) {
          // Voice retry: reuse the canonical URL if already uploaded, or
          // re-upload the local draft if still a file:// URI.
          const alreadyUploaded = msg.voiceUri.startsWith('http');
          setTimeout(() => {
            sendVoiceMessage(
              msgId,
              {
                uri: alreadyUploaded ? msg.voiceUri! : msg.voiceUri!,
                fileName: `voice_retry_${Date.now()}.m4a`,
                contentType: 'audio/m4a',
                durationMs: msg.voiceDurationMs!,
                sizeBytes: 0,
              },
              alreadyUploaded ? msg.voiceUri : undefined,
              msg.clientMessageId,
            );
          }, 0);
          return prev.map((m) =>
            m.id === msgId ? { ...m, uploadStatus: "uploading" as const } : m,
          );
        }

        // Document retry: same upload-or-reuse-canonical contract as voice.
        // Without this branch a failed document send had a retry affordance
        // that silently did nothing (no mediaUri/mediaType on the row).
        if (msg.type === 'document') {
          const docUri = msg.documentUri ?? msg.mediaUri;
          if (!docUri) return prev;
          const alreadyUploaded = docUri.startsWith('http');
          setTimeout(() => {
            sendDocumentMessage(
              msgId,
              {
                uri: docUri,
                name: msg.documentName ?? 'Document',
                mimeType: msg.documentMimeType,
              },
              alreadyUploaded ? docUri : undefined,
              msg.clientMessageId,
              msg.text || undefined,
            );
          }, 0);
          return prev.map((m) =>
            m.id === msgId ? { ...m, uploadStatus: "uploading" as const } : m,
          );
        }

        if (!msg.mediaUri || !msg.mediaType) return prev;
        // P0.7: If the media was already uploaded (canonical URL exists),
        // pass it so sendMediaMessage skips re-upload and only retries the
        // message send with the same clientMessageId.
        const alreadyUploaded = msg.mediaUri.startsWith('http');
        setTimeout(
          () => sendMediaMessage(
            msgId,
            msg.mediaUri!,
            msg.mediaType!,
            msg.text || undefined,
            alreadyUploaded ? msg.mediaUri : undefined,
            msg.clientMessageId,
            msg.replyToMessageId,
          ),
          0,
        );
        return prev.map((m) =>
          m.id === msgId ? { ...m, uploadStatus: "uploading" as const } : m,
        );
      });
      haptic.light();
    },
    [sendMediaMessage, sendVoiceMessage, sendDocumentMessage, haptic],
  );

  const handleRetrySendMessage = useCallback(
    (msgId: string) => {
      if (!conversationId) return;
      // Resolve the live row from the ref mirror — side effects (the resend
      // dispatch) must NOT live inside a setState updater, where React is
      // free to invoke them during render at an uncontrolled time.
      const msg = messagesRef.current.find((m) => m.id === msgId);
      if (!msg || msg.status === "sending" || msg.uploadStatus === "uploading") return;
      // P0-MSG-2: reuse the same clientMessageId so the backend replays the
      // original message if the previous request actually succeeded.
      const clientMessageId = msg.clientMessageId ?? createStableId('cmsg');

      // Typed resends: a status-'failed' media/voice/document row already
      // has its canonical upload URL — only the message-send step failed.
      // Routing these through the plain-text path would silently drop the
      // attachment (media caption re-sent as text) or no-op entirely
      // (voice/document carry no `text`, so the old `!msg.text` guard
      // returned without retrying). The typed senders re-enter their own
      // lifecycle: terminal rejections fail visibly, unknown outcomes
      // reconcile + re-queue the outbox.
      if (msg.type === 'voice' && msg.voiceUri && msg.voiceDurationMs != null) {
        const canonical = msg.voiceUri.startsWith('http') ? msg.voiceUri : undefined;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, status: "sending" as const, clientMessageId }
              : m,
          ),
        );
        patchStoreMessage({ id: msgId }, { status: "sending" });
        void sendVoiceMessage(
          msgId,
          {
            uri: msg.voiceUri,
            fileName: `voice_retry_${Date.now()}.m4a`,
            contentType: 'audio/m4a',
            durationMs: msg.voiceDurationMs,
            sizeBytes: 0,
          },
          canonical,
          clientMessageId,
        );
        haptic.light();
        return;
      }

      if (msg.type === 'document') {
        const docUri = msg.documentUri ?? msg.mediaUri;
        if (!docUri) return;
        const canonical = docUri.startsWith('http') ? docUri : undefined;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, status: "sending" as const, clientMessageId }
              : m,
          ),
        );
        patchStoreMessage({ id: msgId }, { status: "sending" });
        void sendDocumentMessage(
          msgId,
          {
            uri: docUri,
            name: msg.documentName ?? 'Document',
            mimeType: msg.documentMimeType,
          },
          canonical,
          clientMessageId,
          msg.text || undefined,
        );
        haptic.light();
        return;
      }

      if (msg.mediaUri && msg.mediaType && (msg.type === 'media' || msg.type === 'text')) {
        const canonical = msg.mediaUri.startsWith('http') ? msg.mediaUri : undefined;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, status: "sending" as const, clientMessageId }
              : m,
          ),
        );
        patchStoreMessage({ id: msgId }, { status: "sending" });
        void sendMediaMessage(
          msgId,
          msg.mediaUri,
          msg.mediaType,
          msg.text || undefined,
          canonical,
          clientMessageId,
          msg.replyToMessageId,
        );
        haptic.light();
        return;
      }

      // Text (and text-like) resend — the original contract.
      if (!msg.text) return;
      const retryText = msg.text;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, status: "sending" as const, clientMessageId }
            : m,
        ),
      );
      patchStoreMessage({ id: msgId }, { status: "sending" });
      sendConversationMessageOnApi(conversationId, retryText, undefined, clientMessageId, undefined, currentUser?.id)
            .then((serverMsg) => {
              setMessages((p) =>
                p.map((m) =>
                  m.id === msgId
                    ? { ...m, id: serverMsg.id, status: "sent" as const, date: serverMsg.date ?? m.date, moderationState: serverMsg.moderationState }
                    : m,
                ),
              );
              patchStoreMessage(
                { id: msgId, clientMessageId },
                { id: serverMsg.id, status: "sent", readStatus: "sent", date: serverMsg.date, moderationState: serverMsg.moderationState },
              );
              // The retry won — clear the durable row for this
              // clientMessageId. An exhausted entry settled the bubble to
              // 'failed'; without this the row would keep claiming a
              // failure the sent message no longer carries.
              removeChatOutboxEntry(clientMessageId).catch(() => undefined);
            })
            .catch(async (err: unknown) => {
              // Mirror the first-send contract: terminal rejections (scam
              // block 400, recipient-block/membership loss 403) fail
              // visibly; a dropped response is an UNKNOWN outcome and goes
              // back to the pending state + the durable outbox, not a hard
              // fail. The pending label names what the device knows
              // (offline → queued, link up → reconciling).
              if (err instanceof ApiRequestError && (err.status === 400 || err.status === 403)) {
                show(
                  err.status === 400
                    ? namespaceT('messaging')('safety.scamBlockToast')
                    : namespaceT('messaging')('outcomes.cannotSend'),
                  "error",
                );
                setMessages((p) =>
                  p.map((m) =>
                    m.id === msgId ? { ...m, status: "failed" as const } : m,
                  ),
                );
                patchStoreMessage({ id: msgId, clientMessageId }, { status: "failed" });
                return;
              }
              const pendingStatus = await pendingStatusForFailedSend();
              setMessages((p) =>
                p.map((m) =>
                  m.id === msgId ? { ...m, status: pendingStatus } : m,
                ),
              );
              patchStoreMessage({ id: msgId, clientMessageId }, { status: pendingStatus });
              enqueueChatMessage({
                conversationId,
                clientMessageId,
                text: retryText,
                replyToMessageId: msg.replyToMessageId,
              }).catch(() => undefined);
            });
      haptic.light();
    },
    [conversationId, show, haptic, currentUser?.id, patchStoreMessage, sendMediaMessage, sendVoiceMessage, sendDocumentMessage],
  );

  // The media type is not decided here. The composer read it off the asset the user picked
  // (useConversationComposer.resolvePickedMediaType) and this is the layer that writes it into a
  // message row, so it carries that value. Re-deriving it from a URI here would put a second, weaker
  // answer in the one place where the answer becomes permanent.
  const createMediaMessage = useCallback(
    (attachment: { uri: string; mediaType: "image" | "video" }, replyToMessageId?: string): Message => {
      const mediaType = attachment.mediaType;
      const sentAt = new Date().toISOString();
      return {
        id: makeStableId(`msg_${mediaType}`, 7),
        type: "media",
        sender: "me",
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text: "",
        mediaUri: attachment.uri,
        mediaType,
        ...(replyToMessageId ? { replyToMessageId } : {}),
        uploadStatus: "uploading",
        clientMessageId: createStableId('cmsg'),
      };
    },
    [currentUser?.username],
  );

  /**
   * Send everything the composer staged.
   *
   * Each picked item is its own message with its own `clientMessageId`, because that is what makes a
   * retry honest: if the third photo's upload failed, tapping that bubble replays only the third
   * photo. The text the user typed rides on the first item — one caption describes the set, and
   * repeating it under every photo would be three messages saying the same thing — and the reply the
   * user armed is carried too, so a quote they set is not silently dropped by a media send.
   */
  const handleSendPendingAttachments = useCallback(
    (
      caption: string,
      attachments: { uri: string; mediaType: "image" | "video" }[],
      clearAttachments: () => void,
      replyToMessageId?: string,
    ) => {
      if (!attachments.length) return;
      attachments.forEach((attachment, index) => {
        const outgoing = createMediaMessage(attachment, index === 0 ? replyToMessageId : undefined);
        if (index === 0 && caption) {
          outgoing.text = caption;
        }
        pushMessage(outgoing);
        appendToConversationStore(outgoing, currentUser?.id ?? "me");
        sendMediaMessage(
          outgoing.id,
          attachment.uri,
          attachment.mediaType,
          outgoing.text || undefined,
          undefined,
          outgoing.clientMessageId,
          outgoing.replyToMessageId,
        );
      });
      haptic.success();
      scheduleScrollToEnd();
      clearAttachments();
    },
    [createMediaMessage, pushMessage, appendToConversationStore, currentUser?.id, haptic, scheduleScrollToEnd, sendMediaMessage],
  );

  // Document send — real upload + typed message, same optimistic lifecycle
  // as media. The bubble renders the document row from documentUri.
  const handleSendPendingDocument = useCallback(
    (
      caption: string,
      pendingDocument: { uri: string; name: string; mimeType?: string } | null,
      setPendingDocument: (v: null) => void,
    ) => {
      if (!pendingDocument || !conversationId) return;
      const sentAt = new Date().toISOString();
      const outgoing: Message = {
        id: makeStableId('msg_doc', 7),
        type: 'document',
        sender: 'me',
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text: caption || '',
        documentUri: pendingDocument.uri,
        documentName: pendingDocument.name,
        documentMimeType: pendingDocument.mimeType,
        uploadStatus: 'uploading',
        status: 'sending',
        clientMessageId: createStableId('cmsg'),
      };
      pushMessage(outgoing);
      appendToConversationStore(outgoing, currentUser?.id ?? 'me');
      haptic.success();
      scheduleScrollToEnd();
      sendDocumentMessage(outgoing.id, pendingDocument, undefined, outgoing.clientMessageId, caption || undefined);
      setPendingDocument(null);
    },
    [conversationId, currentUser?.id, currentUser?.username, pushMessage, appendToConversationStore, haptic, scheduleScrollToEnd, sendDocumentMessage],
  );

  // Share the conversation's linked listing as a product card. Optimistic
  // push + API send + clientMessageId reconcile — same lifecycle as
  // sendMessage. The card snapshot rides in `metadata.listingShare`.
  const sendListingShare = useCallback(
    (listing: {
      id: string;
      title: string;
      price: number;
      originalPrice?: number | null;
      images?: string[];
      image?: string | null;
      brand?: string | null;
      size?: string | null;
      condition?: string | null;
      sellerId?: string | null;
      sellerUsername?: string | null;
      sellerRating?: number | null;
      sellerReviewCount?: number | null;
      isSold?: boolean;
    }) => {
      if (!conversationId) return;
      const localId = makeStableId('msg_share', 7);
      const clientMessageId = createStableId('cmsg');
      const image = listing.image ?? listing.images?.[0] ?? null;
      const sentAt = new Date().toISOString();
      const outgoing: Message = {
        id: localId,
        type: 'listing_share',
        sender: 'me',
        senderId: currentUser?.id ?? 'me',
        timestamp: sentAt,
        date: sentAt,
        senderLabel: describeChatSenderName(namespaceT("messaging"), { sender: "me", knownLabel: currentUser?.username }),
        text: `Shared a listing: ${listing.title}`,
        listing: {
          id: listing.id,
          title: listing.title,
          price: listing.price,
          originalPrice: listing.originalPrice ?? undefined,
          image: image ?? undefined,
          brand: listing.brand ?? undefined,
          size: listing.size ?? undefined,
          condition: listing.condition ?? undefined,
          sellerId: listing.sellerId ?? undefined,
          sellerUsername: listing.sellerUsername ?? undefined,
          sellerRating: listing.sellerRating ?? undefined,
          sellerReviewCount: listing.sellerReviewCount ?? undefined,
          isSold: listing.isSold === true,
        },
        status: 'sending',
        clientMessageId,
      };
      pushMessage(outgoing);
      appendToConversationStore(outgoing, currentUser?.id ?? 'me');
      scheduleScrollToEnd();
      haptic.light();

      sendConversationMessageOnApi(
        conversationId,
        outgoing.text ?? '',
        {
          // The reference is all this client is entitled to assert. The card the
          // other person sees is built from the listing row and the seller's
          // review aggregate (lib/listingChatCardFacts.ts); this device's copy
          // above is display data for the sender's own screen until the server's
          // message comes back through chat.message.created.
          listingShare: {
            listingId: listing.id,
          },
        },
        clientMessageId,
        undefined,
        currentUser?.id,
      )
        .then((serverMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === localId
                ? { ...m, id: serverMsg.id, status: 'sent' as const, date: serverMsg.date ?? m.date, moderationState: serverMsg.moderationState }
                : m,
            ),
          );
          patchStoreMessage(
            { clientMessageId },
            { id: serverMsg.id, status: 'sent', readStatus: 'sent', date: serverMsg.date, moderationState: serverMsg.moderationState },
          );
          // The send succeeded — clear any outbox row for this
          // clientMessageId (no-op when the first send never had one).
          removeChatOutboxEntry(clientMessageId).catch(() => undefined);
        })
        .catch(async (err: unknown) => {
          // Terminal rejections mirror the text/media/document/voice paths —
          // a scam block (400) or recipient-block/membership loss (403) can
          // never succeed on retry, so the card must fail visibly instead of
          // entering the pending state and promising an impossible delivery.
          if (err instanceof ApiRequestError && (err.status === 400 || err.status === 403)) {
            show(
              err.status === 400
                ? namespaceT('messaging')('safety.scamBlockToast')
                : namespaceT('messaging')('outcomes.cannotSend'),
              "error",
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === localId ? { ...m, status: "failed" as const } : m,
              ),
            );
            patchStoreMessage({ clientMessageId }, { status: "failed" });
            return;
          }
          // Dropped response — unknown outcome. The server may have created
          // the card; the pending label names what the device knows
          // (offline → queued, link up → reconciling) and the durable
          // outbox replay is queued exactly like a text send (the
          // listingShare snapshot rides in metadata, which the drain
          // replays verbatim).
          const pendingStatus = await pendingStatusForFailedSend();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === localId ? { ...m, status: pendingStatus } : m,
            ),
          );
          patchStoreMessage({ clientMessageId }, { status: pendingStatus });
          enqueueChatMessage({
            conversationId,
            clientMessageId,
            text: outgoing.text ?? '',
            metadata: { listingShare: { listingId: listing.id } },
          }).catch(() => undefined);
          show(namespaceT('messaging')('outcomes.listingShareUnconfirmed'), 'error');
        });
    },
    [
      conversationId,
      currentUser?.id,
      currentUser?.username,
      pushMessage,
      appendToConversationStore,
      scheduleScrollToEnd,
      haptic,
      patchStoreMessage,
      show,
    ],
  );

  // P2-03: Edit a sent message (sender-only, server-enforced 15-minute
  // window). Optimistically apply the new text + Edited marker; reconcile
  // with the server response; revert to the original text on failure.
  const editMessage = useCallback(
    (messageId: string, newText: string) => {
      const trimmed = newText.trim();
      if (!conversationId || !trimmed) return;
      const original = messagesRef.current.find((m) => m.id === messageId);
      if (!original || original.text === trimmed) return;
      haptic.light();
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, text: trimmed, isEdited: true }
            : m,
        ),
      );
      patchStoreMessage({ id: messageId }, { text: trimmed, isEdited: true });
      editConversationMessageOnApi(conversationId, messageId, trimmed, currentUser?.id)
        .then((serverMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId
                ? { ...m, text: serverMsg.text ?? trimmed, isEdited: true, editedAt: serverMsg.editedAt ?? m.editedAt }
                : m,
            ),
          );
          patchStoreMessage({ id: messageId }, { text: serverMsg.text ?? trimmed, isEdited: true });
        })
        .catch((err: unknown) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId
                ? { ...m, text: original.text, isEdited: original.isEdited }
                : m,
            ),
          );
          patchStoreMessage({ id: messageId }, { text: original.text, isEdited: original.isEdited });
          const message =
            err instanceof ApiRequestError && err.status === 403
              ? namespaceT('messaging')('outcomes.editExpired')
              : namespaceT('messaging')('outcomes.editFailed');
          show(message, "error");
        });
    },
    [conversationId, currentUser?.id, haptic, patchStoreMessage, show],
  );

  // Save in chat — Snapchat-style negotiated persistence. Either party
  // may save or retract their save; the marker is shared state both sides
  // see. Optimistically apply the actor's add/remove, then reconcile with
  // the server's authoritative savedBy set; roll back on failure.
  const toggleSaveInChat = useCallback(
    (msg: Message) => {
      if (!conversationId) return;
      const myId = currentUser?.id;
      if (!myId) return;
      // Resolve the live message — the caller may hold a stale snapshot
      // (e.g. the context-menu selection) that predates a realtime save.
      const live = messagesRef.current.find((m) => m.id === msg.id) ?? msg;
      const priorSavedBy = live.savedBy ?? [];
      const priorSavedAt = live.savedAt;
      const wasSavedByMe = priorSavedBy.includes(myId);
      const optimisticSavedBy = wasSavedByMe
        ? priorSavedBy.filter((id) => id !== myId)
        : [...priorSavedBy, myId];
      const applySavedState = (savedBy: string[], savedAt?: string) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id
              ? { ...m, savedBy, isSavedInChat: savedBy.length > 0, savedAt }
              : m,
          ),
        );
        patchStoreMessage(
          { id: msg.id },
          { savedBy, isSavedInChat: savedBy.length > 0, savedAt },
        );
      };
      haptic.light();
      applySavedState(
        optimisticSavedBy,
        wasSavedByMe ? priorSavedAt : priorSavedAt ?? new Date().toISOString(),
      );
      const request = wasSavedByMe
        ? unsaveMessageInChatOnApi(conversationId, msg.id)
        : saveMessageInChatOnApi(conversationId, msg.id);
      request
        .then((res) => {
          applySavedState(res.savedBy, res.savedAt ?? undefined);
        })
        .catch(() => {
          applySavedState(priorSavedBy, priorSavedAt);
          show(
            wasSavedByMe
              ? namespaceT('messaging')('outcomes.saveRemoveFailed')
              : namespaceT('messaging')('outcomes.saveAddFailed'),
            "error",
          );
        });
    },
    [conversationId, currentUser?.id, haptic, patchStoreMessage, show],
  );

  const scheduleUndoClear = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setRecentlyDeleted([]), 5000);
  }, []);

  const handleUndoDelete = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (deleteApiStatusRef.current === "success") {
      show(namespaceT('messaging')('outcomes.deleteServerConfirmed'), "info");
      setRecentlyDeleted([]);
      return;
    }
    setMessages((prev) => {
      // Restore in place for in-place tombstones (delete-for-everyone) and
      // re-append for removed messages (delete-for-me) — never duplicate.
      const byId = new Map(recentlyDeleted.map((m) => [m.id, m]));
      const restoredIds = new Set<string>();
      const merged = prev.map((m) => {
        const original = byId.get(m.id);
        if (original) restoredIds.add(m.id);
        return original ?? m;
      });
      const missing = recentlyDeleted.filter((m) => !restoredIds.has(m.id));
      const all = [...merged, ...missing];
      all.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      return all;
    });
    // Restore store-side tombstones for `everyone` deletes still in flight —
    // the row may have been patched with isDeleted; patchConversationMessage
    // no-ops when the row is already gone (`me` deletes).
    recentlyDeleted.forEach((m) => {
      patchStoreMessage({ id: m.id }, m);
    });
    setRecentlyDeleted([]);
    show(t("chat.messagesRestored"), "success");
  }, [recentlyDeleted, show, patchStoreMessage]);

  const handleBulkDelete = useCallback(
    (selectedMessageIds: Set<string>, exitSelectionMode: () => void) => {
      const idsToDelete = new Set(selectedMessageIds);
      const toDelete = messages.filter((m) => idsToDelete.has(m.id));
      if (toDelete.length === 0) {
        exitSelectionMode();
        return;
      }
      setConfirmation({
        title: "Delete messages?",
        message: `This will remove ${toDelete.length} message${toDelete.length === 1 ? "" : "s"}.`,
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        variant: "danger",
        onConfirm: async () => {
          haptic.medium();
          deleteApiStatusRef.current = "pending";
          setRecentlyDeleted(toDelete);
          setMessages((prev) => prev.filter((m) => !idsToDelete.has(m.id)));
          // Bulk deletes are `me`-scope — drop the store rows too so a
          // hydration reset can't resurrect them.
          if (conversationId) {
            idsToDelete.forEach((id) =>
              useStore.getState().removeConversationMessage(conversationId, id),
            );
          }
          exitSelectionMode();
          scheduleUndoClear();
          try {
            if (!conversationId) throw new Error("No conversation");
            await Promise.all(
              toDelete.map((m) => deleteConversationMessageOnApi(conversationId, m.id, 'me')),
            );
            deleteApiStatusRef.current = "success";
          } catch {
            deleteApiStatusRef.current = "error";
            show(namespaceT('messaging')('outcomes.deletePartial'), "error");
          }
        },
      });
    },
    [messages, conversationId, haptic, show, scheduleUndoClear, patchStoreMessage],
  );

  const handleDeleteMessage = useCallback(
    (msg: Message) => {
      const isOwnMessage = msg.sender === "me";
      const messageAgeMs = msg.date ? Date.now() - new Date(msg.date).getTime() : Infinity;
      const withinDeleteWindow = messageAgeMs < 24 * 60 * 60 * 1000;
      const canDeleteForEveryone = isOwnMessage && withinDeleteWindow;

      const performDelete = async (scope: 'me' | 'everyone') => {
        haptic.medium();
        deleteApiStatusRef.current = "pending";
        setRecentlyDeleted([msg]);
        // `everyone` tombstones in place — the slot stays legible for both
        // sides; `me` removes locally (the message still exists for others).
        setMessages((prev) =>
          scope === 'everyone'
            ? prev.map((m) => (m.id === msg.id ? toDeletedTombstone(m) : m))
            : prev.filter((m) => m.id !== msg.id),
        );
        // Mirror the delete into the conversation store so a hydration reset
        // can't resurrect the row: tombstone for `everyone`, removal for `me`.
        if (scope === 'everyone') {
          const tombstone = toDeletedTombstone(msg);
          patchStoreMessage(
            { id: msg.id },
            {
              text: tombstone.text,
              mediaUri: tombstone.mediaUri,
              mediaType: tombstone.mediaType,
              voiceUri: tombstone.voiceUri,
              voiceDurationMs: tombstone.voiceDurationMs,
              voiceWaveform: tombstone.voiceWaveform,
              replyToMessageId: tombstone.replyToMessageId,
              reactions: tombstone.reactions,
              isDeleted: true,
              deletedForEveryoneAt: tombstone.deletedForEveryoneAt,
            },
          );
        } else if (conversationId) {
          useStore.getState().removeConversationMessage(conversationId, msg.id);
        }
        scheduleUndoClear();
        try {
          if (!conversationId) throw new Error("No conversation");
          await deleteConversationMessageOnApi(conversationId, msg.id, scope);
          deleteApiStatusRef.current = "success";
        } catch {
          deleteApiStatusRef.current = "error";
          // Failed `everyone` deletes must restore the original content —
          // the message is still visible to the other side.
          if (scope === 'everyone') {
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.id ? msg : m)),
            );
            patchStoreMessage({ id: msg.id }, msg);
          }
          show(scope === 'everyone'
            ? namespaceT('messaging')('outcomes.deleteEveryoneFailed')
            : namespaceT('messaging')('outcomes.deleteLocalOnly'), "info");
        }
      };

      if (canDeleteForEveryone) {
        // Two real actions (delete for everyone / delete for me) plus an
        // implicit abort via backdrop dismiss. The destructive option is
        // the confirm button; the less-destructive option is the cancel
        // button. Labels make both actions explicit so neither reads as a
        // plain "cancel".
        setConfirmation({
          title: "Delete message?",
          message: "Choose how to delete this message.",
          confirmLabel: "Delete for everyone",
          cancelLabel: "Delete for me",
          variant: "danger",
          onConfirm: () => performDelete('everyone'),
          onCancel: () => performDelete('me'),
        });
      } else {
        setConfirmation({
          title: "Delete message?",
          message: "This message will be removed for you.",
          confirmLabel: "Delete",
          cancelLabel: "Cancel",
          variant: "danger",
          onConfirm: () => performDelete('me'),
        });
      }
    },
    [conversationId, haptic, show, scheduleUndoClear],
  );

  // When the user is at the bottom, record the seen message count so
  // unread messages arriving while scrolled up can be counted for the
  // scroll-to-bottom FAB badge (Instagram/WhatsApp pattern).
  useEffect(() => {
    if (!showScrollToBottom) {
      seenMessageCountRef.current = messages.length;
    }
  }, [messages.length, showScrollToBottom]);

  const unreadBelowCount = showScrollToBottom
    ? Math.max(0, messages.length - seenMessageCountRef.current)
    : 0;

  const scrollToBottom = useCallback(() => {
    listRef.current?.scrollToEnd({ animated: true });
    setShowScrollToBottom(false);
    seenMessageCountRef.current = messagesRef.current.length;
  }, []);

  const scrollToMessage = useCallback((messageId: string): boolean => {
    const idx = messagesRef.current.findIndex((m) => m.id === messageId);
    if (idx < 0 || !listRef.current) return false;
    try {
      listRef.current.scrollToIndex({
        index: idx,
        animated: true,
        viewPosition: 0.5,
      });
      return true;
    } catch {
      // The caller can open the focused context surface if the list cannot
      // address a loaded row (for example, before layout has measured it).
      return false;
    }
  }, []);

  // Date separator computation.
  //
  // A day boundary is the date authority's definition of "the same day"
  // (`localDayKey`), on an instant parsed by `parseServerDate`. It used to be a
  // comparison of timestamp strings: `parseMessageDate` returned null for the
  // `created_at::text` values this backend selects for every chat row, and the
  // fallback compared the raw strings — so on a device, where Hermes reads those
  // values as NaN, two messages sent a minute apart looked like two different
  // days, and the labels `formatDateSeparator` produced were null for all of
  // them. A real thread showed no day structure at all.
  //
  // A message with no readable day does not invent a boundary. The first message
  // is always marked: a thread opens with its heading.
  const dateSeparatorIndices = useMemo(() => {
    const indices = new Set<number>();
    for (let i = 0; i < messages.length; i++) {
      if (i === 0) {
        indices.add(i);
        continue;
      }
      const prevDay = localDayKey(messages[i - 1]?.date);
      const currentDay = localDayKey(messages[i]?.date);
      if (currentDay && prevDay && currentDay !== prevDay) {
        indices.add(i);
      }
    }
    return indices;
  }, [messages]);

  // Unread divider
  const unreadDividerIndex = useMemo(() => {
    if (!wasUnreadOnOpenRef.current) return -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sender === "other" && !messages[i].isSystem) {
        return i;
      }
    }
    return -1;
  }, [messages]);

  const handleMessageListScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const isNearBottom =
        contentSize.height - contentOffset.y - layoutMeasurement.height < 150;
      setShowScrollToBottom(!isNearBottom);
      if (isNearBottom && conversationId) {
        const latest = messagesRef.current[messagesRef.current.length - 1];
        if (latest && latest.id !== lastBatchReadRef.current && latest.sender !== 'me') {
          lastBatchReadRef.current = latest.id;
          void markConversationReadBatchOnApi(conversationId, {
            upToMessageId: latest.id,
          }).catch(() => undefined);
        }
      }
      // P0.6: Trigger incremental history load when the user scrolls near
      // the top. The FlashList's maintainVisibleContentPosition or the
      // screen's scroll-anchor logic preserves the visual position.
      if (contentOffset.y < 100 && hasMoreOlder && !isLoadingOlder) {
        void loadOlderMessages();
      }
    },
    [hasMoreOlder, isLoadingOlder, loadOlderMessages, conversationId],
  );

  return {
    messages,
    setMessages,
    isSyncing,
    syncError,
    isOffline,
    showScrollToBottom,
    setShowScrollToBottom,
    unreadBelowCount,
    recentlyDeleted,
    composerSending,
    listRef,
    scheduleScrollToEnd,
    scrollToBottom,
    scrollToMessage,
    pushMessage,
    appendToConversationStore,
    confirmAgentDraft,
    retryAgentDraft,
    sendMessage,
    editMessage,
    toggleSaveInChat,
    sendListingShare,
    sendMediaMessage,
    sendVoiceMessage,
    sendDocumentMessage,
    handleSendPendingDocument,
    handleSendVoice,
    createVoiceMessage,
    handleRetryUpload,
    handleRetrySendMessage,
    createMediaMessage,
    handleSendPendingAttachments,
    handleUndoDelete,
    handleBulkDelete,
    handleDeleteMessage,
    confirmation,
    clearConfirmation,
    dateSeparatorIndices,
    unreadDividerIndex,
    handleMessageListScroll,
    syncMessagesFromApi,
    loadOlderMessages,
    retryOlderMessages,
    isLoadingOlder,
    hasMoreOlder,
    /** Older history can actually be paged in: a head sync landed (a cursor
     *  exists) and the server says more is older. False while the head sync
     *  has not succeeded — `loadOlderMessages` would no-op without a cursor,
     *  so callers that depend on warm progress (in-conversation search
     *  coverage) must not claim one. */
    canLoadOlderHistory: Boolean(oldestCursor) && hasMoreOlder,
    /** An older history page failed. The loaded thread is still truthful; the
     *  list header states the failure and `retryOlderMessages` re-reads it. */
    olderHistoryError,
  };
}
