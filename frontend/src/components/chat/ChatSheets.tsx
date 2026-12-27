import React, { useCallback, useState } from "react";
import * as Clipboard from "expo-clipboard";
import { useToast } from "../../context/ToastContext";
import { useAppTranslation } from "../../i18n/useAppTranslation";
import {
  ChatActionSheet,
  type ChatAction } from "./ChatActionSheet";
import { DocumentReviewSheet } from "./DocumentReviewSheet";
import { ChatAgentPicker } from "./ChatAgentPicker";
import { MessageContextMenu } from "./MessageContextMenu";
import { ForwardSheet } from "./ForwardSheet";
import { ScrollToBottomFAB } from "./ScrollToBottomFAB";
import { ConfirmationSheet } from "../ConfirmationSheet";
import { ChatReportReasonSheet } from "../report/ChatReportReasonSheet";
import {
  forwardMessageToConversation,
  isForwardableMessage } from "./forwardMessage";
import { reportConversationOnApi } from "../../services/chatApi";
import { parseApiError } from "../../lib/apiClient";
import type { ChatReportReason } from "../../utils/reportLogic";
import { type Message } from "../../hooks/chat";
import type { ConversationConfirmationRequest } from "../../hooks/chat/useConversationMessages";
import type { Conversation } from "../../domain";
import type { ChatAgent } from "../../services/chatAgentsApi";

export interface ChatSheetsProps {
  /** While a send is in progress the composer's spinner is the single
      feedback signal — overlay sheets are suppressed. */
  composerSending: boolean;
  conversationId: string;
  currentUserId?: string;

  // ── Attachment picker ──
  attachmentPickerVisible: boolean;
  onCloseAttachmentPicker: () => void;
  onAttachmentSelect: (action: "gallery" | "camera" | "document") => void;
  /** Linked listing context — enables the "Make an offer" rail action. */
  hasLinkedListing?: boolean;
  isSeller?: boolean;
  onMakeOffer?: () => void;
  /** The seller's private-offer entry — passed only when actionable (the
   *  viewer is the linked listing's seller in a 1:1 thread with a resolved
   *  partner); undefined renders no row. */
  onSendPrivateOffer?: () => void;
  /** Sends the conversation's linked listing as a product-share card. */
  onShareListing?: () => void;

  // ── Pending document review ──
  // A photo or video stages as a real thumbnail in the composer and is removed
  // from there. A file has no thumbnail to stage, so it keeps its own review
  // surface: the name, the kind of file, and a caption before it is sent.
  pendingDocument: { uri: string; name: string; mimeType?: string } | null;
  onClosePendingDocument: () => void;
  onSendPendingDocument: (caption: string) => void;

  // ── AI agent picker ──
  chatAgentPickerVisible: boolean;
  onCloseAgentPicker: () => void;
  onOpenAgentPicker: () => void;
  onDeployAgent: (agent: ChatAgent) => void;
  deployedAgents: ChatAgent[];
  /** When false (chat agents turned off in AI preferences), every agent entry
   *  is suppressed — the action-sheet "Add assistant" item, the context-menu
   *  "Ask agent" item, and the picker itself — so no control leads to a
   *  suppressed picker. Defaults to true. */
  showAgents?: boolean;

  // ── Scroll-to-bottom FAB ──
  showScrollToBottom: boolean;
  unreadBelowCount: number;
  onScrollToBottom: () => void;

  // ── Message context menu ──
  contextMenuVisible: boolean;
  onCloseContextMenu: () => void;
  selectedMessage: Message | null;
  onReplyMessage: (msg: Message) => void;
  onEditMessage: (msg: Message) => void;
  onReactToMessage: (msg: Message) => void;
  onDeleteMessage: (msg: Message) => void;
  /** Save-in-chat toggle — negotiated persistence (Snapchat-style);
   *  either party may save or unsave, the marker is shared state. */
  onSaveMessage: (msg: Message) => void;
  /** Pin/unpin — backed by real endpoints; backend permits group
   *  admins/owners only, so callers gate the action entirely. */
  canPinMessage?: boolean;
  pinnedMessageId?: string | null;
  onPinMessage?: (msg: Message) => void;
  onRetryUpload: (msgId: string) => void;
  onRetrySendMessage: (msgId: string) => void;
  onPrefillComposer: (text: string) => void;

  // ── Forward sheet ──
  conversations: Conversation[];

  // ── Conversation confirmation ──
  confirmation: ConversationConfirmationRequest | null;
  onClearConfirmation: () => void;
}

