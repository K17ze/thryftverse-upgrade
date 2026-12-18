import type { Message } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import { MessageActionsMenu } from '../MessageBubble';
import {
  QUICK_REACTIONS,
  forwardableMessage,
} from '@/lib/hooks/chat-queries';
import { isOffer } from './ChatStreamUtils';
import type { ConfirmSheetState } from '../ConfirmSheet';

interface ChatActionMenuWrapperProps {
  msgMenu: { id: string; x: number; y: number } | null;
  menuMessage: Message | undefined;
  failedIds: ReadonlySet<string>;
  canPinMessage: boolean;
  pinMessageId: string | undefined;
  threadActions: {
    hasReacted: (m: Message, emoji: string) => boolean;
    toggleReaction: (m: Message, emoji: string) => void;
    isSavedByMe: (m: Message) => boolean;
    isSaved: (m: Message) => boolean;
    toggleSave: (m: Message) => void;
    deleteMessage: (id: string, mode: 'me' | 'everyone') => void;
  };
  replyable: (m: Message) => boolean;
  actionable: (m: Message) => boolean;
  editable: (m: Message) => boolean;
  isMine: (m: Message) => boolean;
  isSystem: (m: Message) => boolean;
  onRetryPending: (m: Message) => void;
  onDiscardPending: (m: Message) => void;
  onReply: (m: Message) => void;
  onForward: (m: Message) => void;
  onTogglePin: (m: Message) => void;
  onReport: (m: Message) => void;
  /** Inline translate — asks the bubble's TranslationRow to run (live
   *  mode, incoming text messages). */
  onTranslate: (m: Message) => void;
  onCopyText: (text: string) => void;
  onStartEdit: (m: Message) => void;
  /** "Ask agent about this" — a deployed agent exists or a group manager
   *  can reach the deployment surface (workflow's askAgentable). */
  askAgentable: boolean;
  onAskAgent: (m: Message) => void;
  /** Group threads only (the host gates it): "See who reacted" — the
   *  menu's reachable mirror of the chips' long-press. Wired only when
   *  the menu's message actually carries reactions. */
  onReactionDetails?: (m: Message) => void;
  onRequestConfirm: (config: ConfirmSheetState) => void;
  onClose: () => void;
}

export function ChatActionMenuWrapper({
  msgMenu,
  menuMessage,
  failedIds,
  canPinMessage,
  pinMessageId,
  threadActions,
  replyable,
  actionable,
  editable,
  isMine,
  isSystem,
  onRetryPending,
  onDiscardPending,
  onReply,
  onForward,
  onTogglePin,
  onReport,
  onTranslate,
  onCopyText,
  onStartEdit,
  askAgentable,
  onAskAgent,
  onReactionDetails,
  onRequestConfirm,
  onClose,
}: ChatActionMenuWrapperProps) {
  if (!msgMenu || !menuMessage) return null;

  const menuFailed = failedIds.has(menuMessage.id);

  return (
    <MessageActionsMenu
      anchor={{ x: msgMenu.x, y: msgMenu.y }}
      reactions={
        menuFailed
          ? undefined
          : QUICK_REACTIONS.map((emoji) => ({
              emoji,
              reactedByMe: threadActions.hasReacted(menuMessage, emoji),
            }))
      }
      onReact={
        menuFailed
          ? undefined
          : (emoji) => threadActions.toggleReaction(menuMessage, emoji)
      }
      onReactionDetails={
        // A failed pending send has no persisted reaction set to name.
        onReactionDetails &&
        !menuFailed &&
        (menuMessage.reactions?.length ?? 0) > 0
          ? () => onReactionDetails(menuMessage)
          : undefined
      }
      onRetry={menuFailed ? () => onRetryPending(menuMessage) : undefined}
      onRemove={menuFailed ? () => onDiscardPending(menuMessage) : undefined}
      onReply={
        menuFailed || !replyable(menuMessage)
          ? undefined
          : () => onReply(menuMessage)
      }
      onForward={
        menuFailed || !forwardableMessage(menuMessage)
          ? undefined
          : () => onForward(menuMessage)
      }
      onPin={
        menuFailed || !canPinMessage || !actionable(menuMessage)
          ? undefined
          : () => onTogglePin(menuMessage)
      }
      pinned={pinMessageId === menuMessage.id}
      hasReacted={(emoji) => threadActions.hasReacted(menuMessage, emoji)}
      saved={threadActions.isSavedByMe(menuMessage)}
      onSave={
        // Tombstones offer only Unsave (the mobile grammar —
        // retracting a save is the sole action a deleted row
        // can take); persisted messages always offer the save
        // toggle.
        actionable(menuMessage) ||
        (menuMessage.isDeleted === true && threadActions.isSaved(menuMessage))
          ? () => threadActions.toggleSave(menuMessage)
          : undefined
      }
      onReport={
        menuFailed || isMine(menuMessage) || isSystem(menuMessage)
          ? undefined
          : () => onReport(menuMessage)
      }
      onCopy={
        menuFailed || !menuMessage.text
          ? undefined
          : () => onCopyText(menuMessage.text as string)
      }
      onTranslate={
        // Live-gated: no translate edge exists off the backend. Incoming
        // text only — the bubble mounts TranslationRow for the same set,
        // so the request event always has a listener (the row itself
        // decides whether to also show its own link). Offer cards and
        // listing shares render outside MessageBubble — no TranslationRow
        // exists there, so the menu item would be dead.
        !menuFailed &&
        DATA_MODE === 'live' &&
        !isMine(menuMessage) &&
        !isSystem(menuMessage) &&
        Boolean(menuMessage.text) &&
        !menuMessage.isDeleted &&
        !isOffer(menuMessage) &&
        menuMessage.type !== 'listing_share'
          ? () => onTranslate(menuMessage)
          : undefined
      }
      onEdit={
        !menuFailed && editable(menuMessage)
          ? () => onStartEdit(menuMessage)
          : undefined
      }
      onAskAgent={
        // Text-only invocation — askAgent stages the message body, so a
        // tombstone or media-only bubble never shows a dead row.
        !menuFailed &&
        askAgentable &&
        Boolean(menuMessage.text) &&
        !menuMessage.isDeleted
          ? () => onAskAgent(menuMessage)
          : undefined
      }
      onDeleteForMe={
        menuFailed
          ? undefined
          : () =>
              onRequestConfirm({
                open: true,
                title: 'Delete for me?',
                message:
                  'The message is removed from your view — everyone else in the conversation still sees it.',
                confirmLabel: 'Delete for me',
                variant: 'danger',
                onConfirm: () =>
                  threadActions.deleteMessage(menuMessage.id, 'me'),
              })
      }
      onDeleteForEveryone={
        !menuFailed && isMine(menuMessage)
          ? () =>
              onRequestConfirm({
                open: true,
                title: 'Delete for everyone?',
                message:
                  'The message is removed for all participants and can’t be undone.',
                confirmLabel: 'Delete for everyone',
                variant: 'danger',
                onConfirm: () =>
                  threadActions.deleteMessage(menuMessage.id, 'everyone'),
              })
          : undefined
      }
      onClose={onClose}
    />
  );
}
