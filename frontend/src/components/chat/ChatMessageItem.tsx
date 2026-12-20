import React, { useMemo, useState } from "react";
import { HitSlop, LetterSpacing } from '../../theme/designTokens';
import {
  View,
  Text,
  StyleSheet } from "react-native";
import { AnimatedPressable } from "../AnimatedPressable";
import { AppIcon } from "../common/AppIcon";
import { useAppTheme } from "../../theme/ThemeContext";
import { useHaptic } from "../../hooks/useHaptic";
import { Space, Radius, Control, Stroke } from "../../theme/designTokens";
import { TypographyV2 } from "../../theme/typography.v2";
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeChatSenderName } from '../../utils/chatSenderName';
import {
  isFirstInCluster as isFirstInClusterHelper,
  isLastInCluster as isLastInClusterHelper } from "../../utils/messageGrouping";
import { MessageBubble } from "./MessageBubble";
import { LinkPreviewCard, extractFirstUrl } from "./LinkPreviewCard";
import { ScamWarningCard } from "./ScamWarningCard";
import { PollMessageBubble } from "./PollMessageBubble";
import { SwipeableMessage } from "../SwipeableMessage";
import {
  ChatCommerceCard,
  isChatCommerceCardMessage,
  type ChatFormatPrice } from "./ChatCommerceCard";
import {
  voteInPollOnApi,
  unvoteInPollOnApi } from "../../services/chatApi";
import { useStore } from "../../store/useStore";
import { MutedMessageCollapse } from "./MutedMessageCollapse";
import { messageHitsMutedWords } from "../../utils/mutedWords";
import {
  type Message,
  formatDateSeparator,
  formatMessageTime } from "../../hooks/chat";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../../navigation/types";
import { IconSize } from '../../theme/iconTokens';

/**
 * The row navigates to media, item and order surfaces. Those destinations are
 * fixed by the message, not by whichever conversation screen hosts the row, so
 * the type names the stack and not a route — a direct-message screen and a
 * group screen pass the same thing here.
 */
export type ChatMessageItemNavigation =
  NativeStackNavigationProp<RootStackParamList>;

export interface ChatMessageItemProps {
  message: Message;
  index: number;
  messages: Message[];
  dateSeparatorIndices: Set<number>;
  unreadDividerIndex: number;
  conversationId: string;
  isGroup: boolean;
  currentUserId?: string;
  selectionMode: boolean;
  selectedMessageIds: Set<string>;
  dismissedWarningIds: Set<string>;
  isSearchActive: boolean;
  searchQuery: string;
  formatFromFiat: ChatFormatPrice;
  navigation: ChatMessageItemNavigation;
  isNewMessage: (id: string) => boolean;
  onAcceptOffer: (msgId: string) => void;
  onDeclineOffer: (msgId: string) => void;
  /** Buyer exit on a seller-authored offer (decline is seller-only). */
  onCancelOffer: (msgId: string) => void;
  onCounterOffer: (
    msgId: string,
    offerPrice?: number,
    originalPrice?: number,
  ) => void;
  onOfferExpired: (msgId: string) => void;
  /** Long-press outside selection mode — opens the message context menu. */
  onOpenContextMenu: (msg: Message) => void;
  onToggleMessageSelection: (msgId: string) => void;
  onReactionPress: (msg: Message) => void;
  /** Group threads: open the who-reacted names sheet for this message's
   *  reaction chips. Optional — 1:1 hosts never pass it. */
  onReactionDetails?: (msg: Message) => void;
  onSwipeReply: (msg: Message) => void;
  /** Scroll to a message by id (reply-quote tap). */
  onReplyPress: (msgId: string) => void;
  onConfirmAgentDraft: (msgId: string) => void;
  onRetryAgentDraft: (msgId: string) => void;
  onRetryUpload: (msgId: string) => void;
  onRetrySendMessage: (msgId: string) => void;
  onDismissWarning: (msgId: string) => void;
}

