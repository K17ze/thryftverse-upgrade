/**
 * GroupChatScreen — multi-user group chat surface (group buying,
 * co-own coordination, seller broadcasts).
 *
 * Wave 0 convergence: this screen now uses the SAME controller hooks as
 * ChatScreen — useConversationMessages + useConversationComposer — so group
 * chat inherits clientMessageId reconciliation, durable outbox, reconciling
 * state, delete-with-undo, cursor pagination, offline/foreground resync,
 * realtime event consumption, and server-driven typing indicators.
 *
 * The route params carry { groupId, groupName }. The conversation is looked
 * up from the store by id; if it isn't found the screen renders a truthful
 * error state rather than fabricating one (AGENTS.md §11).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable } from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import type { ChatHeaderSignal } from '../domain/chatHeaderSignal';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useChatPreferences } from '../hooks/useChatPreferences';
import { chatThemeBackground } from '../services/chatPreferencesApi';
import { useStore } from '../store/useStore';
import { track } from '../analytics';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { describeChatActivityLine } from '../utils/chatActivityLine';
import { describeChatSenderName } from '../utils/chatSenderName';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { KeyboardStickyView } from '../platform/keyboard/KeyboardProvider';
import { Space, Control, Radius, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

import { ChatTopBar } from '../components/chat/ChatTopBar';
import { GroupDescriptionBar } from '../components/chat/GroupDescriptionBar';
import { FlagshipState } from '../components/flagship';
import { AppIcon } from '../components/common/AppIcon';
import { MessageBubble } from '../components/chat/MessageBubble';
import { SwipeableMessage } from '../components/SwipeableMessage';
import { ChatComposerBar } from '../components/chat/ChatComposerBar';
import { ChatActionSheet } from '../components/chat/ChatActionSheet';
import { AttachmentReviewSheet } from '../components/chat/AttachmentReviewSheet';
import { DocumentReviewSheet } from '../components/chat/DocumentReviewSheet';
import { Caption, BodyEmphasis } from '../components/ui/Text';
import { TypingIndicator } from '../components/chat/TypingIndicator';
import { SkeletonChatLoader } from '../components/chat/SkeletonChatLoader';
import { MessageContextMenu, type MessageAction } from '../components/chat/MessageContextMenu';
import { ForwardSheet } from '../components/chat/ForwardSheet';
import { MentionSuggestionPicker, type MentionCandidate } from '../components/chat/MentionSuggestionPicker';
import { extractMentionAtCursor } from '../utils/mentionParser';
import { EmojiReactionsBar, type EmojiReaction } from '../components/chat/EmojiReactionsBar';
import { ReplyQuote } from '../components/chat/ReplyQuote';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { ChatReportReasonSheet } from '../components/report/ChatReportReasonSheet';
import type { ChatReportReason } from '../utils/reportLogic';
import * as Clipboard from 'expo-clipboard';
import { fetchGroupSettingsFromApi, pinMessageOnApi, reportConversationOnApi, unpinMessageOnApi } from '../services/chatApi';
import { forwardMessageToConversation, isForwardableMessage } from '../components/chat/forwardMessage';
import {
  useTypingUsers,
  useChatGroupIdentityEvent,
  useChatGroupSettingsEvent,
  useChatGroupMembershipEvent,
  setActiveChatConversation,
} from '../services/realtimeClient';
import {
  useConversationMessages,
  useConversationComposer,
  usePinnedMessage,
  useUnreadDividerAnchor,
  useNewMessageTracker,
  type Message,
  formatDateSeparator,
  formatMessageTime,
  parseMessageDate } from '../hooks/chat';
import { UnreadMessagesDivider } from '../components/chat/ChatMessageItem';
import { PinnedMessageBar } from '../components/chat/PinnedMessageBar';
import { ScrollToBottomFAB } from '../components/chat/ScrollToBottomFAB';
import { OfflineBanner } from '../components/OfflineBanner';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'GroupChat'>;

function toEmojiReactions(
  reactions: { emoji: string; count?: number; reactedByMe?: boolean; userIds: string[] }[] | undefined,
): EmojiReaction[] | undefined {
  if (!reactions || reactions.length === 0) return undefined;
  return reactions.map((r) => ({
    emoji: r.emoji,
    count: r.count ?? r.userIds.length,
    reactedByMe: r.reactedByMe ?? false }));
}

export default function GroupChatScreen({ navigation, route }: Props) {
  const { t } = useAppTranslation('messaging');
  const { groupId, groupName, initialSearch } = route.params ?? {};
  const { colors, isDark } = useAppTheme();
  const chatPreferences = useChatPreferences(groupId);
  const chatBackground = chatThemeBackground(chatPreferences.query.data?.theme, isDark, colors.background);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();

  const [isSearchActive, setIsSearchActive] = useState(Boolean(initialSearch));
  const [searchQuery, setSearchQuery] = useState('');

  const conversations = useStore((state) => state.conversations);
  const currentUser = useStore((state) => state.currentUser);
  const appendConversationMessage = useStore((state) => state.appendConversationMessage);
  const replaceConversationMessages = useStore((state) => state.replaceConversationMessages);
  const markConversationRead = useStore((state) => state.markConversationRead);
  const setConversationDraft = useStore((state) => state.setConversationDraft);
  const addMessageReaction = useStore((state) => state.addMessageReaction);
  const removeMessageReaction = useStore((state) => state.removeMessageReaction);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const reconcileGroupMembershipEvent = useStore((state) => state.reconcileGroupMembershipEvent);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === groupId),
    [conversations, groupId],
  );

  const conversationId = conversation?.id ?? groupId;

  // Register this thread as the on-screen conversation so the mounted
  // inbox's realtime handler doesn't flag it unread while the user is
  // reading it (same contract as ChatScreen).
  useEffect(() => {
    if (!conversationId) return;
    setActiveChatConversation(conversationId);
    return () => setActiveChatConversation(null);
  }, [conversationId]);

  const currentRole = currentUser?.id ? conversation?.memberRoles?.[currentUser.id] : undefined;
  const isGroupManager = Boolean(
    currentUser?.id
    && (conversation?.ownerId === currentUser.id || currentRole === 'owner' || currentRole === 'admin'),
  );

  // Pin — real pin/unpin endpoints; backend permits group admins/owners
  // only, so the context-menu action is gated on role.
  const canPinMessage = currentRole === 'owner' || currentRole === 'admin';
  const { pinnedMessage, refresh: refreshPinnedMessage } = usePinnedMessage(
    conversationId,
    true,
    conversations,
  );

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
          show(isPinned ? 'Message unpinned' : 'Message pinned', 'success');
        })
        .catch(() =>
          show(
            isPinned
              ? 'Failed to unpin message. Please try again.'
              : 'Failed to pin message. Please try again.',
            'error',
          ),
        );
    },
    [conversationId, canPinMessage, pinnedMessage?.messageId, refreshPinnedMessage, show],
  );
  const [sendPermission, setSendPermission] = useState<'loading' | 'allowed' | 'restricted' | 'unavailable'>(
    isGroupManager ? 'allowed' : 'loading',
  );

  useEffect(() => {
    let active = true;
    if (isGroupManager) {
      setSendPermission('allowed');
      return () => {
        active = false;
      };
    }
    setSendPermission('loading');
    fetchGroupSettingsFromApi(conversationId)
      .then((snapshot) => {
        if (!active) return;
        setSendPermission(snapshot.capabilities.canSendMessages ? 'allowed' : 'restricted');
      })
      .catch(() => {
        if (active) setSendPermission('unavailable');
      });
    return () => {
      active = false;
    };
  }, [conversationId, isGroupManager]);

  useChatGroupSettingsEvent(conversationId, (payload) => {
    setSendPermission(
      isGroupManager || payload.settings.sendMessages === 'everyone'
        ? 'allowed'
        : 'restricted',
    );
  });

  useChatGroupMembershipEvent(conversationId, (event) => {
    const removedUserId = event.type === 'chat.member.removed'
      ? event.payload.memberUserId
      : event.type === 'chat.member.left'
        ? event.payload.actorUserId
        : null;
    reconcileGroupMembershipEvent(event);
    if (removedUserId === currentUser?.id) {
      navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'Inbox' } }] });
    }
  });

  // Real-time group identity updates — merge avatar/cover/name changes
  // from other admins into the local store so the header stays current.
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

  // ─── Hydrated messages from store ───────────────────────────────────
  const hydratedMessages = useMemo<Message[]>(() => {
    if (!conversation?.messages.length) return [];
    return conversation.messages.map((entry) => {
      const profile = conversation.participantProfiles?.find((p) => p.id === entry.senderId);
      // A member whose profile the app does not have was labelled 'Member' in every language
      // but English. The name is the record's; only the gap-word comes from the catalogue.
      const senderLabel = describeChatSenderName(t, {
        senderId: entry.senderId,
        currentUserId: currentUser?.id,
        knownLabel: profile?.displayName ?? profile?.username ?? null,
        isSystem: entry.isSystem || entry.type === 'system',
      });
      return { ...entry, senderLabel };
    });
  }, [conversation, currentUser?.id, t]);

  // ─── Controller hook: message list, sync, send, retry, delete ───────
  const {
    messages,
    isSyncing,
    syncError,
    isOffline,
    listRef,
    scheduleScrollToEnd,
    scrollToBottom,
    scrollToMessage,
    showScrollToBottom,
    unreadBelowCount,
    recentlyDeleted,
    composerSending,
    sendMessage: hookSendMessage,
    editMessage: hookEditMessage,
    toggleSaveInChat,
    handleSendVoice,
    handleDeleteMessage,
    handleUndoDelete,
    handleRetryUpload,
    handleRetrySendMessage,
    handleSendPendingAttachment: hookSendPendingAttachment,
    handleSendPendingDocument: hookSendPendingDocument,
    confirmation: conversationConfirmation,
    clearConfirmation: clearConversationConfirmation,
    unreadDividerIndex,
    handleMessageListScroll: hookHandleMessageListScroll,
    syncMessagesFromApi } = useConversationMessages({
    conversationId,
    currentUser,
    hydratedMessages,
    formatFromFiat,
    show,
    haptic,
    onOfferSent: () => {},
    clearComposerState: async () => {},
    navigation,
    isGroup: true,
    conversationUnread: conversation?.unread,
    markConversationRead,
    appendConversationMessage,
    replaceConversationMessages });

  // ─── Controller hook: composer state, typing, reply ─────────────────
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // New-message tracker — only genuinely new messages (added after
  // initial load) get the bubble enter animation (AGENTS.md §16).
  const isNewMessage = useNewMessageTracker(messages, messagesRef, conversationId);

  const {
    input,
    setInput,
    setTypingInput,
    notifyStoppedTyping,
    replyTo,
    setReplyTo,
    editingMessage,
    setEditingMessage,
    reactingToMessage,
    setReactingToMessage,
    attachmentPickerVisible,
    setAttachmentPickerVisible,
    pendingAttachment,
    setPendingAttachment,
    pendingDocument,
    setPendingDocument,
    handleAttachmentSelect } = useConversationComposer({
    conversationId,
    messagesRef,
    show,
    haptic,
    setConversationDraft });

  // ─── Server-driven typing indicator (other participants only) ──────
  // P0.13: Replaces the false self-typing indicator. useTypingUsers
  // subscribes to chat.typing.update events and exposes the set of
  // typing user IDs so we can show named typing ("Alice is typing…")
  // instead of the generic "Someone is typing…".
  const { typingUserIds, isTyping: remoteTyping } = useTypingUsers(groupId);

  // Resolve typing user IDs to display names from participant profiles. An id this record
  // cannot resolve stays unresolved: the line then says someone is typing rather than naming a
  // person the conversation payload does not name (§11 - identity is not fabricated here).
  const typingDisplayNames = useMemo(() => {
    return typingUserIds
      .filter((id) => id !== currentUser?.id)
      .map((id) => {
        const profile = conversation?.participantProfiles?.find((p) => p.id === id);
        return (profile?.displayName ?? profile?.username ?? '').trim();
      })
      .filter((name) => name.length > 0);
  }, [typingUserIds, conversation?.participantProfiles, currentUser?.id]);

  // One reading of what this room is doing right now, worded by the resolver that owns it
  // (utils/chatActivityLine.ts) out of the messaging catalogue. The header line above the
  // thread and the typing row below it are then the same sentence in the same words, in the
  // language the reader is reading - which is what three concatenated strings here were not.
  const activityLine = useMemo(
    () => describeChatActivityLine(
      t,
      remoteTyping
        ? { kind: 'typing', names: typingDisplayNames }
        : { kind: 'members', count: conversation?.participantIds?.length },
    ),
    [conversation?.participantIds, remoteTyping, t, typingDisplayNames],
  );
  const typingLabel = activityLine?.kind === 'typing' ? activityLine.text : null;

  // Voice recording state — owned at screen level so the recorder survives
  // composer re-renders while recording (report 19).
  const [isVoiceRecording, setIsVoiceRecording] = useState(false);

  // ─── Send adapter ───────────────────────────────────────────────────
  const handleSend = useCallback(() => {
    if (sendPermission !== 'allowed') return;
    const trimmed = input.trim();
    if (!trimmed) return;
    if (editingMessage) {
      hookEditMessage(editingMessage.id, trimmed);
      setInput('');
      setEditingMessage(null);
      setMentionQuery(null);
      notifyStoppedTyping();
      return;
    }
    hookSendMessage(trimmed, replyTo, setTypingInput, setReplyTo);
    setMentionQuery(null);
    notifyStoppedTyping();
    if (conversationId) {
      track('message_sent', { conversation_id: conversationId, message_type: 'text' });
    }
  }, [input, hookSendMessage, hookEditMessage, replyTo, setTypingInput, setInput, setReplyTo, editingMessage, setEditingMessage, notifyStoppedTyping, sendPermission, conversationId]);

  // ─── Attachment send adapters ───────────────────────────────────────
  const handleSendPendingAttachment = useCallback(
    (caption: string) => {
      hookSendPendingAttachment(caption, pendingAttachment, setPendingAttachment);
      if (pendingAttachment && conversationId) {
        track('message_sent', { conversation_id: conversationId, message_type: pendingAttachment.mediaType });
      }
    },
    [hookSendPendingAttachment, pendingAttachment, setPendingAttachment, conversationId],
  );

  const handleSendPendingDocument = useCallback(
    () => {
      hookSendPendingDocument(pendingDocument, setPendingDocument);
    },
    [hookSendPendingDocument, pendingDocument, setPendingDocument],
  );

  // ─── Context menu + reactions ───────────────────────────────────────
  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [descriptionDismissed, setDescriptionDismissed] = useState(false);
  const [forwardSheetVisible, setForwardSheetVisible] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);

  // ── Message report reason ──
  // A report carries the reason the reporter chose: the safety pipeline reads
  // severity, legality and SLA from that code, so filing 'other' filed a
  // hate-speech or minor-safety report as a severity-1 terms complaint. The
  // reason sheet is the confirmation.
  const [messageReportTarget, setMessageReportTarget] = useState<Message | null>(null);

  const submitMessageReport = useCallback((reason: ChatReportReason) => {
    const message = messageReportTarget;
    setMessageReportTarget(null);
    if (!message) return;
    const reportKey = `rpt_${conversationId}_${message.id}`;
    reportConversationOnApi(conversationId, reason, undefined, message.id, reportKey)
      .then(() => show(t('messaging:conversation.reportSubmitted'), 'success'))
      .catch(() => show(t('messaging:conversation.reportFailed'), 'error'));
  // t in the dependencies so a reader who changes language sees this result in
  // the language they chose, not the one the report was made in.
  }, [conversationId, messageReportTarget, show, t]);

  // ── @mention suggestion state ──
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const cursorPositionRef = useRef(0);

  // Build mention candidates from participant profiles
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    return (conversation?.participantProfiles ?? [])
      .filter((p) => p.id !== currentUser?.id)
      .map((p) => ({
        id: p.id,
        // A profile with neither a display name nor a username was named 'Member', in English,
        // in a screen the reader chose a different language for.
        displayName: describeChatSenderName(t, {
          senderId: p.id,
          knownLabel: p.displayName ?? p.username ?? null,
        }),
        username: p.username,
        role: conversation?.memberRoles?.[p.id],
      }));
  }, [conversation?.participantProfiles, conversation?.memberRoles, currentUser?.id, t]);

  // Detect @mention being typed
  const handleInputChange = useCallback((text: string) => {
    setTypingInput(text);
    const query = extractMentionAtCursor(text, cursorPositionRef.current);
    setMentionQuery(query);
  }, [setTypingInput]);

  const handleMentionSelect = useCallback((candidate: MentionCandidate | { id: 'all'; displayName: string }) => {
    const handle = candidate.id === 'all' ? 'all' : (candidate as MentionCandidate).username ?? candidate.displayName;
    const currentInput = input;
    const cursor = cursorPositionRef.current;
    const beforeCursor = currentInput.substring(0, cursor);
    const atIdx = beforeCursor.lastIndexOf('@');
    if (atIdx === -1) return;
    const before = currentInput.substring(0, atIdx);
    const after = currentInput.substring(cursor);
    const newText = `${before}@${handle} ${after}`;
    setTypingInput(newText);
    setMentionQuery(null);
    haptic.selection();
  }, [input, setTypingInput, haptic]);

  // Reset dismissed state when switching groups
  useEffect(() => {
    setDescriptionDismissed(false);
  }, [groupId]);

  const handleMessageLongPress = useCallback((msg: Message) => {
    haptic.medium();
    setSelectedMessage(msg);
    setContextMenuVisible(true);
  }, [haptic]);

  // P2-03: mirror the backend edit window — sender's own text messages,
  // not deleted, within 15 minutes of send.
  const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
  const canEditSelectedMessage = Boolean(
    selectedMessage &&
      selectedMessage.sender === 'me' &&
      !selectedMessage.isDeleted &&
      Boolean(selectedMessage.text?.trim()) &&
      selectedMessage.status !== 'failed' &&
      selectedMessage.status !== 'sending' &&
      selectedMessage.status !== 'reconciling' &&
      Date.now() - new Date(selectedMessage.timestamp).getTime() < MESSAGE_EDIT_WINDOW_MS,
  );

  // Save in chat — confirmed, non-system messages may be saved by any
  // participant; in-flight/failed messages have no server row yet. Deleted
  // tombstones stay eligible only while the actor still has a save to
  // retract — the backend permits unsave on tombstones.
  const selectedMessageSavedByMe = Boolean(
    currentUser?.id && selectedMessage?.savedBy?.includes(currentUser.id),
  );
  const canSaveSelectedMessage = Boolean(
    selectedMessage &&
      !selectedMessage.isSystem &&
      selectedMessage.status !== 'sending' &&
      selectedMessage.status !== 'failed' &&
      selectedMessage.status !== 'reconciling' &&
      selectedMessage.status !== 'draft' &&
      (!selectedMessage.isDeleted || selectedMessageSavedByMe),
  );

  // Forward is only honest for payloads we can re-send faithfully —
  // offers, polls, documents and commerce cards have no cross-thread
  // send path, so the context menu must not offer it.
  const canForwardSelectedMessage = isForwardableMessage(selectedMessage);

  const handleContextAction = useCallback((action: MessageAction) => {
    if (!selectedMessage) return;
    switch (action) {
      case 'reply':
        setReplyTo(selectedMessage);
        break;
      case 'edit':
        setReplyTo(null);
        setEditingMessage(selectedMessage);
        setInput(selectedMessage.text ?? '');
        break;
      case 'forward':
        // Forward in group chat — open forward sheet
        setForwardingMessage(selectedMessage);
        setForwardSheetVisible(true);
        break;
      case 'copy':
        Clipboard.setStringAsync(selectedMessage.text ?? '');
        show(t('conversation.copied'), 'success');
        break;
      case 'react':
        setReactingToMessage(selectedMessage);
        break;
      case 'delete':
        handleDeleteMessage(selectedMessage);
        break;
      case 'retry':
        if (selectedMessage.uploadStatus === 'failed') {
          handleRetryUpload(selectedMessage.id);
        } else {
          handleRetrySendMessage(selectedMessage.id);
        }
        break;
      case 'save':
        toggleSaveInChat(selectedMessage);
        break;
      case 'pin':
        handlePinMessage(selectedMessage);
        break;
      case 'report': {
        // Choose the reason first — filing 'other' here hid the harm from the
        // safety pipeline whatever the message said.
        setMessageReportTarget(selectedMessage);
        break;
      }
      default:
        break;
    }
    setContextMenuVisible(false);
  }, [selectedMessage, conversationId, show, t, handleDeleteMessage, toggleSaveInChat, handlePinMessage, handleRetryUpload, handleRetrySendMessage, setReplyTo, setEditingMessage, setInput, setReactingToMessage, setForwardingMessage, setForwardSheetVisible, currentUser?.id]);

  const handleReact = useCallback((emoji: string) => {
    const msg = reactingToMessage;
    if (!msg) return;
    const existing = msg.reactions?.find((r) => r.emoji === emoji);
    if (existing?.reactedByMe) {
      removeMessageReaction(conversationId, msg.id, emoji);
    } else {
      addMessageReaction(conversationId, msg.id, emoji);
    }
    setReactingToMessage(null);
    haptic.light();
  }, [reactingToMessage, conversationId, addMessageReaction, removeMessageReaction, haptic, setReactingToMessage]);

  // ─── Message rendering ──────────────────────────────────────────────
  // "New messages" divider — anchored to the first unread message id so
  // pagination prepends (and the search filter below) never move it.
  const { messageId: firstUnreadMessageId } = useUnreadDividerAnchor(
    conversationId,
    messages,
    unreadDividerIndex,
  );

  const displayMessages = useMemo(() => {
    if (!isSearchActive || !searchQuery.trim()) return messages;
    const q = searchQuery.trim().toLowerCase();
    // Search the full message payload — text/caption, poll question and
    // poll options — so media-with-caption and polls aren't silently
    // invisible to search.
    return messages.filter((m) => {
      const haystacks = [m.text, m.poll?.question, ...(m.poll?.options ?? [])];
      return haystacks.some((h) => (h ?? '').toLowerCase().includes(q));
    });
  }, [messages, isSearchActive, searchQuery]);

  // Date separators must key off the displayed list — when search filters
  // messages, indices into the full `messages` array no longer align with
  // `displayMessages`, so the hook-provided set would render dividers on
  // the wrong rows.
  const displayDateSeparators = useMemo(() => {
    const indices = new Set<number>();
    const dayKey = (d?: string) => {
      if (!d) return '';
      const parsed = parseMessageDate(d);
      if (!parsed) return d;
      return `${parsed.getFullYear()}-${parsed.getMonth()}-${parsed.getDate()}`;
    };
    for (let i = 0; i < displayMessages.length; i++) {
      if (i === 0) {
        indices.add(i);
        continue;
      }
      const prev = dayKey(displayMessages[i - 1]?.date);
      const curr = dayKey(displayMessages[i]?.date);
      if (curr && prev && curr !== prev) {
        indices.add(i);
      }
    }
    return indices;
  }, [displayMessages]);

  const renderMessage: ListRenderItem<Message> = useCallback(
    ({ item, index }) => {
      // Cluster + separator lookups key off `displayMessages` — the array
      // actually rendered — so the search filter can't desync them.
      const prev = displayMessages[index - 1];
      const next = displayMessages[index + 1];
      const isFirstInCluster = !prev || prev.senderId !== item.senderId;
      const isLastInCluster = !next || next.senderId !== item.senderId;
      const isAgent = item.isAgent === true;
      const replyParent = item.replyToMessageId
        ? messages.find((m) => m.id === item.replyToMessageId)
        : undefined;

      const dateSep = displayDateSeparators.has(index)
        ? formatDateSeparator(item.date ?? '')
        : null;
      const time = formatMessageTime(item.date);

      return (
        <View style={styles.messageRow}>
          {dateSep ? (
            <View style={styles.dateSeparator}>
              <View style={[styles.dateSeparatorLine, { backgroundColor: colors.borderSubtle }]} />
              <Caption color={colors.textMuted} style={styles.dateSeparatorText}>{dateSep}</Caption>
              <View style={[styles.dateSeparatorLine, { backgroundColor: colors.borderSubtle }]} />
            </View>
          ) : null}
          {item.id === firstUnreadMessageId ? <UnreadMessagesDivider /> : null}
          {item.isDeleted ? (
            (() => {
              // A save placed before delete-for-everyone can still be
              // retracted — long-press opens a reduced menu (Unsave only)
              // while the actor still has a save row on this tombstone.
              const canUnsaveTombstone = Boolean(
                currentUser?.id && item.savedBy?.includes(currentUser.id),
              );
              const tombstoneBody = (
                <View
                  style={[
                    styles.tombstone,
                    item.sender === 'me' ? styles.tombstoneMe : styles.tombstoneThem,
                  ]}
                  accessibilityLabel={t('messaging:conversation.messageDeleted')}
                >
                  <AppIcon name="close-circle-outline" size="sm" color="textMuted" accessible={false} />
                  <Caption color={colors.textMuted} style={styles.tombstoneText}>
                    {item.sender === 'me'
                      ? t('messaging:conversation.youDeletedMessage')
                      : t('messaging:conversation.messageDeleted')}
                  </Caption>
                </View>
              );
              return canUnsaveTombstone ? (
                // A deleted-message tombstone can be unsaved by tap as well as
                // by long press. The role says this control does something, so
                // the gesture the reader is told about has to be the one that
                // actually does it.
                <Pressable
                  onPress={() => handleMessageLongPress(item)}
                  onLongPress={() => handleMessageLongPress(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Deleted message — open actions"
                  accessibilityHint="Opens actions for this deleted message"
                >
                  {tombstoneBody}
                </Pressable>
              ) : (
                tombstoneBody
              );
            })()
          ) : (
          <SwipeableMessage
            isMe={item.sender === 'me'}
            onReply={() => setReplyTo(item)}
            onActions={() => handleMessageLongPress(item)}
          >
            <MessageBubble
              id={item.id}
              conversationId={conversationId}
              text={item.text ?? ''}
              isMe={item.sender === 'me'}
              senderLabel={item.sender === 'other' ? item.senderLabel : undefined}
              // Timestamps belong to cluster tails only — a stamp on every
              // bubble in a busy group is noise, not information (DM parity).
              timestamp={isLastInCluster ? time : undefined}
              isFirstInCluster={isFirstInCluster}
              isLastInCluster={isLastInCluster}
              showAvatar={item.sender === 'other' && isFirstInCluster}
              isAgent={isAgent}
              agentAvatar={item.agentAvatar}
              reactions={toEmojiReactions(item.reactions)}
              // A held row stays with the person who wrote it — the other
              // members never received it, so the bubble claims no delivery.
              moderationState={item.moderationState}
              replyTo={
                replyParent
                  ? {
                      // The name in a reply preview resolves the same way the name above a
                      // bubble does. It used to fall back to 'Member' - a role the record does
                      // not state, in English, for a reader in any of the other twelve.
                      senderName: describeChatSenderName(t, {
                        knownLabel: replyParent.senderLabel,
                        senderId: replyParent.senderId,
                        sender: replyParent.sender,
                        isSystem: replyParent.type === 'system' || replyParent.isSystem,
                      }),
                      // A deleted parent must not render an empty preview —
                      // show the tombstone label instead (DM parity).
                      text: replyParent.isDeleted
                        ? t('messaging:conversation.messageDeleted')
                        : replyParent.text ?? '' }
                  : null
              }
              onReplyPress={
                item.replyToMessageId
                  ? () => scrollToMessage(item.replyToMessageId!)
                  : undefined
              }
              onLongPress={() => handleMessageLongPress(item)}
              onReactionPress={() => setReactingToMessage(item)}
              mediaUri={item.mediaUri}
              posterUri={item.posterUri}
              mediaType={item.mediaType}
              uploadStatus={item.uploadStatus}
              onMediaPress={
                item.mediaUri
                  ? () => {
                      navigation.navigate('ChatMediaPreview', {
                        mediaUri: item.mediaUri!,
                        mediaType: item.mediaType ?? 'image',
                        senderLabel: item.senderLabel,
                        timestamp: item.date,
                        messageId: item.id });
                    }
                  : undefined
              }
              voiceDurationMs={item.voiceDurationMs}
              voiceWaveform={item.voiceWaveform}
              voiceContainer={item.voiceContainer}
              voiceCodec={item.voiceCodec}
              voiceModerationState={item.voiceModerationState}
              documentUri={item.documentUri}
              documentName={item.documentName}
              documentMimeType={item.documentMimeType}
              isEdited={item.isEdited === true}
              isSaved={item.isSavedInChat === true}
              status={
                item.sender === 'me'
                  ? item.status === 'sending'
                    ? 'sending'
                    : item.status === 'failed'
                      ? 'failed'
                      : item.status === 'reconciling'
                        ? 'reconciling'
                        : item.uploadStatus === 'uploading'
                          ? 'sending'
                          : item.uploadStatus === 'failed'
                            ? 'failed'
                            : 'sent'
                  : isAgent && (item.status === 'sending' || item.status === 'failed')
                    ? item.status
                    : undefined
              }
              // While reconciling, a stale 'sent' readStatus must not
              // override the honest pending glyph (DM parity).
              readStatus={
                item.sender === 'me' && item.status !== 'reconciling'
                  ? item.readStatus
                  : undefined
              }
              readBy={item.readBy}
              isGroup
              currentUserId={currentUser?.id}
              onRetry={
                item.uploadStatus === 'failed'
                  ? () => handleRetryUpload(item.id)
                  : item.status === 'failed' && !isAgent
                    ? () => handleRetrySendMessage(item.id)
                    : undefined
              }
              isNew={isNewMessage(item.id)}
              searchHighlight={isSearchActive && searchQuery.trim() ? searchQuery.trim() : undefined}
            />
          </SwipeableMessage>
          )}
        </View>
      );
    },
    [styles.messageRow, messages, displayMessages, displayDateSeparators, firstUnreadMessageId, handleMessageLongPress, colors, setReactingToMessage, setReplyTo, currentUser?.id, scrollToMessage, handleRetryUpload, handleRetrySendMessage, isNewMessage, isSearchActive, searchQuery, navigation, t],
  );

  const keyExtractor = useCallback((item: Message) => item.id, []);

  // A group header states what a group header can state: who is typing now, or how many
  // people are in the room. There is no single counterparty whose record to show. Both
  // sentences are the ones the activity-line resolver composes from the messaging catalogue,
  // so a group's header says "12 miembros" to a Spanish reader and "12 人のメンバー" to a
  // Japanese one - the same strings the inbox row already uses for the same fact.
  const headerSignal: ChatHeaderSignal | null = activityLine;

  // ─── Loading / error states ─────────────────────────────────────────
  const showLoading = isSyncing && messages.length === 0;
  const showError = syncError && messages.length === 0;

  return (
    <SafeAreaView edges={['bottom']} style={styles.screenRoot}>
      <View style={styles.screenRoot}>
        <ChatTopBar
          title={conversation?.title ?? groupName}
          signal={headerSignal}
          avatarUrl={conversation?.avatar ?? null}
          avatarSeedId={groupId}
          variant="group"
          isSearchActive={isSearchActive}
          searchValue={searchQuery}
          onSearchValueChange={setSearchQuery}
          searchResultLabel={
            isSearchActive && searchQuery.trim()
              ? `${displayMessages.length} found`
              : undefined
          }
          onCloseSearch={() => {
            setIsSearchActive(false);
            setSearchQuery('');
          }}
          onSearch={() => setIsSearchActive(true)}
          onBack={() => navigation.goBack()}
          onInfo={() => navigation.navigate('GroupChatInfo', { conversationId: groupId })}
          onTitlePress={() => navigation.navigate('GroupChatInfo', { conversationId: groupId })}
        />

        {showLoading && <SkeletonChatLoader count={6} />}

        {showError && (
          <FlagshipState
            variant="error"
            title="Conversation unavailable"
            subtitle="This group could not be loaded."
            actionLabel={t('common:buttons.retry')}
            onAction={() => void syncMessagesFromApi()}
          />
        )}

        {!showLoading && !showError && (
          <>
            {conversation?.description && !descriptionDismissed ? (
              <GroupDescriptionBar
                description={conversation.description}
                onDismiss={() => setDescriptionDismissed(true)}
                onPress={() =>
                  navigation.navigate('GroupChatInfo', { conversationId: groupId })
                }
              />
            ) : null}
            {pinnedMessage ? (
              <PinnedMessageBar
                senderLabel={pinnedMessage.senderLabel}
                text={pinnedMessage.text}
                onPress={() => {
                  const idx = displayMessages.findIndex(
                    (m) => m.id === pinnedMessage.messageId,
                  );
                  if (idx >= 0) {
                    listRef.current?.scrollToIndex({ index: idx, animated: true });
                  }
                }}
              />
            ) : null}
            <FlashList
              style={{ backgroundColor: chatBackground }}
              ref={listRef}
              data={displayMessages}
              keyExtractor={keyExtractor}
              renderItem={renderMessage}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              onScroll={hookHandleMessageListScroll}
              onContentSizeChange={scheduleScrollToEnd}
              ListEmptyComponent={
                <View style={styles.centerState}>
                  <AppIcon
                    name={isSearchActive && searchQuery.trim() ? 'search' : 'inbox'}
                    size="hero"
                    color="textMuted"
                    accessible={false}
                  />
                  <BodyEmphasis color={colors.textPrimary} style={styles.stateTitle}>
                    {isSearchActive && searchQuery.trim()
                      ? 'No matching messages'
                      : 'No messages yet'}
                  </BodyEmphasis>
                  <Caption color={colors.textMuted} style={styles.stateCaption}>
                    {isSearchActive && searchQuery.trim()
                      ? `Nothing matches “${searchQuery.trim()}”.`
                      : 'Start the conversation'}
                  </Caption>
                </View>
              }
              // P0.6: Preserve scroll anchor when older messages are
              // prepended via cursor pagination.
              maintainVisibleContentPosition={{
                autoscrollToTopThreshold: 0 }}
            />

            <KeyboardStickyView style={styles.composerWrap}>
              {isOffline ? (
                <OfflineBanner message={t('messaging:conversation.offlineMessage')} />
              ) : null}

              {recentlyDeleted.length > 0 && (
                /* Quiet hairline banner with a discrete Undo action —
                   same grammar as the DM composer, not a loud filled bar. */
                <View style={styles.undoBanner}>
                  <Caption
                    color={colors.textSecondary}
                    accessibilityLiveRegion="polite"
                  >
                    {t('messaging:conversation.messagesDeleted', { count: recentlyDeleted.length })}
                  </Caption>
                  <Pressable
                    onPress={handleUndoDelete}
                    hitSlop={HitSlop.around(IconSize.md)}
                    accessibilityRole="button"
                    accessibilityLabel={t('messaging:conversation.undoMessageDeletion')}
                  >
                    <Text style={styles.undoBannerAction}>{t('messaging:conversation.undo')}</Text>
                  </Pressable>
                </View>
              )}

              {editingMessage ? (
                <ReplyQuote
                  senderName={t('messaging:conversation.editMessage')}
                  text={editingMessage.text ?? ''}
                  onClose={() => {
                    setEditingMessage(null);
                    setInput('');
                  }}
                  style={styles.replyQuote}
                />
              ) : replyTo ? (
                <ReplyQuote
                  senderName={describeChatSenderName(t, {
                    knownLabel: replyTo.senderLabel,
                    senderId: replyTo.senderId,
                    sender: replyTo.sender,
                    isSystem: replyTo.type === 'system' || replyTo.isSystem,
                  })}
                  text={replyTo.text ?? ''}
                  onClose={() => setReplyTo(null)}
                  style={styles.replyQuote}
                />
              ) : null}

              {reactingToMessage ? (
                <EmojiReactionsBar
                  reactions={toEmojiReactions(reactingToMessage.reactions) ?? []}
                  onReact={handleReact}
                  style={styles.reactionsBar}
                />
              ) : null}

              {remoteTyping && typingLabel ? (
                <View style={styles.typingRow}>
                  <TypingIndicator dotColor={colors.textMuted} dotSize={5} />
                  <Caption color={colors.textMuted} style={styles.typingText}>{typingLabel}</Caption>
                </View>
              ) : null}

              {sendPermission !== 'allowed' ? (
                <View style={styles.permissionNotice} accessibilityRole="text">
                  <AppIcon
                    name={sendPermission === 'restricted' ? 'lock' : 'cloud-offline-outline'}
                    size="sm"
                    color="textMuted"
                    accessible={false}
                  />
                  <Caption color={colors.textMuted} style={styles.permissionNoticeText}>
                    {sendPermission === 'loading'
                      ? 'Checking group permissions…'
                      : sendPermission === 'restricted'
                        ? 'Only admins can send messages in this group.'
                        : 'Messaging permissions are unavailable. Try reopening the group.'}
                  </Caption>
                </View>
              ) : null}

              <MentionSuggestionPicker
                visible={mentionQuery !== null}
                query={mentionQuery ?? ''}
                candidates={mentionCandidates}
                canMentionAll={isGroupManager}
                memberCount={conversation?.participantIds?.length ?? 0}
                onSelect={handleMentionSelect}
              />

              <ChatComposerBar
                value={input}
                onChangeText={handleInputChange}
                onSelectionChange={(e) => {
                  cursorPositionRef.current = e.nativeEvent.selection.end;
                }}
                onSend={handleSend}
                onAttachmentPress={() => setAttachmentPickerVisible(true)}
                onCameraPress={() => handleAttachmentSelect("camera")}
                onVoiceRecord={handleSendVoice}
                isVoiceRecording={isVoiceRecording}
                onVoiceRecordingChange={setIsVoiceRecording}
                placeholder="Message the group…"
                isSending={composerSending}
                disabled={sendPermission !== 'allowed'}
              />
            </KeyboardStickyView>

            {/* Jump-to-latest — same grammar as DM: absolute FAB with
                unread-below count, only while scrolled away from bottom. */}
            <ScrollToBottomFAB
              visible={showScrollToBottom}
              unreadCount={unreadBelowCount}
              onPress={scrollToBottom}
            />
          </>
        )}

        <ChatActionSheet
          visible={attachmentPickerVisible && !composerSending}
          onClose={() => setAttachmentPickerVisible(false)}
          hideDocument
          onSelect={(action) => {
            if (action === "gallery" || action === "camera") {
              handleAttachmentSelect(action);
            }
          }}
        />

        {pendingAttachment && !composerSending && (
          <AttachmentReviewSheet
            visible={!!pendingAttachment}
            uri={pendingAttachment.uri}
            mediaType={pendingAttachment.mediaType}
            onClose={() => setPendingAttachment(null)}
            onSend={handleSendPendingAttachment}
          />
        )}

        {pendingDocument && !composerSending && (
          <DocumentReviewSheet
            visible={!!pendingDocument}
            fileName={pendingDocument.name}
            mimeType={pendingDocument.mimeType}
            onClose={() => setPendingDocument(null)}
            onSend={handleSendPendingDocument}
          />
        )}

        <MessageContextMenu
          visible={contextMenuVisible}
          onClose={() => setContextMenuVisible(false)}
          onAction={handleContextAction}
          messageText={selectedMessage?.text}
          isOwnMessage={selectedMessage?.sender === 'me'}
          isFailed={
            selectedMessage?.status === 'failed' ||
            selectedMessage?.uploadStatus === 'failed'
          }
          canEdit={canEditSelectedMessage}
          canSave={canSaveSelectedMessage}
          isSaved={selectedMessageSavedByMe}
          isDeleted={selectedMessage?.isDeleted === true}
          canForward={canForwardSelectedMessage}
          canPin={canPinMessage}
          isPinned={Boolean(
            selectedMessage && pinnedMessage?.messageId === selectedMessage.id,
          )}
        />

        <ChatReportReasonSheet
          visible={messageReportTarget !== null}
          title={t('report:header.reportMessage')}
          onChoose={submitMessageReport}
          onDismiss={() => setMessageReportTarget(null)}
        />

        <ForwardSheet
          visible={forwardSheetVisible}
          conversations={conversations.filter((c) => c.id !== conversationId)}
          currentConversationId={conversationId}
          onForward={(targetConversationId) => {
            const msg = forwardingMessage;
            setForwardSheetVisible(false);
            setForwardingMessage(null);
            if (!msg) return;
            // Defence in depth: never claim success for a payload we
            // can't deliver — media/voice/listing/text are preserved,
            // everything else is refused outright.
            if (!isForwardableMessage(msg)) {
              show("This message can't be forwarded", 'error');
              return;
            }
            forwardMessageToConversation(targetConversationId, msg, currentUser?.id)
              .then(() => show('Message forwarded', 'success'))
              .catch(() => show('Failed to forward message', 'error'));
          }}
          onClose={() => {
            setForwardSheetVisible(false);
            setForwardingMessage(null);
          }}
        />

        <ConfirmationSheet
          visible={!!conversationConfirmation}
          onDismiss={clearConversationConfirmation}
          title={conversationConfirmation?.title ?? ''}
          message={conversationConfirmation?.message}
          confirmLabel={conversationConfirmation?.confirmLabel}
          cancelLabel={conversationConfirmation?.cancelLabel}
          onConfirm={() => {
            const req = conversationConfirmation;
            clearConversationConfirmation();
            if (req) void req.onConfirm();
          }}
          onCancel={
            conversationConfirmation?.onCancel
              ? () => {
                  const req = conversationConfirmation;
                  clearConversationConfirmation();
                  if (req?.onCancel) void req.onCancel();
                }
              : undefined
          }
          variant={conversationConfirmation?.variant ?? 'danger'}
        />
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screenRoot: {
      flex: 1,
      backgroundColor: colors.background },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.xl,
      paddingBottom: Space.xl },
    stateTitle: {
      textAlign: 'center' },
    stateCaption: {
      textAlign: 'center' },
    listContent: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      flexGrow: 1 },
    messageRow: {
      marginVertical: Space.xxs },
    dateSeparator: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm },
    dateSeparatorLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth },
    dateSeparatorText: {
      textAlign: 'center' },
    tombstone: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      maxWidth: '78%',
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm - 1,
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt },
    tombstoneMe: {
      alignSelf: 'flex-end' },
    tombstoneThem: {
      alignSelf: 'flex-start' },
    tombstoneText: {
      fontStyle: 'italic' },
    composerWrap: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    undoBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceAlt,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm - 1 },
    undoBannerAction: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand },
    replyQuote: {
      marginHorizontal: Space.md,
      marginTop: Space.sm },
    reactionsBar: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    typingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs },
    typingText: {},
    permissionNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    permissionNoticeText: {
      flex: 1 },
  });
