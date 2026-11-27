import { useCallback, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { deleteConversationOnApi } from '../../services/chatApi';
import { useHaptic } from '../useHaptic';
import { useNotifications } from '../useNotifications';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface InboxConfirmSheetState {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  variant?: 'default' | 'danger';
}

export interface InboxActionSheetState {
  visible: boolean;
  conversationId: string;
  isMuted: boolean;
  isPinned: boolean;
}

/**
 * Owns the inbox row/ conversation action handlers (delete, mute, archive,
 * pin, read toggle, request accept/decline) plus the state driving the
 * confirmation and quick-action sheets those handlers open.
 */
export function useInboxActions() {
  const { showSuccess, showInfo, showError } = useNotifications();
  const { t } = useAppTranslation('messaging');
  const haptic = useHaptic();
  const conversations = useStore((state) => state.conversations);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const deleteConversation = useStore((state) => state.deleteConversation);
  const toggleConversationPinned = useStore((state) => state.toggleConversationPinned);
  const toggleConversationUnread = useStore((state) => state.toggleConversationUnread);
  const toggleMutedConversation = useStore((state) => state.toggleMutedConversation);
  const toggleArchivedConversation = useStore((state) => state.toggleArchivedConversation);
  const archivedIds = useStore((state) => state.archivedConversationIds);
  const mutedIds = useStore((state) => state.mutedConversationIds);
  const acceptMessageRequest = useStore((state) => state.acceptMessageRequest);
  const declineMessageRequest = useStore((state) => state.declineMessageRequest);
  const pendingRows = useRef(new Set<string>());

  const [confirmSheet, setConfirmSheet] = useState<InboxConfirmSheetState>({
    visible: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const [actionSheet, setActionSheet] = useState<InboxActionSheetState>({
    visible: false,
    conversationId: '',
    isMuted: false,
    isPinned: false,
  });

  const handleDelete = useCallback((id: string) => {
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('inbox.removeTitle'),
      message: t('inbox.removeMessage'),
      confirmLabel: t('common.remove'),
      variant: 'danger',
      onConfirm: async () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        const previous = conversations.find((c) => c.id === id);
        deleteConversation(id);
        try {
          await deleteConversationOnApi(id, 'me');
          showInfo(t('inbox.removed'), t('inbox.removedSub'));
        } catch {
          showError(t('inbox.removeError'), t('inbox.removeErrorSub'));
          if (previous) {
            upsertConversation(previous);
          }
        }
      },
    });
  }, [conversations, deleteConversation, upsertConversation, showError, showInfo, haptic, t]);

  const handleMute = useCallback((id: string) => {
    haptic.light();
    const nowMuted = !mutedIds.includes(id);
    toggleMutedConversation(id)
      .then(() => {
        showInfo(nowMuted ? t('inbox.muted') : t('inbox.unmuted'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('inbox.muteError'));
      });
  }, [toggleMutedConversation, mutedIds, showInfo, showError, haptic, t]);

  const handleArchive = useCallback((id: string) => {
    const key = `archive:${id}`;
    if (pendingRows.current.has(key)) return;
    pendingRows.current.add(key);
    haptic.light();
    const nowArchived = !archivedIds.includes(id);
    toggleArchivedConversation(id)
      .then(() => {
        showInfo(nowArchived ? t('inbox.archivedDone') : t('inbox.unarchived'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('inbox.archiveError'));
      })
      .finally(() => pendingRows.current.delete(key));
  }, [toggleArchivedConversation, archivedIds, showInfo, showError, haptic, t]);

  const handleAcceptRequest = useCallback((id: string) => {
    const key = `request:${id}`;
    if (pendingRows.current.has(key)) return;
    pendingRows.current.add(key);
    haptic.medium();
    acceptMessageRequest(id)
      .then(() => {
        showSuccess(t('requests.accepted'), t('requests.acceptedSub'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('requests.acceptError'));
      })
      .finally(() => pendingRows.current.delete(key));
  }, [acceptMessageRequest, showSuccess, showError, haptic, t]);

  const handleDeclineRequest = useCallback((id: string) => {
    const key = `request:${id}`;
    if (pendingRows.current.has(key)) return;
    pendingRows.current.add(key);
    haptic.medium();
    declineMessageRequest(id)
      .then(() => {
        showInfo(t('requests.declined'), t('requests.declinedSub'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('requests.declineError'));
      })
      .finally(() => pendingRows.current.delete(key));
  }, [declineMessageRequest, showInfo, showError, haptic, t]);

  const handlePin = useCallback((id: string) => {
    haptic.medium();
    const nowPinned = !conversations.find((c) => c.id === id)?.isPinned;
    toggleConversationPinned(id)
      .then(() => {
        showSuccess(nowPinned ? t('inbox.pinned') : t('inbox.unpinned'), nowPinned ? t('inbox.pinnedSub') : t('inbox.unpinnedSub'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('inbox.pinError'));
      });
  }, [conversations, toggleConversationPinned, showSuccess, showError, haptic, t]);

  const handleToggleRead = useCallback((id: string) => {
    const key = `read:${id}`;
    if (pendingRows.current.has(key)) return;
    pendingRows.current.add(key);
    const convo = conversations.find((c) => c.id === id);
    const willMarkUnread = convo ? !convo.unread : false;
    haptic.light();
    toggleConversationUnread(id)
      .then(() => {
        showInfo(willMarkUnread ? t('inbox.markedUnread') : t('inbox.markedRead'), willMarkUnread ? t('inbox.markedUnreadSub') : t('inbox.markedReadSub'));
      })
      .catch(() => {
        showError(t('inbox.actionFailed'), t('inbox.readError'));
      })
      .finally(() => pendingRows.current.delete(key));
  }, [conversations, toggleConversationUnread, showInfo, showError, haptic, t]);

  // Long-press quick actions: an ActionSheet exposing mute, pin, and
  // delete. Preserves the capabilities previously surfaced via the old
  // multi-button swipe panels (AGENTS.md §8: preserve working functionality).
  const handleQuickActions = useCallback((id: string) => {
    const convo = conversations.find((c) => c.id === id);
    const isMuted = mutedIds.includes(id);
    const isPinned = !!convo?.isPinned;
    haptic.medium();
    setActionSheet({ visible: true, conversationId: id, isMuted, isPinned });
  }, [conversations, mutedIds, haptic]);

  const dismissConfirmSheet = useCallback(() => {
    setConfirmSheet((s) => ({ ...s, visible: false }));
  }, []);
  const dismissActionSheet = useCallback(() => {
    setActionSheet((s) => ({ ...s, visible: false }));
  }, []);

  return {
    confirmSheet,
    actionSheet,
    dismissConfirmSheet,
    dismissActionSheet,
    handleDelete,
    handleMute,
    handleArchive,
    handleAcceptRequest,
    handleDeclineRequest,
    handlePin,
    handleToggleRead,
    handleQuickActions,
  };
}