export function ChatMessageItem({
  message: msg,
  index,
  messages,
  dateSeparatorIndices,
  unreadDividerIndex,
  conversationId,
  isGroup,
  currentUserId,
  selectionMode,
  selectedMessageIds,
  dismissedWarningIds,
  isSearchActive,
  searchQuery,
  formatFromFiat,
  navigation,
  isNewMessage,
  onAcceptOffer,
  onDeclineOffer,
  onCancelOffer,
  onCounterOffer,
  onOfferExpired,
  onOpenContextMenu,
  onToggleMessageSelection,
  onReactionPress,
  onReactionDetails,
  onSwipeReply,
  onReplyPress,
  onConfirmAgentDraft,
  onRetryAgentDraft,
  onRetryUpload,
  onRetrySendMessage,
  onDismissWarning }: ChatMessageItemProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  // The row reads its own copy from the messaging catalogue, the same way the bubble it renders
  // and the divider above it do (src/components/chat/MessageBubble.tsx, the UnreadMessagesDivider
  // below). It used to reach the flat table in src/i18n/index.ts, which is English for every
  // language but three.
  const { t } = useAppTranslation('messaging');

  // Chat-card display preferences (Chat Settings → Marketplace). These are
  // the viewer's own per-account preferences (users.offers_in_chat_enabled /
  // order_updates_in_chat_enabled, hydrated via hydrateChatPrivacy) — the
  // emitters always write the card row for both parties; this gate decides
  // what THIS viewer sees. Off → the message still renders as its plain
  // deterministic body row ("Offer: £50", "Order shipped"): nothing is
  // deleted, history stays intact, and toggling back restores the card.
  // Accept/decline/counter remain fully available on the Offers screen.
  const offersInChat = useStore((s) => s.offersInChatEnabled);
  const orderUpdatesInChat = useStore((s) => s.orderUpdatesInChatEnabled);

  // Receiver-side muted words (wave 98). The viewer's own server-persisted
  // list; a hit on an incoming TEXT message collapses the bubble behind a
  // tap-to-show row. The reveal is session-local state on this row —
  // nothing persists, nothing about the stored message changes.
  const mutedWords = useStore((s) => s.mutedWords);
  const [mutedRevealed, setMutedRevealed] = useState(false);

  const handleLongPress = (m: Message) => {
    if (selectionMode) {
      onToggleMessageSelection(m.id);

      return;
    }

    onOpenContextMenu(m);

    haptic.medium();
  };

  const styles = useMemo(() => StyleSheet.create({
    dateWrap: {
      alignItems: "center",
      marginVertical: Space.md,
      paddingVertical: 0,
      paddingHorizontal: 0,
      alignSelf: "center" },

    dateText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase' },

    msgRow: {
      flexDirection: "column",
      width: "100%",
      gap: Space.xs,
      paddingHorizontal: 0 },

    msgRowRight: {
      alignItems: "stretch" },

    linkPreviewWrap: {
      maxWidth: "78%",
      alignSelf: "flex-start",
      marginTop: Space.sm },

    linkPreviewWrapRight: {
      alignSelf: "flex-end" },

    selectionRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: Space.sm },

    selectionRowRight: {
      flexDirection: "row-reverse" },

    checkbox: {
      width: Control.icon,
      height: Control.icon,
      borderRadius: Radius.sm,
      borderWidth: Stroke.emphasis,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
      marginHorizontal: Space.sm },

    checkboxActive: {
      backgroundColor: colors.brand,
      borderColor: colors.brand },

    tombstone: {
      flexDirection: "row",
      alignItems: "center",
      gap: Space.xs,
      maxWidth: "78%",
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm - 1,
      borderRadius: Radius.chat,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt },

    tombstoneMe: {
      alignSelf: "flex-end",
      // Capsule with the tail on the sender's side, matching MessageBubble.
      borderBottomRightRadius: Radius.sm },

    tombstoneThem: {
      alignSelf: "flex-start",
      borderBottomLeftRadius: Radius.sm },

    tombstoneText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontStyle: "italic" } }), [colors]);

  const prevMsg = messages[index - 1];
  const nextMsg = messages[index + 1];

  const clusterFirst = isFirstInClusterHelper(
    { sender: msg.sender ?? 'other', type: msg.type ?? 'text', date: msg.date },
    prevMsg
      ? { sender: prevMsg.sender ?? 'other', type: prevMsg.type ?? 'text', date: prevMsg.date }
      : undefined,
  );

  const clusterLast = isLastInClusterHelper(
    { sender: msg.sender ?? 'other', type: msg.type ?? 'text', date: msg.date },
    nextMsg
      ? { sender: nextMsg.sender ?? 'other', type: nextMsg.type ?? 'text', date: nextMsg.date }
      : undefined,
  );

  const isFirstInCluster = clusterFirst;
  const isLastInCluster = clusterLast;

  // Spacing tiers — 8pt within clusters, 12pt between clusters (AGENTS.md §4)
  let spacingTop: number = Space.smMd;
  if (!prevMsg) spacingTop = Space.md;
  else if (prevMsg.sender === msg.sender) spacingTop = Space.sm;
  else spacingTop = Space.smMd;

  // Cluster rhythm: tight bottom inside cluster, normal at cluster end
  let marginBottom: number = Space.sm;
  if (isLastInCluster) marginBottom = Space.smMd;

  const showDateSeparator = dateSeparatorIndices.has(index);
  const dateLabel = msg.date ? formatDateSeparator(msg.date) : null;

  // Date separator — quiet centered type, no container. A day boundary is a
  // timestamp, not a status: a filled, stroked chip here draws a bordered
  // surface into the middle of the thread that the thread's own messages have
  // no reason to compete with (AGENTS.md §4 — visible containment must have
  // meaning; separators are hairlines or nothing). The references render the
  // day as plain muted text for the same reason.
  const dateSeparator =
    showDateSeparator && dateLabel ? (
      <View style={styles.dateWrap} accessibilityRole="header">
        <Text style={styles.dateText}>{dateLabel}</Text>
      </View>
    ) : null;

  // Unread divider — "New messages" banner above the first unread
  // incoming message. The index is resolved upstream from a snapshotted
  // message id (useUnreadDividerAnchor), so cursor-pagination prepends
  // keep it anchored to the same message. Index 0 is a valid anchor: a
  // fully-unread conversation still shows the banner at the top.
  const showUnreadDivider = unreadDividerIndex === index && index >= 0;
  const unreadDivider = showUnreadDivider ? <UnreadMessagesDivider /> : null;

  // Both separators may land on the same index (a day boundary that is
  // also the read boundary) — the date pill labels the section, the
  // unread banner hugs the first unread message.
  const separatorBlock =
    dateSeparator || unreadDivider ? (
      <>
        {dateSeparator}
        {unreadDivider}
      </>
    ) : null;

  const isMe = msg.sender === "me";

  // Deleted-for-everyone messages keep a legible tombstone — the row must
  // not silently vanish, and special-type branches (commerce cards, media)
  // must not keep rendering actions for deleted payloads. A save placed
  // before the delete can still be retracted: while the actor has a save
  // row on this tombstone, long-press opens a reduced menu (Unsave only).
  if (msg.isDeleted) {
    const canUnsaveTombstone = Boolean(
      currentUserId && msg.savedBy?.includes(currentUserId),
    );
    const tombstoneBody = (
      <View
        style={[
          styles.tombstone,
          isMe ? styles.tombstoneMe : styles.tombstoneThem,
          { marginTop: spacingTop, marginBottom },
        ]}
        accessibilityLabel={t('messaging:conversation.messageDeleted')}
      >
        <AppIcon name="closeCircle" size="xs" color="textMuted" decorative />
        <Text style={styles.tombstoneText}>
          {isMe
            ? t('messaging:conversation.youDeletedMessage')
            : t('messaging:conversation.messageDeleted')}
        </Text>
      </View>
    );
    const tombstone = canUnsaveTombstone ? (
      <AnimatedPressable
        key={msg.id}
        onLongPress={() => handleLongPress(msg)}
        disableAnimation
        accessibilityLabel={t('messaging:conversation.messageDeleted')}
      >
        {tombstoneBody}
      </AnimatedPressable>
    ) : (
      <View key={msg.id}>{tombstoneBody}</View>
    );
    return separatorBlock ? (
      <View key={msg.id + "_group"}>
        {separatorBlock}
        {tombstone}
      </View>
    ) : (
      tombstone
    );
  }

  if (isChatCommerceCardMessage(msg)) {
    // Preference enforcement for the two card kinds the Chat Settings →
    // Marketplace toggles promise to control ("Show offer cards inside
    // transaction conversations", "Display shipping and delivery status
    // cards"). The prefs are the viewer's own server-persisted account
    // values (users.offers_in_chat_enabled / order_updates_in_chat_enabled,
    // hydrated by hydrateChatPrivacy). The emitters write the card row for
    // both parties; this gate decides what THIS viewer sees.
    //
    // Off → fall through to the plain bubble path below: the row's text
    // carries the deterministic body the emitter stored ("Offer: £50",
    // "Order shipped"), so the message stays in the thread — nothing is
    // deleted, the counterparty is unaffected, and toggling the preference
    // back restores the card immediately. Accept/decline/counter and
    // receipt confirmation remain fully available on the Offers screen and
    // Order detail. Every other card kind (listing share, purchase status,
    // trusted system rows) has no toggle and always renders.
    const cardPrefEnabled =
      msg.type === "offer" || msg.type === "offer_declined"
        ? offersInChat
        : msg.type === "commerce_state"
          ? orderUpdatesInChat
          : true;
    if (cardPrefEnabled) {
      const content = (
        <ChatCommerceCard
          key={msg.id}
          message={msg}
          spacingTop={spacingTop}
          marginBottom={marginBottom}
          isGroup={isGroup}
          formatFromFiat={formatFromFiat}
          navigation={navigation}
          onAcceptOffer={onAcceptOffer}
          onDeclineOffer={onDeclineOffer}
          onCancelOffer={onCancelOffer}
          onCounterOffer={onCounterOffer}
          onOfferExpired={onOfferExpired}
        />
      );
      return separatorBlock ? (
        <View key={msg.id + "_group"}>
          {separatorBlock}
          {content}
        </View>
      ) : (
        content
      );
    }
    // Gated off. A card without body text has nothing to degrade to —
    // return the same null the plain path's no-content check would
    // produce rather than an empty card.
    if (!msg.text) {
      return separatorBlock ? (
        <View key={msg.id + "_group"}>
          {separatorBlock}
        </View>
      ) : null;
    }
    // Otherwise fall through to the plain bubble path below — the body
    // text is the deterministic line the emitter stored.
  }

  const isMedia = msg.type === "media" && msg.mediaUri;
  const isVoice = msg.type === "voice" && msg.voiceUri;
  const isPoll = Boolean(msg.poll);
  const isDocument = msg.type === "document" && Boolean(msg.documentUri ?? msg.mediaUri);
  if (!msg.text && !isMedia && !isVoice && !isPoll && !isDocument) return null;

  // Wave 98 — receiver-side muted-word fold. An incoming TEXT message that
  // hits one of the viewer's muted words renders as the tombstone-grammar
  // collapse row instead of the bubble: content hidden behind an honest
  // reveal, sender's existence untouched, stored message untouched. Scoped
  // to pure text — hiding half of a media bubble (caption hidden, photo
  // shown) is worse grammar than not folding it, and the sender's own
  // messages are never the viewer's to mute.
  const isPlainText =
    Boolean(msg.text) && !isMedia && !isVoice && !isPoll && !isDocument;
  if (
    isPlainText &&
    !isMe &&
    !mutedRevealed &&
    messageHitsMutedWords(msg.text, mutedWords)
  ) {
    const collapsed = (
      <MutedMessageCollapse
        key={msg.id}
        spacingTop={spacingTop}
        marginBottom={marginBottom}
        onReveal={() => setMutedRevealed(true)}
      />
    );
    return separatorBlock ? (
      <View key={msg.id + "_group"}>
        {separatorBlock}
        {collapsed}
      </View>
    ) : (
      collapsed
    );
  }

  // A poll-only message has no bubble chrome — the poll card IS the
  // content. Rendering MessageBubble would draw an empty pill above it.
  const hasBubbleContent = Boolean(msg.text) || isMedia || isVoice || isDocument;

  const bubble = (
    <View style={[styles.selectionRow, isMe && styles.selectionRowRight]}>
      {selectionMode ? (
        <AnimatedPressable
          style={[
            styles.checkbox,
            selectedMessageIds.has(msg.id) && styles.checkboxActive,
          ]}
          onPress={() => onToggleMessageSelection(msg.id)}
          activeOpacity={0.7}
          hapticFeedback="light"
          hitSlop={HitSlop.around(IconSize.xs)}
          accessibilityRole="button"
          accessibilityLabel={
            selectedMessageIds.has(msg.id)
              ? t('conversation.deselectMessage')
              : t('conversation.selectMessage')
          }
          accessibilityState={{ selected: selectedMessageIds.has(msg.id) }}
        >
          {selectedMessageIds.has(msg.id) ? (
            <AppIcon concept="check" size="xs" color="textInverse" decorative />
          ) : null}
        </AnimatedPressable>
      ) : null}
      <View
        key={msg.id}
        style={[
          styles.msgRow,
          isMe && styles.msgRowRight,
          { marginTop: spacingTop, marginBottom },
        ]}
      >
        {hasBubbleContent ? (
        <MessageBubble
          id={msg.id}
          conversationId={conversationId ?? ''}
          text={msg.text ?? ""}
          isMe={isMe}
          senderLabel={isGroup && !isMe ? msg.senderLabel : undefined}
          timestamp={isLastInCluster ? formatMessageTime(msg.date) : undefined}
          isAgent={msg.isAgent}
          agentAvatar={msg.agentAvatar}
          isDraft={msg.isAgent && msg.status === "draft"}
          onConfirmDraft={
            msg.isAgent && msg.status === "draft"
              ? () => onConfirmAgentDraft(msg.id)
              : undefined
          }
          onRetryDraft={
            msg.isAgent && msg.status === "failed"
              ? () => onRetryAgentDraft(msg.id)
              : undefined
          }
          status={
            isMe
              ? msg.status === "sending"
                ? "sending"
                : msg.status === "failed"
                  ? "failed"
                  : msg.status === "queued"
                    ? "queued"
                    : msg.status === "reconciling"
                      ? "reconciling"
                      : msg.uploadStatus === "uploading"
                        ? "sending"
                        : msg.uploadStatus === "failed"
                          ? "failed"
                          : "sent"
              : msg.isAgent && (msg.status === "sending" || msg.status === "failed")
                ? msg.status
                : undefined
          }
          // While the send is pending — reconciling or queued — a stale
          // 'sent' readStatus must not override the honest pending glyph:
          // the server has not confirmed the row.
          readStatus={
            isMe && msg.status !== "reconciling" && msg.status !== "queued"
              ? msg.readStatus
              : undefined
          }
          readBy={msg.readBy}
          moderationState={msg.moderationState}
          isEdited={msg.isEdited === true}
          isSaved={msg.isSavedInChat === true}
          isGroup={isGroup}
          currentUserId={currentUserId}
          onLongPress={() => handleLongPress(msg)}
          onReactionPress={() => onReactionPress(msg)}
          onMediaPress={
            msg.mediaUri
              ? () => {
                  const uri = msg.mediaUri!;
                  navigation.navigate("ChatMediaPreview", {
                    mediaUri: uri,
                    mediaType: msg.mediaType ?? "image",
                    senderLabel: msg.senderLabel,
                    timestamp: msg.date,
                    messageId: msg.id });
                }
              : undefined
          }
          replyTo={
            msg.replyToMessageId
              ? (() => {
                  const parent = messages.find(
                    (m) => m.id === msg.replyToMessageId,
                  );
                  return parent
                    ? {
                        // The name in a reply preview is the same claim as the name above a
                        // bubble, so it resolves the same way: a name the record holds, or the
                        // reader's own word for who is speaking.
                        senderName: describeChatSenderName(t, {
                          knownLabel: parent.senderLabel,
                          senderId: parent.senderId,
                          sender: parent.sender,
                          currentUserId,
                          isSystem: parent.type === "system" || parent.isSystem,
                        }),
                        // A deleted parent must not render an empty preview —
                        // show the tombstone label instead. A parent that hits
                        // a muted word must not leak its content through the
                        // quote either — the fold covers every place the text
                        // renders for this viewer.
                        text: parent.isDeleted
                          ? t('messaging:conversation.messageDeleted')
                          : messageHitsMutedWords(parent.text, mutedWords)
                            ? t('mutedWords.messageHidden')
                            : parent.text ?? "" }
                    // Keep a truthful, tappable quote when the original is
                    // outside this page. These navigation labels do not
                    // claim the missing message's sender or contents.
                    : {
                        senderName: t('messaging:conversation.message'),
                        text: t('messaging:conversation.contextTitle'),
                      };
                })()
              : null
          }
          onReplyPress={
            msg.replyToMessageId
              ? () => onReplyPress(msg.replyToMessageId!)
              : undefined
          }
          reactions={msg.reactions?.map(r => ({
            emoji: r.emoji,
            // userIds ride through to the bubble: the who-reacted sheet
            // names the reactor set, and dropping them here is what made
            // the plumbed-through data unusable at the render boundary.
            userIds: r.userIds,
            count: r.count ?? r.userIds.length,
            reactedByMe: r.reactedByMe ?? false,
          }))}
          // Group threads only — in a 1:1 the reactor is always the
          // counterparty, so the names sheet would be ceremony.
          onReactionDetails={
            isGroup && onReactionDetails ? () => onReactionDetails(msg) : undefined
          }
          mediaUri={msg.mediaUri}
          posterUri={msg.posterUri}
          mediaType={msg.mediaType}
          uploadStatus={msg.uploadStatus}
          voiceDurationMs={msg.voiceDurationMs}
          voiceWaveform={msg.voiceWaveform}
          voiceContainer={msg.voiceContainer}
          voiceCodec={msg.voiceCodec}
          voiceModerationState={msg.voiceModerationState}
          onRetry={
            msg.uploadStatus === "failed"
              ? () => onRetryUpload(msg.id)
              : msg.status === "failed" && !msg.isAgent
                ? () => onRetrySendMessage(msg.id)
                : undefined
          }
          isFirstInCluster={isFirstInCluster}
          isLastInCluster={isLastInCluster}
          showAvatar={!isMe && isFirstInCluster}
          isNew={isNewMessage(msg.id)}
          searchHighlight={isSearchActive ? searchQuery : undefined}
          documentUri={msg.documentUri}
          documentName={msg.documentName}
          documentMimeType={msg.documentMimeType}
        />
        ) : null}
        {!isMedia && !isVoice &&
          (() => {
            const url = extractFirstUrl(msg.text ?? "");
            return url ? (
              <View
                style={[
                  styles.linkPreviewWrap,
                  isMe && styles.linkPreviewWrapRight,
                ]}
              >
                <LinkPreviewCard url={url} />
              </View>
            ) : null;
          })()}
        {/* Server-authoritative scam warning — non-blocking inline card below the message */}
        {!isMedia && !isVoice && msg.scamWarning && (
          <View style={[isMe && styles.linkPreviewWrapRight]}>
            <ScamWarningCard
              dismissed={dismissedWarningIds.has(msg.id)}
              onDismiss={() => {
                onDismissWarning(msg.id);
              }}
              isMe={isMe}
            />
          </View>
        )}
        {/* Poll message — renders the poll UI inside the bubble */}
        {msg.poll ? (
          <View style={[isMe && styles.linkPreviewWrapRight]}>
            <PollMessageBubble
              poll={msg.poll}
              isMe={isMe}
              onVote={(idx) => voteInPollOnApi(conversationId, msg.id, idx)}
              onUnvote={(idx) => unvoteInPollOnApi(conversationId, msg.id, idx)}
            />
          </View>
        ) : null}
      </View>
    </View>
  );

  if (separatorBlock) {
    return (
      <View key={msg.id + "_group"}>
        {separatorBlock}
        <SwipeableMessage
          isMe={isMe}
          onReply={() => onSwipeReply(msg)}
          onActions={() => handleLongPress(msg)}
        >
          {bubble}
        </SwipeableMessage>
      </View>
    );
  }

  return (
    <SwipeableMessage
      key={msg.id}
      isMe={isMe}
      onReply={() => onSwipeReply(msg)}
      onActions={() => handleLongPress(msg)}
    >
      {bubble}
    </SwipeableMessage>
  );
}

