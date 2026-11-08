/**
 * useGroupDangerActions — the destructive conversation actions for the
 * group details screen: leave-group (with the ownership-transfer guard)
 * and clear-chat, both behind the shared confirmation sheet.
 * Extracted verbatim from GroupChatInfoScreen.
 */

import { useState } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../useHaptic';
import { deleteConversationOnApi } from '../../services/chatApi';
import type { Conversation } from '../../domain/conversation';
import type { RootStackParamList } from '../../navigation/types';
import type { GroupInfoConfirmSheetSetter } from './types';

export function useGroupDangerActions({
  conversation,
  conversationId,
  currentUserId,
  currentRole,
  navigation,
  setConfirmSheet,
}: {
  conversation: Conversation | undefined;
  conversationId: string;
  currentUserId: string | undefined;
  currentRole: 'owner' | 'admin' | 'member' | undefined;
  navigation: NativeStackNavigationProp<RootStackParamList>;
  setConfirmSheet: GroupInfoConfirmSheetSetter;
}) {
  const { show } = useToast();
  const { t } = useAppTranslation('groups');
  const haptic = useHaptic();
  const deleteConversation = useStore((state) => state.deleteConversation);
  const replaceConversationMessages = useStore((state) => state.replaceConversationMessages);
  const [isLeaving, setIsLeaving] = useState(false);

  const leaveGroup = () => {
    if (!conversation) return;
    if (conversation.ownerId === currentUserId || currentRole === 'owner') {
      show(t('toasts.transferFirst'), 'info');
      navigation.navigate('GroupMembers', { conversationId });
      return;
    }
    setConfirmSheet({
      visible: true,
      title: t('members.leaveTitle'),
      message: t('members.leaveMessage'),
      confirmLabel: t('members.leaveConfirm'),
      variant: 'danger',
      onConfirm: async () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        haptic.heavy();
        setIsLeaving(true);
        try {
          await deleteConversationOnApi(conversationId, 'leave');
          deleteConversation(conversationId);
          show(t('members.left'), 'info');
          navigation.navigate('MainTabs', { screen: 'Inbox' });
        } catch {
          show(t('members.leaveFailed'), 'error');
        } finally {
          setIsLeaving(false);
        }
      },
    });
  };

  const clearChat = () => {
    setConfirmSheet({
      visible: true,
      title: t('confirm.clearTitle'),
      message: t('confirm.clearMessage'),
      confirmLabel: t('confirm.clearLabel'),
      variant: 'danger',
      onConfirm: async () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        haptic.medium();
        try {
          await deleteConversationOnApi(conversationId, 'me');
          replaceConversationMessages(conversationId, []);
          show(t('toasts.chatCleared'), 'info');
        } catch {
          show(t('toasts.clearFailed'), 'error');
        }
      },
    });
  };

  return { isLeaving, leaveGroup, clearChat };
}
