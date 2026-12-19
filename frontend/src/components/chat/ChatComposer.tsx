import React, { useMemo } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AnimatedPressable } from "../AnimatedPressable";
import { AppIcon } from "../common/AppIcon";
import { useAppTheme } from "../../theme/ThemeContext";
import { Space, Radius, Control, HitSlop } from "../../theme/designTokens";
import { TypographyV2, MAX_FONT_SCALE } from "../../theme/typography.v2";
import { useAppTranslation } from "../../i18n/useAppTranslation";
import { describeChatSenderName } from "../../utils/chatSenderName";
import { KeyboardStickyView } from "../../platform/keyboard/KeyboardProvider";
import { ChatComposerBar } from "./ChatComposerBar";
import { ReplyQuote } from "./ReplyQuote";
import { EmojiReactionsBar } from "./EmojiReactionsBar";
import { SuggestedRepliesBar } from "./SuggestedRepliesBar";
import { OfflineBanner } from "../OfflineBanner";
import {
  resolveComposerStack,
  isSlotVisible,
  type ComposerStackSlotState } from "../../utils/chatComposerStack";
import {
  type Message,
  DEFAULT_SELLER_QUICK_REPLIES,
  DEFAULT_BUYER_QUICK_REPLIES } from "../../hooks/chat";
import type { QuickReply } from "../../store/useStore";
import type { ChatAgent, SuggestedReply } from "../../services/chatAgentsApi";
import { IconSize } from '../../theme/iconTokens';

export interface ChatComposerProps {
  /** Safe-area bottom inset — pads the closed composer and its keyboard offset. */
  bottomInset: number;

  // ── Composer bar ──
  value: string;
  onChangeText: (text: string) => void;
  /** Forwarded to the input. A host that resolves @mentions needs the caret. */
  onSelectionChange?: (event: { nativeEvent: { selection: { start: number; end: number } } }) => void;
  /** Rendered inside the dock, directly above the input bar — the one place a
   *  suggestion list can sit and still rise with the keyboard. */
  aboveInput?: React.ReactNode;
  onSend: () => void;
  onAttachmentPress: () => void;
  onCameraPress: () => void;
  /** Media the user has picked and not yet sent. The strip above the input is
   *  what a staged photo looks like: a real thumbnail per item, each removable
   *  on its own. Passed straight through to the bar, which draws it. */
  attachments?: { uri: string; type?: "image" | "video" }[];
  onRemoveAttachment?: (index: number) => void;
  onVoiceRecord: (draft: {
    uri: string;
    fileName: string;
    contentType: string;
    durationMs: number;
    sizeBytes: number;
  }) => void;
  isVoiceRecording: boolean;
  onVoiceRecordingChange: (recording: boolean) => void;
  isSending: boolean;
  /** Blocked/restricted composer — when set, the input bar is replaced by
   *  an explanatory notice rather than silently disabled. Carries an
   *  optional recovery action (e.g. "Unblock to message."). */
  blockedNotice?: {
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  };
  dangerWarning?: string;
  cautionWarning?: string;
  onDismissDangerWarning: () => void;
  onDismissCautionWarning: () => void;

  // ── Quick replies ──
  /** True when agent suggestions are active or messages exist — quick replies recede. */
  quickRepliesSuppressed: boolean;
  agentQuickReplies: { label: string; onPress: () => void }[];
  /** Which role's quick replies to show — null when no listing is linked. */
  quickReplyRole: "seller" | "buyer" | null;
  sellerQuickReplies: QuickReply[];
  buyerQuickReplies: QuickReply[];
  onSelectReply: (text: string) => void;
  onManageReplies: (role: "seller" | "buyer") => void;

  // ── Composer banner stack (reply / edit / reaction / offline / undo) ──
  replyTo: Message | null;
  onCloseReply: () => void;
  /** P2-03: message currently being edited — renders an edit banner. */
  editingMessage: Message | null;
  onCloseEdit: () => void;
  reactingToMessage: Message | null;
  onReact: (emoji: string) => void;
  isOffline: boolean;
  recentlyDeletedCount: number;
  onUndoDelete: () => void;

