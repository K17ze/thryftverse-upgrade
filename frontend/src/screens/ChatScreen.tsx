import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  type NativeSyntheticEvent,
  type NativeScrollEvent } from "react-native";
import { useSafeAreaInsets, SafeAreaView } from "react-native-safe-area-context";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/types";
import { openProfile } from "../navigation/openProfile";
import { openProductDetail } from "../platform/product/openProductDetail";
import { useAppTheme } from "../theme/ThemeContext";
import { Space } from "../theme/designTokens";
import { useChatPreferences } from '../hooks/useChatPreferences';
import { useAIPreferenceEnabled } from '../hooks/useAIPreferences';
import { chatThemeBackground } from '../services/chatPreferencesApi';
import { useFormattedPrice } from "../hooks/useFormattedPrice";
import { useBackendData } from "../context/BackendDataContext";

import { getAuthStoreGeneration, useStore } from "../store/useStore";
import {
  pinMessageOnApi,
  unpinMessageOnApi } from "../services/chatApi";
import { useToast } from "../context/ToastContext";
import { useHaptic } from "../hooks/useHaptic";
import { useAppTranslation } from "../i18n/useAppTranslation";
import { useA11yAudit } from "../hooks/useA11yAudit";
import { ChatComposer } from "../components/chat/ChatComposer";
import { ChatMessageList } from "../components/chat/ChatMessageList";
import { ChatTopBar } from "../components/chat/ChatTopBar";
import { ChatListingContextBar } from "../components/chat/ChatListingContextBar";
import { ChatTransactionStrip } from "../components/chat/ChatTransactionStrip";
import { ChatSafetyBanner } from "../components/chat/ChatSafetyBanner";
import { ChatBlockedBanner } from "../components/chat/ChatBlockedBanner";
import { ChatSelectionToolbar } from "../components/chat/ChatSelectionToolbar";
import { ChatSheets } from "../components/chat/ChatSheets";
import { GroupDescriptionBar } from "../components/chat/GroupDescriptionBar";
import { MentionSuggestionPicker } from "../components/chat/MentionSuggestionPicker";
import { PinnedMessageBar } from "../components/chat/PinnedMessageBar";
import { ReferencedMessageContextSheet } from "../components/chat/ReferencedMessageContextSheet";
import { MessageReactionsSheet } from "../components/chat/MessageReactionsSheet";
import { useChatMessageRenderer } from "../components/chat/useChatMessageRenderer";
import { detectChatSafetyWarning } from "../utils/chatSafetyWarnings";
import { useVisuallyComplete } from "../performance/visuallyComplete";
import {
  useConversationMessages,
  useConversationComposer,
  useConversationCommerce,
  useConversationAgents,
  useConversationSafety,
  useMessageSelection,
  usePinnedMessage,
  useHydratedChatMessages,
  useChatHeaderData,
  useChatContextualStack,
  useChatSearchScroll,
  useConversationServerSearch,
  resolveConversationSearchCoverage,
  useNewMessageTracker,
  useGroupSendPermission,
  useMentionComposer,
  type Message } from "../hooks/chat";
import { useTypingUsers, useChatGroupIdentityEvent, useChatGroupMembershipEvent, setActiveChatConversation } from "../services/realtimeClient";
import { TypingIndicator } from "../components/chat/TypingIndicator";
import { useReferencedMessageContext } from "../hooks/chat/useReferencedMessageContext";
type Props = NativeStackScreenProps<RootStackParamList, "Chat">;