export function ChatSheets({
  composerSending,
  conversationId,
  currentUserId,
  attachmentPickerVisible,
  onCloseAttachmentPicker,
  onAttachmentSelect,
  hasLinkedListing = false,
  isSeller = false,
  onMakeOffer,
  onSendPrivateOffer,
  onShareListing,
  pendingDocument,
  onClosePendingDocument,
  onSendPendingDocument,
  chatAgentPickerVisible,
  onCloseAgentPicker,
  onOpenAgentPicker,
  onDeployAgent,
  deployedAgents,
  showAgents = true,
  showScrollToBottom,
  unreadBelowCount,
  onScrollToBottom,
  contextMenuVisible,
  onCloseContextMenu,
  selectedMessage,
  onReplyMessage,
  onEditMessage,
  onReactToMessage,
  onDeleteMessage,
  onSaveMessage,
  canPinMessage = false,
  pinnedMessageId,
  onPinMessage,
  onRetryUpload,
  onRetrySendMessage,
  onPrefillComposer,
  conversations,
  confirmation,
  onClearConfirmation }: ChatSheetsProps) {
  const { show } = useToast();
  const { t } = useAppTranslation('report');

  // P2-03: Edit affordance mirrors the backend window — sender-only, text
  // messages, not deleted, within 15 minutes of the send timestamp.
  const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
  const canEditSelectedMessage = Boolean(
    selectedMessage &&
      selectedMessage.sender === "me" &&
      !selectedMessage.isDeleted &&
      Boolean(selectedMessage.text?.trim()) &&
      selectedMessage.status !== "failed" &&
      selectedMessage.status !== "sending" &&
      selectedMessage.status !== "reconciling" &&
      Date.now() - new Date(selectedMessage.timestamp).getTime() < MESSAGE_EDIT_WINDOW_MS,
  );

  // Save in chat — any confirmed, non-system message may be saved by
  // either participant. In-flight/failed/local-draft messages are excluded
  // because the server has no row to attach the save to. Deleted
  // tombstones stay eligible only while the actor still has a save to
  // retract — the backend permits unsave on tombstones.
  const selectedMessageSavedByMe = Boolean(
    currentUserId && selectedMessage?.savedBy?.includes(currentUserId),
  );
  const canSaveSelectedMessage = Boolean(
    selectedMessage &&
      !selectedMessage.isSystem &&
      selectedMessage.status !== "sending" &&
      selectedMessage.status !== "failed" &&
      selectedMessage.status !== "reconciling" &&
      selectedMessage.status !== "draft" &&
      (!selectedMessage.isDeleted || selectedMessageSavedByMe),
  );

  // ── Forward sheet state ──
  const [forwardSheetVisible, setForwardSheetVisible] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);

  // ── Report reason state ──
  // A report is only actionable if it carries the reason the reporter chose:
  // the safety pipeline reads severity, legality and SLA from that code, so a
  // message reported as 'other' is filed as a severity-1 terms complaint no
  // matter what was said. The reason sheet is the confirmation.
  const [reportTarget, setReportTarget] = useState<Message | null>(null);

  const submitMessageReport = useCallback((reason: ChatReportReason) => {
    const message = reportTarget;
    setReportTarget(null);
    if (!message) return;
    const reportKey = `rpt_${conversationId}_${message.id}`;
    reportConversationOnApi(conversationId, reason, undefined, message.id, reportKey)
      .then(() => {
        show(t("messaging:conversation.reportSubmitted"), "success");
      })
      .catch(() => {
        show(t("messaging:conversation.reportFailed"), "error");
      });
  }, [conversationId, reportTarget, show, t]);

  // Forward is only honest for payloads we can re-send faithfully —
  // offers, polls, documents and commerce cards have no cross-thread
  // send path, so the context menu must not offer it.
  const canForwardSelectedMessage = isForwardableMessage(selectedMessage);

  return (
    <>
      {/* Audit: no simultaneous spinner + toast + full overlay for one
          mutation. The composer's isSending spinner is the single
          feedback signal for an in-flight send; overlay sheets are
          suppressed while a send is in progress so the user never sees
          a spinner and a full overlay at once. */}
      <ChatActionSheet
        visible={attachmentPickerVisible && !composerSending}
        onClose={onCloseAttachmentPicker}
        // A file is a real capability here: the composer stages it, this sheet reviews it, and
        // `handleSendPendingDocument` sends it. It was hidden while the only surface that could
        // review one was a retired screen, which left the picker with no way in.
        // Listing-share sends the linked listing as a product card via
        // `metadata.listingShare`.
        hideShareListing={!onShareListing}
        hideAgent={!showAgents}
        hasLinkedListing={hasLinkedListing}
        isSeller={isSeller}
        onSendPrivateOffer={onSendPrivateOffer}
        onSelect={(action: ChatAction) => {
          if (action === "gallery" || action === "camera" || action === "document") {
            onAttachmentSelect(action);
          } else if (action === "agent") {
            onOpenAgentPicker();
          } else if (action === "offer") {
            onMakeOffer?.();
          } else if (action === "private_offer") {
            onSendPrivateOffer?.();
          } else if (action === "share_listing") {
            onShareListing?.();
          }
        }}
      />

      {pendingDocument && !composerSending && (
        <DocumentReviewSheet
          visible
          fileName={pendingDocument.name}
          mimeType={pendingDocument.mimeType}
          onClose={onClosePendingDocument}
          onSend={onSendPendingDocument}
        />
      )}

      {/* AI Chat Agent Picker — deploy AI assistants into the conversation.
          Demo mode per AGENTS.md §11 — agents use keyword-based suggestions,
          not real LLM inference. */}
      <ChatAgentPicker
        visible={chatAgentPickerVisible && showAgents && !composerSending}
        onClose={onCloseAgentPicker}
        onDeploy={onDeployAgent}
        deployedAgentIds={deployedAgents.map((a) => a.id)}
        conversationId={conversationId}
      />

      <ScrollToBottomFAB
        visible={showScrollToBottom}
        unreadCount={unreadBelowCount}
        onPress={onScrollToBottom}
      />

      <MessageContextMenu
        visible={contextMenuVisible}
        onClose={onCloseContextMenu}
        onAction={(action) => {
          if (!selectedMessage) return;
          switch (action) {
            case "copy": {
              Clipboard.setStringAsync(selectedMessage.text ?? "");
              show("Copied", "success");
              break;
            }
            case "reply":
              onReplyMessage(selectedMessage);
              break;
            case "edit":
              onEditMessage(selectedMessage);
              break;
            case "forward":
              setForwardingMessage(selectedMessage);
              setForwardSheetVisible(true);
              break;
            case "react":
              onReactToMessage(selectedMessage);
              break;
            case "delete":
              onDeleteMessage(selectedMessage);
              break;
            case "save":
              onSaveMessage(selectedMessage);
              break;
            case "pin":
              onPinMessage?.(selectedMessage);
              break;
            case "retry":
              if (selectedMessage.uploadStatus === "failed") {
                onRetryUpload(selectedMessage.id);
              } else {
                onRetrySendMessage(selectedMessage.id);
              }
              break;
            case "report": {
              // Choose the reason first — filing 'other' here hid the harm from
              // the safety pipeline whatever the message said.
              setReportTarget(selectedMessage);
              break;
            }
            case "askAgent": {
              // Spec 16: long press message → Ask agent about this.
              // Pre-fill the composer with the message text so the user can
              // direct an agent to analyse it. If no agent is deployed yet,
              // open the agent picker so they can deploy one first.
              if (deployedAgents.length === 0) {
                onOpenAgentPicker();
              } else {
                const msgText = selectedMessage.text ?? "";
                const agentName = deployedAgents[0]?.name ?? "";
                onPrefillComposer(`@${agentName} ${msgText}`.trim());
              }
              break;
            }
            default:
              break;
          }
        }}
        messageText={selectedMessage?.text ?? undefined}
        showAskAgent={showAgents}
        isOwnMessage={selectedMessage?.sender === "me"}
        isFailed={
          selectedMessage?.status === "failed" ||
          selectedMessage?.uploadStatus === "failed"
        }
        canEdit={canEditSelectedMessage}
        canSave={canSaveSelectedMessage}
        isSaved={selectedMessageSavedByMe}
        isDeleted={selectedMessage?.isDeleted === true}
        canForward={canForwardSelectedMessage}
        canPin={canPinMessage}
        isPinned={Boolean(
          selectedMessage && pinnedMessageId === selectedMessage.id,
        )}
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
          // Defence in depth: the context menu gates Forward on
          // forwardability, but never claim success for a payload we
          // can't deliver.
          if (!isForwardableMessage(msg)) {
            show("This message can't be forwarded", "error");
            return;
          }
          forwardMessageToConversation(targetConversationId, msg, currentUserId)
            .then(() => show("Message forwarded", "success"))
            .catch((error) => {
              // The server's forward cap answers with a definite code
              // (FORWARD_LIMIT_REACHED, 429) — surface that refusal as
              // itself instead of collapsing it into the generic failure.
              const parsed = parseApiError(error);
              if (parsed.code === "FORWARD_LIMIT_REACHED") {
                show(t("messaging:forward.limitReached"), "error");
                return;
              }
              show("Failed to forward message", "error");
            });
        }}
        onClose={() => {
          setForwardSheetVisible(false);
          setForwardingMessage(null);
        }}
      />

      <ConfirmationSheet
        visible={!!confirmation}
        onDismiss={onClearConfirmation}
        title={confirmation?.title ?? ""}
        message={confirmation?.message}
        confirmLabel={confirmation?.confirmLabel}
        cancelLabel={confirmation?.cancelLabel}
        onConfirm={() => {
          const req = confirmation;
          onClearConfirmation();
          if (req) void req.onConfirm();
        }}
        onCancel={
          confirmation?.onCancel
            ? () => {
                const req = confirmation;
                onClearConfirmation();
                if (req?.onCancel) void req.onCancel();
              }
            : undefined
        }
        variant={confirmation?.variant ?? "danger"}
      />

      <ChatReportReasonSheet
        visible={reportTarget !== null}
        title={t('header.reportMessage')}
        onChoose={submitMessageReport}
        onDismiss={() => setReportTarget(null)}
      />
    </>
  );
}