  // ── Agent suggested replies ──
  showSuggestedReplies: boolean;
  agentSuggestions: SuggestedReply[];
  onSelectSuggestion: (reply: SuggestedReply) => void;
  agentName?: string;
  agentAvatar?: string;
  onDismissSuggestedReplies: () => void;

  // ── Deployed agent indicator chip ──
  showAgentRow: boolean;
  deployedAgents: ChatAgent[];
  onOpenAgentPicker: () => void;
}

export function ChatComposer({
  bottomInset,
  value,
  onChangeText,
  onSelectionChange,
  aboveInput,
  onSend,
  onAttachmentPress,
  onCameraPress,
  attachments,
  onRemoveAttachment,
  onVoiceRecord,
  isVoiceRecording,
  onVoiceRecordingChange,
  isSending,
  blockedNotice,
  dangerWarning,
  cautionWarning,
  onDismissDangerWarning,
  onDismissCautionWarning,
  quickRepliesSuppressed,
  agentQuickReplies,
  quickReplyRole,
  sellerQuickReplies,
  buyerQuickReplies,
  onSelectReply,
  onManageReplies,
  replyTo,
  onCloseReply,
  editingMessage,
  onCloseEdit,
  reactingToMessage,
  onReact,
  isOffline,
  recentlyDeletedCount,
  onUndoDelete,
  showSuggestedReplies,
  agentSuggestions,
  onSelectSuggestion,
  agentName,
  agentAvatar,
  onDismissSuggestedReplies,
  showAgentRow,
  deployedAgents,
  onOpenAgentPicker }: ChatComposerProps) {
  const { t: msg } = useAppTranslation('messaging');
  const { colors } = useAppTheme();

  const styles = useMemo(() => StyleSheet.create({
    composerWrap: {
      paddingHorizontal: 0,
      paddingBottom: 0,
      paddingTop: 0,
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },

    undoBanner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.surfaceAlt,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      marginHorizontal: 0,
      marginTop: 0,
      marginBottom: 0,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm - 1 },

    undoBannerText: {
      color: colors.textSecondary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },

    undoBannerAction: {
      color: colors.brand,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },

    agentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      gap: Space.xs + 1,
      flexWrap: 'wrap' },

    agentChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xs + 1,
      borderRadius: Radius.full,
      backgroundColor: colors.brandSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.brandBorder },

    blockedNoticeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs + 1,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smPlus },

    blockedNoticeText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },

    blockedNoticeAction: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontWeight: '600' },

    agentChipPressed: {
      backgroundColor: colors.brandSubtle },

    agentChipText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.meta.fontFamily },

    // Suggested-replies wrapper — adds a dismiss control so the bar can
    // be dismissed for the current conversation session.
    suggestedRepliesWrap: {
      position: 'relative' },

    suggestedRepliesClose: {
      position: 'absolute',
      top: Space.xxsXs,
      right: Space.xs,
      width: Control.icon - 6,
      height: Control.icon - 6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.full } }), [colors]);

  return (
    <KeyboardStickyView offset={{ closed: Math.max(bottomInset, Space.sm) + Space.sm, opened: Space.sm }}>
    <View
      style={[
        styles.composerWrap,
        { paddingBottom: Math.max(bottomInset, Space.sm) + Space.sm },
      ]}
    >
      {blockedNotice ? (
        /* Blocked/restricted conversation — the composer is unavailable
           and says why, with a recovery action when one exists. Never a
           silently-disabled input. */
        <View
          style={styles.blockedNoticeRow}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <AppIcon concept="lock" size="xs" color="textMuted" decorative />
          <Text style={styles.blockedNoticeText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {blockedNotice.message}
            {blockedNotice.actionLabel && blockedNotice.onAction ? (
              <Text
                style={[styles.blockedNoticeAction, { color: colors.textPrimary }]}
                onPress={blockedNotice.onAction}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {" "}{blockedNotice.actionLabel}
              </Text>
            ) : null}
          </Text>
        </View>
      ) : (
      <>
      {/* P0-8: Composer-stack height enforcement. Multiple contextual
          banners can stack above the input bar (reply, reactions,
          offline, undo). On small devices the stack can push the input
          off-screen. The resolver keeps only the highest-priority slots
          that fit the budget so the input bar always remains usable. */}
      {(() => {
        const stackSlots: ComposerStackSlotState[] = [
          { slot: 'editBanner', visible: !!editingMessage, estimatedHeight: 56 },
          { slot: 'replyQuote', visible: !!replyTo && !editingMessage, estimatedHeight: 56 },
          { slot: 'undoBanner', visible: recentlyDeletedCount > 0, estimatedHeight: 44 },
          { slot: 'offlineBanner', visible: isOffline, estimatedHeight: 36 },
          { slot: 'reactionPicker', visible: !!reactingToMessage, estimatedHeight: 48 },
        ];
        const resolution = resolveComposerStack(stackSlots);
        return (
          <>
            {isSlotVisible(resolution, 'editBanner') && editingMessage ? (
              <ReplyQuote
                senderName={msg('conversation.editMessage')}
                text={editingMessage.text ?? ""}
                onClose={onCloseEdit}
              />
            ) : null}

            {isSlotVisible(resolution, 'replyQuote') && replyTo ? (
              <ReplyQuote
                // The name in a reply preview resolves the same way the name above a bubble
                // does - a name the record holds, or the reader's word for who is speaking.
                senderName={describeChatSenderName(msg, {
                  knownLabel: replyTo.senderLabel,
                  senderId: replyTo.senderId,
                  sender: replyTo.sender,
                  isSystem: replyTo.type === 'system' || replyTo.isSystem,
                })}
                text={replyTo.text ?? ""}
                onClose={onCloseReply}
              />
            ) : null}

            {isSlotVisible(resolution, 'reactionPicker') && reactingToMessage ? (
              <EmojiReactionsBar
                reactions={reactingToMessage.reactions?.map(r => ({
                  emoji: r.emoji,
                  count: r.count ?? r.userIds.length,
                  reactedByMe: r.reactedByMe ?? false,
                })) ?? []}
                onReact={onReact}
              />
            ) : null}

            {/* Chat deliberately renders the shared OfflineBanner HERE, not as a
                screen-level banner under the header: offline truth in chat lives
                beside the send/outbox semantics it changes — the composer is
                where a queued message is composed and where "waiting for
                connection" is felt. It rides the same budgeted stack as
                reply/edit/undo, and MessageBubble carries the per-message
                queued/sending/failed states, so ChatScreen adds no second copy
                of the banner. */}
            {isSlotVisible(resolution, 'offlineBanner') && isOffline && (
              <OfflineBanner message={msg('conversation.offlineMessage')} />
            )}

            {isSlotVisible(resolution, 'undoBanner') && recentlyDeletedCount > 0 && (
              <View style={styles.undoBanner}>
                <Text
                  style={styles.undoBannerText}
                  accessibilityLiveRegion="polite"
                 maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {msg('conversation.messagesDeleted', { count: recentlyDeletedCount })}
                </Text>
                <AnimatedPressable
                  onPress={onUndoDelete}
                  activeOpacity={0.7}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={msg('conversation.undoMessageDeletion')}
                >
                  <Text style={styles.undoBannerAction}>{msg('conversation.undo')}</Text>
                </AnimatedPressable>
              </View>
            )}
          </>
        );
      })()}

      {/* AI agent suggested replies — shown above the composer when an
          agent is deployed, suggestions are available, and the user has
          not started typing. The contextual-stack resolver may suppress
          them (priority 4) when the height budget is tight. Dismissable
          for the current conversation session via the close control. */}
      {showSuggestedReplies && (
        <View style={styles.suggestedRepliesWrap}>
          <SuggestedRepliesBar
            suggestions={agentSuggestions}
            onSelect={onSelectSuggestion}
            agentName={agentName}
            agentAvatar={agentAvatar}
          />
          <Pressable
            onPress={onDismissSuggestedReplies}
            style={styles.suggestedRepliesClose}
            hitSlop={HitSlop.around(15)}
            accessibilityLabel={msg('suggestedReplies.dismiss')}
            accessibilityRole="button"
            accessibilityHint={msg('suggestedReplies.dismissHint')}
          >
            <AppIcon concept="close" size={IconSize.sm} color="textMuted" decorative />
          </Pressable>
        </View>
      )}

      {/* Deployed agent indicator — a single quiet chip that consolidates
          all deployed agents. Per spec 16: "a single quiet '2 agents'
          indicator is enough." Tap to open the agent picker to manage.
          Only rendered when an agent is actually deployed (priority 3);
          the "ask AI" entry point lives in the composer's attachment
          rail, not as permanent chrome. */}
      {showAgentRow && (
        <View style={styles.agentRow}>
          <AnimatedPressable
            onPress={onOpenAgentPicker}
            style={styles.agentChip}
            accessibilityLabel={
              deployedAgents.length === 1
                ? msg('agentPicker.activeAgents', { count: 1, name: deployedAgents[0]?.name })
                : msg('agentPicker.activeAgents', { count: deployedAgents.length })
            }
            accessibilityRole="button"
            accessibilityHint={msg('agentPicker.openManagement')}
          >
            <AppIcon
              name={(deployedAgents[0]?.avatar as keyof typeof Ionicons.glyphMap) || 'bag-handle-outline'}
              size={IconSize.xs}
              color="brand"
              decorative
            />
            <Text style={[styles.agentChipText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {deployedAgents.length === 1
                ? msg('agentPicker.activeShortOne', { name: deployedAgents[0]?.name })
                : msg('agentPicker.activeShortMany', { count: deployedAgents.length })}
            </Text>
          </AnimatedPressable>
        </View>
      )}

      {aboveInput}

      <ChatComposerBar
        value={value}
        onChangeText={onChangeText}
        onSelectionChange={onSelectionChange}
        onSend={onSend}
        onAttachmentPress={onAttachmentPress}
        onCameraPress={onCameraPress}
        attachments={attachments}
        onRemoveAttachment={onRemoveAttachment}
        onVoiceRecord={onVoiceRecord}
        isVoiceRecording={isVoiceRecording}
        onVoiceRecordingChange={onVoiceRecordingChange}
        isSending={isSending}
        quickReplies={
          // Chat stays quiet by default — quick replies only appear when
          // the conversation is empty to help start it, then recede once
          // there are messages. Agent suggestions take precedence.
          quickRepliesSuppressed
            ? undefined
            : agentQuickReplies.length > 0
            ? agentQuickReplies
            : quickReplyRole
            ? quickReplyRole === "seller"
              ? [
                  ...(sellerQuickReplies.length > 0
                    ? sellerQuickReplies.slice(0, 4).map((reply) => ({
                        label: reply.title,
                        onPress: () => onSelectReply(reply.message) }))
                    : DEFAULT_SELLER_QUICK_REPLIES.map((text) => ({
                        label: text,
                        onPress: () => onSelectReply(text) }))),
                  {
                    label: msg('suggestedReplies.manage'),
                    onPress: () => onManageReplies("seller") },
                ]
              : [
                  ...(buyerQuickReplies.length > 0
                    ? buyerQuickReplies.slice(0, 4).map((reply) => ({
                        label: reply.title,
                        onPress: () => onSelectReply(reply.message) }))
                    : DEFAULT_BUYER_QUICK_REPLIES.map((text) => ({
                        label: text,
                        onPress: () => onSelectReply(text) }))),
                  {
                    label: msg('suggestedReplies.manage'),
                    onPress: () => onManageReplies("buyer") },
                ]
            : undefined
        }
        dangerWarning={dangerWarning}
        cautionWarning={cautionWarning}
        onDismissDangerWarning={onDismissDangerWarning}
        onDismissCautionWarning={onDismissCautionWarning}
      />
      </>
      )}
    </View>
    </KeyboardStickyView>
  );
}