export default function ChatScreen({ navigation, route }: Props) {
  const a11yRef = useRef<any>(null);
  useA11yAudit(a11yRef, 'ChatScreen');
  const { colors, isDark } = useAppTheme();
  const reportReady = useVisuallyComplete('Chat');

  const styles = useMemo(() => StyleSheet.create({
    screenRoot: {
      flex: 1,
      backgroundColor: colors.background },
    // The dots sit in the incoming bubble's column, not at the thread edge:
    // MessageBubble insets every bubble by row padding (16) + the always
    // present 28pt avatar/spacer + the 8pt column gap. A typing indicator
    // floating 28pt left of where the peer's next message will land reads as
    // misaligned chrome; aligned, it reads as the peer's turn in the thread.
    // (TypingIndicator's own container adds its Space.sm leading inset, so
    // the row pads by the avatar + gap only: 16 + 28 + 8 = the bubble column.)
    typingRow: {
      paddingLeft: Space.md + 28,
      paddingRight: Space.md,
      paddingBottom: Space.xxs,
      alignItems: 'flex-start' } }), [colors]);

  const { conversationId, itemId: routeItemId, offerPayload: routeOfferPayload } = route.params;
  const chatPreferences = useChatPreferences(conversationId);
  const chatBackground = chatThemeBackground(chatPreferences.query.data?.theme, isDark, colors.background);

  const currentUser = useStore((state) => state.currentUser);
  const composerAuthGeneration = getAuthStoreGeneration();
  const composerScope = JSON.stringify([
    currentUser?.id ?? null,
    conversationId ?? null,
    composerAuthGeneration,
  ]);
  const activeComposerScopeRef = useRef(composerScope);
  // Updated during render so callbacks resolving after a route/account switch
  // cannot commit a voice recording into whichever chat is now visible.
  activeComposerScopeRef.current = composerScope;

  const conversations = useStore((state) => state.conversations);

  const appendConversationMessage = useStore(
    (state) => state.appendConversationMessage,
  );

  const replaceConversationMessages = useStore(
    (state) => state.replaceConversationMessages,
  );

  const markConversationRead = useStore((state) => state.markConversationRead);

  const setConversationDraft = useStore((state) => state.setConversationDraft);

  const addMessageReaction = useStore((state) => state.addMessageReaction);

  const { show } = useToast();
  const { t: chatT } = useAppTranslation("messaging");

  const haptic = useHaptic();

  const insets = useSafeAreaInsets();

  const { listings } = useBackendData();

  const sellerQuickReplies = useStore((state) => state.sellerQuickReplies);
  const buyerQuickReplies = useStore((state) => state.buyerQuickReplies);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === conversationId),

    [conversationId, conversations],
  );

  const isGroup = conversation?.type === "group";

  // ── Pinned message ──────────────────────────────────────────────────
  // Fetch the conversation's pinned message on mount and when realtime
  // pin/unpin events arrive. Only group chats support pinning.
  const { pinnedMessage, refresh: refreshPinnedMessage } = usePinnedMessage(
    conversationId,
    isGroup,
    conversations,
  );

  // Group governance — resolved through the same owner the group members screen
  // uses. A group's send policy is a server row, and an admin can change it
  // from another device while this thread is open, so it is read and then kept
  // current rather than assumed for the length of the visit. A member's right
  // to post is never inferred from their role alone.
  const {
    isGroupManager,
    canSendMessages,
    sendPermission,
    retrySendPermissionCheck,
  } = useGroupSendPermission({
    conversation,
    currentUserId: currentUser?.id,
    enabled: isGroup,
  });

  // Pin — real endpoint, group admins/owners only (enforced server-side).
  const canPinMessage = isGroupManager;

  const handlePinMessage = useCallback(
    (msg: Message) => {
      if (!conversationId || !canPinMessage) return;
      const isPinned = pinnedMessage?.messageId === msg.id;
      const request = isPinned
        ? unpinMessageOnApi(conversationId, msg.id)
        : pinMessageOnApi(conversationId, msg.id);
      request
        .then(() => {
          refreshPinnedMessage();
          show(isPinned ? chatT("messageActions.unpinnedToast") : chatT("messageActions.pinnedToast"), "success");
        })
        .catch(() =>
          show(
            isPinned
              ? chatT("messageActions.unpinFailedToast")
              : chatT("messageActions.pinFailedToast"),
            "error",
          ),
        );
    },
    [
      conversationId,
      canPinMessage,
      pinnedMessage?.messageId,
      refreshPinnedMessage,
      show,
      chatT,
    ],
  );

  // ─── Controller hook: hydrated messages + sender-label lookups ───
  // useHydratedChatMessages owns the bot/user lookup maps, the store→Message
  // hydration transform, and the early composer-hydration messagesRef.
  const {
    hydratedMessages,
    messagesRef,
    userLookup } = useHydratedChatMessages({
    conversation,
    currentUser });

  // ─── Controller hook: composer state, attachments, search, reply ───
  // useConversationComposer owns text input, reply context, attachment picker,
  // pending attachment, voice recording toggle, reaction picker, search state,
  // and cross-device composer state hydration/persistence.
  const {
    input,
    setInput,
    setTypingInput,
    notifyStoppedTyping,
    replyTo,
    setReplyTo,
    editingMessage,
    setEditingMessage,
    attachmentPickerVisible,
    setAttachmentPickerVisible,
    isVoiceRecording,
    setIsVoiceRecording,
    pendingAttachments,
    removePendingAttachment,
    clearPendingAttachments,
    pendingDocument,
    setPendingDocument,
    reactingToMessage,
    setReactingToMessage,
    searchQuery,
    setSearchQuery,
    searchMatchIndex,
    setSearchMatchIndex,
    isSearchActive,
    setIsSearchActive,
    clearComposerState,
    handleAttachmentSelect } = useConversationComposer({
    conversationId,
    currentUserId: currentUser?.id,
    initialSearchQuery: route.params?.focusQuery,
    initialSearch: route.params?.initialSearch,
    messagesRef,
    show,
    haptic,
    setConversationDraft });

  // ─── Controller hook: AI chat agents (demo-mode service) ───
  // useConversationAgents owns deployed agents, agent picker visibility,
  // agent suggested replies, deploy/remove/suggest handlers, and agent
  // quick replies from connected custom bots.
  const {
    chatAgentPickerVisible,
    setChatAgentPickerVisible,
    deployedChatAgents,
    chatAgentSuggestions,
    handleDeployChatAgent,
    handleSelectChatAgentSuggestion,
    agentQuickReplies } = useConversationAgents({
    conversationId,
    show,
    haptic,
    setInput });

  // The user's device-local choice for chat agents (@thryftverse/ai_prefs).
  // When off (or the master switch is off), every agent entry point is
  // suppressed — the composer agent row, suggestions, and quick replies here,
  // and the action-sheet "Add assistant" item, context-menu "Ask agent" item,
  // and picker in ChatSheets (via showAgents) — so no control leads to a
  // suppressed picker.
  const chatAgentsEnabled = useAIPreferenceEnabled('chatAgents');

  // ─── Controller hook: safety warnings ───
  // useConversationSafety owns composer-level safety detection, danger/
  // caution dismissal state, and per-message dismissed warning IDs.
  const {
    composerDangerWarning,
    composerCautionWarning,
    dismissedWarningIds,
    setDangerWarningDismissed,
    setCautionWarningDismissed,
    dismissMessageWarning } = useConversationSafety({ input });

  // ─── Group composer: @mention suggestions ───
  // A group has more than one reader, so naming the person a message is
  // addressed to is the difference between something someone acts on and
  // something twelve people have to work out. The candidates are this
  // conversation's own participant profiles — never a global search — so a
  // stranger cannot be named into a room they are not in.
  const {
    mentionQuery,
    mentionCandidates,
    memberCount: groupMemberCount,
    handleTextChange: handleComposerText,
    handleSelectionChange,
    handleMentionSelect,
  } = useMentionComposer({
    conversation,
    currentUserId: currentUser?.id,
    value: input,
    onChangeValue: setTypingInput,
    canMentionAll: isGroupManager,
    enabled: isGroup,
    onInsert: () => haptic.selection(),
  });

  const handleComposerSelection = useCallback(
    (event: { nativeEvent: { selection: { start: number; end: number } } }) => {
      handleSelectionChange(event.nativeEvent.selection.start, event.nativeEvent.selection.end);
    },
    [handleSelectionChange],
  );

  // The group's own setting decides whether this member may post. When it says
  // admins only, the composer says so instead of offering a send the room has
  // closed; when the check failed, it says that too and offers the retry.
  const groupSendNotice = !isGroup || canSendMessages
    ? undefined
    : sendPermission === "restricted"
      ? { message: chatT("compose.restrictedNotice") }
      : {
          message: chatT("compose.permissionCheckFailed"),
          actionLabel: chatT("compose.permissionRetry"),
          onAction: retrySendPermissionCheck,
        };

  // Suggested replies are dismissible for the current conversation session.
  // Once dismissed they do not reappear until the conversation changes.
  const [suggestedRepliesDismissed, setSuggestedRepliesDismissed] = useState(false);

  // A group's description says what the room is for, so it belongs at the top
  // of the thread rather than behind the info screen. The reader may put it away
  // for this visit; another group starts with its own.
  const [groupDescriptionDismissed, setGroupDescriptionDismissed] = useState(false);
  useEffect(() => {
    setGroupDescriptionDismissed(false);
  }, [conversationId]);

  // The receiving side of the composer's typing round-trip. `isTyping`
  // feeds the top bar's activity line; the same signal now also renders
  // the in-thread indicator above the composer, where a conversation's
  // activity actually belongs.
  const { isTyping } = useTypingUsers(conversationId);

  // Register this thread as the on-screen conversation so the mounted
  // inbox's realtime handler doesn't flag it unread while the user is
  // reading it (handler ordering between the two subscriptions is not
  // guaranteed — the tracker is the source of truth).
  useEffect(() => {
    if (!conversationId) return;
    setActiveChatConversation(conversationId);
    return () => setActiveChatConversation(null);
  }, [conversationId]);

  // Real-time group identity updates — when an admin changes the group name,
  // avatar, cover, or description, merge it into the local store immediately
  // so the chat header and the info screen stay current without a refetch.
  // The event carries only the fields that changed, so it is merged onto the
  // conversation the app already holds rather than written as a partial row:
  // `upsertConversation` reads `messages` off the object it is given, and an
  // event payload has none.
  const upsertConversation = useStore((state) => state.upsertConversation);
  const reconcileGroupMembershipEvent = useStore(
    (state) => state.reconcileGroupMembershipEvent,
  );
  useChatGroupIdentityEvent(conversationId, (payload) => {
    if (!conversation) return;
    upsertConversation({
      ...conversation,
      id: payload.conversationId,
      title: payload.title ?? conversation.title,
      description: payload.description ?? conversation.description,
      avatar: payload.avatar !== undefined ? (payload.avatar ?? undefined) : conversation.avatar,
      coverPhoto: payload.coverPhoto !== undefined ? (payload.coverPhoto ?? undefined) : conversation.coverPhoto,
    });
  });

  // Group membership is a server fact that changes while the thread is open. A
  // member added from another device has to be nameable in the messages that
  // already arrived; a member who was removed — the reader included — is no
  // longer a participant of the surface they are standing in, so that reader is
  // taken back to the inbox instead of left in a thread they cannot post in.
  useChatGroupMembershipEvent(conversationId, (event) => {
    const removedUserId = event.type === "chat.member.removed"
      ? event.payload.memberUserId
      : event.type === "chat.member.left"
        ? event.payload.actorUserId
        : null;
    reconcileGroupMembershipEvent(event);
    if (removedUserId && removedUserId === currentUser?.id) {
      navigation.reset({ index: 0, routes: [{ name: "MainTabs", params: { screen: "Inbox" } }] });
    }
  });

  const { formatFromFiat } = useFormattedPrice();

  // ─── Controller hook: message list state, sync, send, retry, delete ───
  // useConversationMessages owns the message list, API sync, sending, retry,
  // delete (with undo), offer auto-send, date separators, scroll helpers.
  // ChatScreen retains composer state, selection, safety, agents, and rendering.
  const {
    messages,
    setMessages,
    isSyncing,
    syncError,
    isOffline,
    showScrollToBottom,
    unreadBelowCount,
    recentlyDeleted,
    composerSending,
    listRef,
    scrollToBottom,
    scrollToMessage,
    confirmAgentDraft,
    retryAgentDraft,
    sendMessage: hookSendMessage,
    editMessage: hookEditMessage,
    toggleSaveInChat,
    sendListingShare,
    handleSendVoice,
    handleRetryUpload,
    handleRetrySendMessage,
    handleSendPendingAttachments: hookSendPendingAttachments,
    handleSendPendingDocument: hookSendPendingDocument,
    handleUndoDelete,
    handleBulkDelete: hookBulkDelete,
    handleDeleteMessage,
    confirmation: conversationConfirmation,
    clearConfirmation: clearConversationConfirmation,
    dateSeparatorIndices,
    unreadDividerIndex,
    handleMessageListScroll: hookHandleMessageListScroll,
    isLoadingOlder,
    olderHistoryError,
    retryOlderMessages,
    loadOlderMessages,
    hasMoreOlder,
    canLoadOlderHistory,
    syncMessagesFromApi } = useConversationMessages({
    conversationId,
    routeOfferPayload,
    currentUser,
    hydratedMessages,
    formatFromFiat,
    show,
    haptic,
    onOfferSent: () => {},
    clearComposerState,
    navigation,
    isGroup,
    conversationUnread: conversation?.unread,
    markConversationRead,
    appendConversationMessage,
    replaceConversationMessages });

  const handleScopedVoiceSend = useCallback((draft: Parameters<typeof handleSendVoice>[0]) => {
    if (
      activeComposerScopeRef.current !== composerScope
      || getAuthStoreGeneration() !== composerAuthGeneration
      || (useStore.getState().currentUser?.id ?? undefined) !== currentUser?.id
    ) return;
    handleSendVoice(draft);
  }, [composerAuthGeneration, composerScope, currentUser?.id, handleSendVoice]);

  // One jump owner for pinned and reply references. Loaded messages scroll in
  // place; absent messages open an isolated server-fetched context window.
  const referencedContext = useReferencedMessageContext({
    conversationId,
    currentUserId: currentUser?.id,
    messages,
    scrollToMessage,
  });

  // Who-reacted sheet — group threads only (the chip long-press passes the
  // message id; the sheet resolves the live message from the list so a
  // reaction landing while it is open updates the names, and a deleted
  // message closes it instead of naming a stale set).
  const [reactionsSheetMessageId, setReactionsSheetMessageId] = useState<string | null>(null);
  const reactionsSheetMessage = useMemo(
    () => messages.find((m) => m.id === reactionsSheetMessageId) ?? null,
    [messages, reactionsSheetMessageId],
  );

  // Update composer hydration ref with the latest messages (the ref was
  // created before useConversationComposer so the hook has a stable object;
  // effects inside the hook read .current after render, so this is safe).
  messagesRef.current = messages;

  // Readiness milestones: 'data-ready' when messages exist (hydrated from
  // the store or synced) or the first API sync settles/errors; a ref tracks
  // that a sync actually began because `isSyncing` starts false before the
  // mount sync kicks in. 'interaction-ready' lands with it — composer and
  // list are usable once history is on screen.
  const chatSyncBeganRef = useRef(false);
  useEffect(() => {
    if (isSyncing) chatSyncBeganRef.current = true;
    if (messages.length > 0 || syncError || (chatSyncBeganRef.current && !isSyncing)) {
      reportReady('data-ready');
      reportReady('interaction-ready');
    }
  }, [messages.length, isSyncing, syncError, reportReady]);

  // New-message tracker — only genuinely new messages (added after initial
  // load) get the bubble enter animation (AGENTS.md §16).
  const isNewMessage = useNewMessageTracker(messages, messagesRef, conversationId);

  // ─── Controller hook: commerce (offers, commerce events) ───
  // useConversationCommerce owns accept/decline/counter/expire offer
  // handlers with optimistic updates and API-failure revert.
  const {
    handleAcceptOffer,
    handleDeclineOffer,
    handleCancelOffer,
    handleCounterOffer,
    handleOfferExpired } = useConversationCommerce({
    messages,
    setMessages,
    routeItemId,
    conversationId,
    conversationItemId: conversation?.itemId,
    context: conversation?.context,
    onUpdateContext: (updatedContext) => {
      if (!conversation) return;
      upsertConversation({ ...conversation, context: updatedContext });
    },
    show,
    haptic,
    navigation });

  // ─── Controller hook: message selection ───
  // useMessageSelection owns selection mode, selected IDs, context menu
  // visibility, and enter/exit/toggle selection handlers.
  const {
    selectionMode,
    selectedMessageIds,
    contextMenuVisible,
    setContextMenuVisible,
    selectedMessage,
    setSelectedMessage,
    toggleMessageSelection,
    exitSelectionMode } = useMessageSelection({ selectionMode: false });

  // Adapter: bind composer state to hookSendMessage's (input, replyTo, setInput, setReplyTo) signature.
  // When a message edit is armed the composer commits via the edit API
  // instead of a new send (P2-03).
  // Adapter: commit what the composer staged. The caption and the armed reply are
  // read from composer state at the moment of the tap, exactly as hookSendMessage
  // reads them for a text send, and the staged set is cleared only once the send
  // has been dispatched.
  const commitStagedAttachments = useCallback(() => {
    hookSendPendingAttachments(
      input,
      pendingAttachments,
      () => {
        clearPendingAttachments();
        setInput("");
        setReplyTo(null);
      },
      replyTo?.id,
    );
  }, [hookSendPendingAttachments, input, pendingAttachments, clearPendingAttachments, setInput, setReplyTo, replyTo?.id]);

  const handleSend = useCallback(() => {
    if (isPartnerBlockedRef.current) return;
    // A group that has closed posting to non-admins has no send control on
    // screen; this guards the paths that reach a send without the composer.
    if (!canSendMessages) return;
    notifyStoppedTyping();
    if (editingMessage) {
      hookEditMessage(editingMessage.id, input);
      setInput("");
      setEditingMessage(null);
      return;
    }
    // Media the user staged is part of what they composed. Pressing send commits
    // the staged set, with the typed text as its caption — a send that dispatched
    // only the text would leave the photos sitting in the composer.
    if (pendingAttachments.length) {
      commitStagedAttachments();
      return;
    }
    hookSendMessage(input, replyTo, setInput, setReplyTo);
  }, [hookSendMessage, hookEditMessage, input, replyTo, setInput, setReplyTo, editingMessage, setEditingMessage, notifyStoppedTyping, canSendMessages, pendingAttachments, commitStagedAttachments]);

  // Context-menu Edit action — prefill the composer with the existing text
  // and arm edit mode. Reply context is cleared; a send commits an edit.
  const handleEditMessage = useCallback(
    (msg: typeof selectedMessage) => {
      if (!msg) return;
      setReplyTo(null);
      setEditingMessage(msg);
      setInput(msg.text ?? "");
    },
    [setReplyTo, setEditingMessage, setInput],
  );

  const handleCloseEdit = useCallback(() => {
    setEditingMessage(null);
    setInput("");
  }, [setEditingMessage, setInput]);

  // Adapter: wrap hookHandleMessageListScroll for FlashList's NativeSyntheticEvent type
  const handleMessageListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      hookHandleMessageListScroll(e);
    },
    [hookHandleMessageListScroll],
  );

  // Reset per-session dismissals when the conversation changes.
  useEffect(() => {
    setSuggestedRepliesDismissed(false);
  }, [conversationId]);

  // ─── Controller hook: header data ───
  // useChatHeaderData owns partner resolution, the public profile fetch,
  // seller handle, avatar, top-bar strings, and blocked-partner state.
  const {
    resolvedPartnerId,
    partnerProfile,
    partnerSummary,
    avatarUri,
    topBarTitle,
    topBarSignal,
    topBarInitials,
    isPartnerOnline,
    isPartnerBlocked,
    handleUnblockPartner } = useChatHeaderData({
    conversation,
    isGroup,
    routePartnerUserId: route.params?.partnerUserId,
    currentUser,
    userLookup,
    isTyping });

  // Blocked-partner send guard — the composer renders an explanatory
  // notice instead of an input when blocked, but gate the send path too
  // so a stale callback can never dispatch into a blocked thread. A ref
  // keeps the earlier-defined handleSend callback honest without
  // reordering the hook block.
  const isPartnerBlockedRef = useRef(false);
  isPartnerBlockedRef.current = isPartnerBlocked;

  // Per spec 16: "Do not stack quick replies + agent suggestions." When agent
  // suggestions are active (agent deployed, suggestions available, no input),
  // suppress quick replies so only one suggestion area is visible. The
  // chatAgents preference gates this too: with agents off the suggestions are
  // suppressed upstream, so they must not count as "active" here — otherwise
  // quick replies would be hidden in favour of an empty suggestion area.
  const agentSuggestionsActive =
    chatAgentsEnabled &&
    deployedChatAgents.length > 0 &&
    chatAgentSuggestions.length > 0 &&
    input.trim().length === 0;

  // In-conversation search — match list + scroll-to-match effect.
  const searchMatches = useChatSearchScroll({
    messages,
    searchQuery,
    searchMatchIndex,
    listRef });

  // ─── Search coverage: server query + history warm ───
  // The loaded-history scan above answers instantly but only for the pages
  // on the device. Two server-side mechanisms extend it, and between them
  // they make the "no matches" state truthful instead of false-empty:
  //
  // 1. The conversation search endpoint (debounced) reports matching message
  //    IDs anywhere in the thread — bounded, newest-first. Its coverage is
  //    what the endpoint actually documents: bodies stored as readable text
  //    (bodies encrypted at rest cannot substring-match server-side), so its
  //    empty result is never read as "the whole conversation has no match".
  // 2. The warm pass below pages older history in through the existing
  //    guarded pagination while a search with no loaded matches is active,
  //    or while the endpoint reported matches outside the loaded window.
  //    Once the warm exhausts the history, the loaded scan covers the whole
  //    conversation (decrypted bodies) and "No matches" is a true claim.
  const serverSearch = useConversationServerSearch({
    conversationId,
    isActive: isSearchActive,
    query: searchQuery,
    hasUnloadedHistory: hasMoreOlder });

  // Server matches the loaded window does not hold yet — the warm's targets.
  const offscreenServerMatches = useMemo(() => {
    if (serverSearch.results.length === 0) return [];
    const loadedIds = new Set(messages.map((message) => message.id));
    return serverSearch.results.filter(
      (match) => !loadedIds.has(match.messageId),
    );
  }, [serverSearch.results, messages]);

  // Warm pass — page older history in while the search needs it. Two honest
  // reasons: the loaded scan found nothing and older pages remain (the
  // "no matches" claim requires the whole conversation scanned), or the
  // endpoint reported matches outside the loaded window (they must be
  // loaded to render and jump). Pages load one at a time through the
  // existing cursor-guarded pagination — a scroll-triggered load and this
  // warm share the same in-flight guard, and the FlashList's
  // maintainVisibleContentPosition preserves the reader's place while
  // older pages prepend.
  useEffect(() => {
    if (!isSearchActive) return;
    if (!searchQuery.trim()) return;
    if (!hasMoreOlder || isLoadingOlder || olderHistoryError) return;
    if (!canLoadOlderHistory) return;
    const needsCoverage = searchMatches.length === 0;
    const needsTargets = offscreenServerMatches.length > 0;
    if (!needsCoverage && !needsTargets) return;
    void loadOlderMessages();
  }, [
    isSearchActive,
    searchQuery,
    hasMoreOlder,
    isLoadingOlder,
    olderHistoryError,
    canLoadOlderHistory,
    searchMatches.length,
    offscreenServerMatches.length,
    loadOlderMessages,
  ]);

  // The search label states only what was actually searched — the coverage
  // resolver owns that decision (see useConversationServerSearch):
  //  - matches found → position/count (the fast path, unchanged);
  //  - a failed older-history page (or head sync) blocks the coverage pass →
  //    the label says the search could not complete and offers a retry (the
  //    failure itself is also surfaced by the list header's own retry row);
  //  - older history remains and can be paged (or the endpoint query is in
  //    flight) → "Searching…", never a premature empty;
  //  - otherwise the loaded scan is the whole conversation → "No matches"
  //    is a true claim.
  const trimmedSearchQuery = searchQuery.trim();
  const searchCoverage = resolveConversationSearchCoverage({
    hasMatches: searchMatches.length > 0,
    hasQuery: trimmedSearchQuery.length > 0,
    hasMoreOlder,
    olderHistoryError,
    syncError,
    syncPending: isSyncing,
    canLoadOlderHistory,
    serverSearchPending: serverSearch.status === 'searching',
  });
  const handleSearchCoverageRetry = useCallback(() => {
    // Retry whichever layer is blocking the search: the failed older page
    // first (it gates the warm), then the head sync when no cursor exists
    // yet, and re-issue the endpoint query in the same gesture.
    if (olderHistoryError) {
      void retryOlderMessages();
    } else {
      void syncMessagesFromApi();
    }
    serverSearch.retry();
  }, [olderHistoryError, retryOlderMessages, syncMessagesFromApi, serverSearch.retry]);

  // Adapter: bind selection state to hookBulkDelete's (selectedMessageIds, exitSelectionMode) signature
  const handleBulkDelete = useCallback(() => {
    hookBulkDelete(selectedMessageIds, exitSelectionMode);
  }, [hookBulkDelete, selectedMessageIds]);

  const linkedListing = useMemo(() => {
    const itemId = routeItemId ?? conversation?.itemId;
    if (!itemId) return null;
    return listings.find((l) => l.id === itemId) ?? null;
  }, [routeItemId, conversation?.itemId, listings]);

  const quickReplyRole = linkedListing
    ? linkedListing.sellerId === currentUser?.id
      ? "seller"
      : "buyer"
    : null;

  // "Make an offer" attachment-rail action — buyer-side only, requires a
  // linked listing. Mirrors handleCounterOffer's MakeOffer params so the
  // created offer links back to this conversation.
  const handleMakeOfferFromSheet = useCallback(() => {
    if (!linkedListing) return;
    navigation.navigate("MakeOffer", {
      itemId: linkedListing.id,
      price: linkedListing.price,
      title: linkedListing.title,
      conversationId,
    });
  }, [linkedListing, conversationId, navigation]);

  // "Send private offer" attachment-rail action — the buyer-side MakeOffer
  // entry's sibling, seller-side only: the listing's own seller composes a
  // private offer to the buyer in this thread. Same composer, authorship
  // flipped — targetUserId names the recipient, conversationId links the
  // row to this thread (the in-thread offer card lands here, and the buyer
  // is notified per the authorship-keyed routing matrix). Groups have no
  // single recipient, so the entry exists only in a 1:1 thread with a
  // resolved partner.
  const handleSendPrivateOfferFromSheet = useCallback(() => {
    if (!linkedListing || !resolvedPartnerId) return;
    navigation.navigate("MakeOffer", {
      itemId: linkedListing.id,
      price: linkedListing.price,
      title: linkedListing.title,
      conversationId,
      targetUserId: resolvedPartnerId,
    });
  }, [linkedListing, resolvedPartnerId, conversationId, navigation]);

  // The seller's private-offer entry exists only where it is actionable:
  // this viewer is the linked listing's seller, the thread is 1:1 with a
  // resolved partner, and a listing is linked. Otherwise the handler is not
  // passed at all and the rail row never renders — no dead control.
  const canSendPrivateOffer = quickReplyRole === "seller"
    && !isGroup
    && Boolean(resolvedPartnerId);

  // "Share listing" attachment-rail action — sends the linked listing as a
  // product-share card (`metadata.listingShare`). Any participant may share
  // it — the card is a reference, not an offer.
  const handleShareListingFromSheet = useCallback(() => {
    if (!linkedListing) return;
    sendListingShare({
      id: linkedListing.id,
      title: linkedListing.title ?? chatT("inbox.listingFallback"),
      price: linkedListing.price ?? 0,
      originalPrice: linkedListing.originalPrice ?? null,
      images: linkedListing.images,
      brand: linkedListing.brand ?? null,
      size: linkedListing.size ?? null,
      condition: linkedListing.condition ?? null,
      sellerId: linkedListing.sellerId ?? null,
      sellerUsername: linkedListing.seller?.username ?? null,
      sellerRating: linkedListing.seller?.rating ?? null,
      sellerReviewCount: linkedListing.seller?.reviewCount ?? null,
      isSold: linkedListing.isSold === true,
    });
  }, [linkedListing, sendListingShare, chatT]);

  // Conversation-level safety warning (triggered by conversation state,
  // e.g. off-platform payment requests in messages). This is distinct
  // from the real-time composer typing warnings, which stay in the
  // composer. The conversation-level warning is rendered above the
  // message list as the highest-priority contextual element.
  const conversationSafetyWarning = useMemo(() => {
    if (!conversation) return null;
    return detectChatSafetyWarning(
      conversation,
      currentUser?.id,
      conversation.messages,
    );
  }, [conversation, currentUser?.id]);

  // Contextual-stack resolver — which contextual elements (safety warning,
  // listing transaction strip, agent row, suggested replies) may be visible
  // simultaneously within the message-list height budget.
  const { isContextualSlotVisible } = useChatContextualStack({
    hasSafetyWarning: !!conversationSafetyWarning,
    isGroup,
    hasSoldLinkedListing: !!linkedListing && !!linkedListing.isSold,
    deployedAgentsCount: deployedChatAgents.length,
    agentSuggestionsActive,
    suggestedRepliesDismissed });

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible messages on every parent state change (e.g. input text, agent
  // panel toggle). The row renderer closes over many component-scope values,
  // so the hook keeps a ref to the latest version behind a stable callback
  // reference for FlashList's cell recycling.
  // (Audit §FlashList v2 / LIST_RENDERING_POLICY.md §3.1)
  const { renderMessageItem, messageKeyExtractor } = useChatMessageRenderer({
    messages,
    dateSeparatorIndices,
    unreadDividerIndex,
    conversationId,
    isGroup,
    currentUserId: currentUser?.id,
    selectionMode,
    selectedMessageIds,
    dismissedWarningIds,
    isSearchActive,
    searchQuery,
    formatFromFiat,
    navigation,
    isNewMessage,
    onAcceptOffer: handleAcceptOffer,
    onDeclineOffer: handleDeclineOffer,
    onCancelOffer: handleCancelOffer,
    onCounterOffer: handleCounterOffer,
    onOfferExpired: handleOfferExpired,
    onOpenContextMenu: (msg) => {
      setSelectedMessage(msg);
      setContextMenuVisible(true);
    },
    onToggleMessageSelection: toggleMessageSelection,
    onReactionPress: setReactingToMessage,
    // ChatMessageItem gates this on isGroup — 1:1 threads never offer it.
    onReactionDetails: (msg) => setReactionsSheetMessageId(msg.id),
    onSwipeReply: setReplyTo,
    onReplyPress: (messageId) => { void referencedContext.open(messageId); },
    onConfirmAgentDraft: confirmAgentDraft,
    onRetryAgentDraft: retryAgentDraft,
    onRetryUpload: handleRetryUpload,
    onRetrySendMessage: handleRetrySendMessage,
    onDismissWarning: dismissMessageWarning });

  return (
    <SafeAreaView ref={a11yRef} testID="chat-screen" edges={["bottom"]} style={styles.screenRoot}>
      <View style={styles.screenRoot}>
        <ChatTopBar
          title={topBarTitle}
          signal={topBarSignal}
          avatarUrl={avatarUri}
          initials={topBarInitials}
          avatarSeedId={isGroup ? conversation?.id : resolvedPartnerId ?? undefined}
          variant={isGroup ? "group" : "dm"}
          isVerified={!isGroup && (partnerProfile?.identityVerified === true || partnerSummary?.identityVerified === true)}
          isOnline={isPartnerOnline}
          onBack={() => navigation.goBack()}
          onSearch={() => {
            if (isSearchActive) {
              setIsSearchActive(false);
              setSearchQuery("");
            } else {
              setIsSearchActive(true);
            }
          }}
          onInfo={() => {
            if (!conversation) return;
            navigation.navigate(
              isGroup ? "GroupChatInfo" : "ConversationInfo",
              { conversationId: conversation.id },
            );
          }}
          onTitlePress={() => {
            if (!conversation) return;
            if (isGroup) {
              navigation.navigate("GroupChatInfo", {
                conversationId: conversation.id });
            } else if (resolvedPartnerId) {
              openProfile(navigation, resolvedPartnerId, currentUser?.id);
            } else {
              navigation.navigate("ConversationInfo", {
                conversationId: conversation.id });
            }
          }}
          isSearchActive={isSearchActive}
          searchValue={searchQuery}
          onSearchValueChange={(q: string) => {
            setSearchQuery(q);
            setSearchMatchIndex(0);
          }}
          searchResultLabel={
            searchCoverage === "matches"
              ? `${searchMatchIndex + 1}/${searchMatches.length}`
              : searchCoverage === "failed"
                ? chatT("search.searchFailed")
                : searchCoverage === "pending"
                  ? chatT("search.searching")
                  : searchCoverage === "empty"
                    ? chatT("search.noMatches")
                    : undefined
          }
          // The retry appears only when the search cannot complete — it
          // retries the layer that is blocking (failed older page, head
          // sync, endpoint query), never as standing chrome.
          onSearchRetry={
            searchCoverage === "failed" ? handleSearchCoverageRetry : undefined
          }
          // A query that matched nothing has no previous result and no next one.
          // The two controls are not rendered for it, rather than rendered and
          // doing nothing (§12 — no dead chevrons).
          onPreviousResult={
            searchMatches.length > 0
              ? () => setSearchMatchIndex((i) => Math.max(0, i - 1))
              : undefined
          }
          onNextResult={
            searchMatches.length > 0
              ? () => setSearchMatchIndex((i) => Math.min(searchMatches.length - 1, i + 1))
              : undefined
          }
          onCloseSearch={() => {
            setIsSearchActive(false);
            setSearchQuery("");
          }}
        />

        {/* Contextual stack — resolved by priority + height budget.
            Safety warning is the highest-priority contextual element and
            sits directly below the top bar. It is only shown when the
            conversation state triggers it (never as permanent chrome). */}
        {isContextualSlotVisible("safetyWarning") && conversationSafetyWarning ? (
          <ChatSafetyBanner warning={conversationSafetyWarning} />
        ) : null}

        {isPartnerBlocked ? (
          <ChatBlockedBanner onUnblock={handleUnblockPartner} />
        ) : null}

        {!isGroup && conversation?.context?.listing && (
          <ChatListingContextBar
            context={conversation.context}
            priceDisplay={formatFromFiat(
              conversation.context.listing.price,
              'GBP',
              { displayMode: "fiat" },
            )}
            onPress={() =>
              openProductDetail(navigation, { referenceKind: 'listing', canonicalId: conversation.context!.listing!.id, sourceSurface: 'ChatContextBar' })
            }
            onPressOrder={
              conversation.context?.order
                ? () =>
                    navigation.navigate("OrderDetail", {
                      orderId: conversation.context!.order!.id,
                    })
                : undefined
            }
          />
        )}

        {/* Transaction strip — shows order milestone + deadline + CTA.
            Only rendered when there is an active commerce state (sold
            listing with an order) and the contextual-stack budget
            admits it (priority 2, below the safety warning). */}
        {isContextualSlotVisible("listingTransaction") &&
          !isGroup &&
          linkedListing &&
          linkedListing.isSold && (
          <ChatTransactionStrip listingId={linkedListing.id} />
        )}

        {selectionMode ? (
          <ChatSelectionToolbar
            selectedCount={selectedMessageIds.size}
            onExit={exitSelectionMode}
            onDelete={handleBulkDelete}
          />
        ) : null}

        {/* Group purpose — visible in the thread, dismissible, opens the info
            screen when tapped. A room's description is context for the
            conversation, not a detail filed away in its settings. */}
        {isGroup && conversation?.description && !groupDescriptionDismissed ? (
          <GroupDescriptionBar
            description={conversation.description}
            onDismiss={() => setGroupDescriptionDismissed(true)}
            onPress={() => navigation.navigate("GroupChatInfo", {
              conversationId: conversation.id })}
          />
        ) : null}

        {/* Pinned message bar — above the message list, below the top bar. */}
        {pinnedMessage ? (
          <PinnedMessageBar
            senderLabel={pinnedMessage.senderLabel}
            text={pinnedMessage.text}
            onPress={() => { void referencedContext.open(pinnedMessage.messageId); }}
          />
        ) : null}

        {/* Message list — persistent. Flexes to fill remaining space but
            is never squeezed below ~40% of screen height (audit). */}
        <ChatMessageList
          isSyncing={isSyncing}
          syncError={syncError}
          messages={messages}
          listRef={listRef}
          renderItem={renderMessageItem}
          keyExtractor={messageKeyExtractor}
          chatBackground={chatBackground}
          onScroll={handleMessageListScroll}
          onRetrySync={() => void syncMessagesFromApi()}
          isLoadingOlder={isLoadingOlder}
          olderHistoryError={olderHistoryError}
          onRetryOlder={() => void retryOlderMessages()}
        />

        <ChatComposer
          key={composerScope}
          bottomInset={insets.bottom}
          value={input}
          onChangeText={handleComposerText}
          onSelectionChange={handleComposerSelection}
          aboveInput={
            <>
              {/* In-thread typing indicator — the peer is composing right
                  now. Dots only: the component makes no name claim it
                  cannot verify, and the top bar keeps the named line. */}
              {isTyping ? (
                <View style={styles.typingRow} accessibilityLiveRegion="polite">
                  <TypingIndicator dotColor={colors.textSecondary} />
                </View>
              ) : null}
              {isGroup ? (
                <MentionSuggestionPicker
                  visible={mentionQuery !== null}
                  query={mentionQuery ?? ""}
                  candidates={mentionCandidates}
                  canMentionAll={isGroupManager}
                  memberCount={groupMemberCount}
                  onSelect={handleMentionSelect}
                />
              ) : null}
            </>
          }
          onSend={handleSend}
          onAttachmentPress={() => setAttachmentPickerVisible(true)}
          onCameraPress={() => handleAttachmentSelect("camera")}
          attachments={pendingAttachments.map((attachment) => ({
            uri: attachment.uri,
            type: attachment.mediaType,
          }))}
          onRemoveAttachment={removePendingAttachment}
          onVoiceRecord={handleScopedVoiceSend}
          isVoiceRecording={isVoiceRecording}
          onVoiceRecordingChange={setIsVoiceRecording}
          isSending={composerSending}
          blockedNotice={
            isPartnerBlocked
              ? {
                  message: chatT("blockedNotice.message"),
                  actionLabel: chatT("blockedNotice.actionLabel"),
                  onAction: handleUnblockPartner }
              : groupSendNotice
          }
          dangerWarning={composerDangerWarning?.message}
          cautionWarning={composerCautionWarning?.message}
          onDismissDangerWarning={() => setDangerWarningDismissed(true)}
          onDismissCautionWarning={() => setCautionWarningDismissed(true)}
          quickRepliesSuppressed={agentSuggestionsActive || messages.length > 0}
          agentQuickReplies={chatAgentsEnabled ? agentQuickReplies : []}
          quickReplyRole={quickReplyRole}
          sellerQuickReplies={sellerQuickReplies}
          buyerQuickReplies={buyerQuickReplies}
          onSelectReply={setInput}
          onManageReplies={(role) =>
            navigation.navigate("ManageQuickReplies", { role })}
          replyTo={editingMessage ? null : replyTo}
          onCloseReply={() => setReplyTo(null)}
          editingMessage={editingMessage}
          onCloseEdit={handleCloseEdit}
          reactingToMessage={reactingToMessage}
          onReact={(emoji) => {
            if (reactingToMessage && conversationId) {
              addMessageReaction(
                conversationId,
                reactingToMessage.id,
                emoji,
              );
            }
            setReactingToMessage(null);
          }}
          // Offline truth is NOT missing here — the shared OfflineBanner renders
          // inside the composer's budgeted banner stack (see ChatComposer), next
          // to the outbox semantics it changes, and MessageBubble carries the
          // per-message queued/sending/failed states. ChatScreen adds no second copy.
          isOffline={isOffline}
          recentlyDeletedCount={recentlyDeleted.length}
          onUndoDelete={handleUndoDelete}
          showSuggestedReplies={
            isContextualSlotVisible("suggestedReplies") &&
            agentSuggestionsActive}
          agentSuggestions={chatAgentsEnabled ? chatAgentSuggestions : []}
          onSelectSuggestion={handleSelectChatAgentSuggestion}
          agentName={deployedChatAgents[0]?.name}
          agentAvatar={deployedChatAgents[0]?.avatar}
          onDismissSuggestedReplies={() => {
            haptic.light();
            setSuggestedRepliesDismissed(true);
          }}
          showAgentRow={
            isContextualSlotVisible("agentRow") &&
            deployedChatAgents.length > 0 &&
            chatAgentsEnabled}
          deployedAgents={deployedChatAgents}
          onOpenAgentPicker={() => setChatAgentPickerVisible(true)}
        />

        <ChatSheets
          composerSending={composerSending}
          conversationId={conversationId}
          currentUserId={currentUser?.id}
          attachmentPickerVisible={attachmentPickerVisible}
          onCloseAttachmentPicker={() => setAttachmentPickerVisible(false)}
          onAttachmentSelect={handleAttachmentSelect}
          hasLinkedListing={!!linkedListing}
          isSeller={quickReplyRole === 'seller'}
          onMakeOffer={handleMakeOfferFromSheet}
          onSendPrivateOffer={canSendPrivateOffer ? handleSendPrivateOfferFromSheet : undefined}
          onShareListing={handleShareListingFromSheet}
          pendingDocument={pendingDocument}
          onClosePendingDocument={() => setPendingDocument(null)}
          onSendPendingDocument={(caption) => hookSendPendingDocument(caption, pendingDocument, setPendingDocument)}
          chatAgentPickerVisible={chatAgentPickerVisible}
          onCloseAgentPicker={() => setChatAgentPickerVisible(false)}
          onOpenAgentPicker={() => setChatAgentPickerVisible(true)}
          onDeployAgent={handleDeployChatAgent}
          deployedAgents={deployedChatAgents}
          showAgents={chatAgentsEnabled}
          showScrollToBottom={showScrollToBottom}
          unreadBelowCount={unreadBelowCount}
          onScrollToBottom={scrollToBottom}
          contextMenuVisible={contextMenuVisible}
          onCloseContextMenu={() => setContextMenuVisible(false)}
          selectedMessage={selectedMessage}
          onReplyMessage={setReplyTo}
          onEditMessage={handleEditMessage}
          onReactToMessage={setReactingToMessage}
          onDeleteMessage={handleDeleteMessage}
          onSaveMessage={toggleSaveInChat}
          canPinMessage={canPinMessage}
          pinnedMessageId={pinnedMessage?.messageId}
          onPinMessage={handlePinMessage}
          onRetryUpload={handleRetryUpload}
          onRetrySendMessage={handleRetrySendMessage}
          onPrefillComposer={setInput}
          conversations={conversations}
          confirmation={conversationConfirmation}
          onClearConfirmation={clearConversationConfirmation}
        />
        <ReferencedMessageContextSheet
          context={referencedContext.context}
          currentUserId={currentUser?.id}
          onClose={referencedContext.close}
          onRetry={referencedContext.retry}
        />
        <MessageReactionsSheet
          visible={Boolean(reactionsSheetMessage?.reactions?.length)}
          onClose={() => setReactionsSheetMessageId(null)}
          reactions={reactionsSheetMessage?.reactions ?? []}
          currentUserId={currentUser?.id}
          userLookup={userLookup}
        />
      </View>
    </SafeAreaView>
  );
}