/**
 * "New messages" banner — the read/unread boundary marker rendered above
 * the first unread incoming message. It was exported while a second group
 * surface rendered its own rows and needed the same grammar; that surface was
 * retired on 2026-11-27, so the divider belongs to this row again.
 */
function UnreadMessagesDivider() {
  const { colors } = useAppTheme();
  const { t: msg } = useAppTranslation('messaging');
  const label = msg('conversation.newMessages');
  return (
    <View
      style={dividerStyles.wrap}
      accessibilityLabel={label}
      accessibilityRole="text"
    >
      {/* The rules are hairline neutrals; only the label carries brand. Two
          full-strength brand rules mid-thread compete with the brand-filled
          outgoing bubbles and make the read boundary louder than the messages
          it separates — the boundary stays distinct through the pill, quiet
          through the rules. */}
      <View style={[dividerStyles.line, { backgroundColor: colors.border }]} />
      <View style={[dividerStyles.badge, { backgroundColor: colors.brandSubtle }]}>
        <Text style={[dividerStyles.text, { color: colors.brand }]}>
          {label}
        </Text>
      </View>
      <View style={[dividerStyles.line, { backgroundColor: colors.border }]} />
    </View>
  );
}

const dividerStyles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginVertical: Space.sm,
    paddingHorizontal: Space.md },
  line: {
    flex: 1,
    height: StyleSheet.hairlineWidth },
  badge: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs,
    borderRadius: Radius.full },
  text: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase' } });
