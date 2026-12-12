/**
 * useGroupSendPermission — the owner of "may this member post in this group".
 *
 * A group's send policy is a server row: `settings.sendMessages` is 'admins' or
 * 'everyone', and an admin can change it from another device while the reader is
 * looking at the thread. So the capability is read from the settings snapshot
 * and then kept current from the settings event — never inferred from the
 * member's role alone, and never assumed to hold for the whole visit.
 *
 * Owners and admins are allowed without a fetch because the server permits them
 * unconditionally. Everyone else is unresolved until the row answers: a composer
 * that guesses either disables a control the reader is entitled to, or invites a
 * post the server is going to refuse. Both read as a broken app.
 */
import { useCallback, useEffect, useState } from 'react';

import {
  deriveCurrentRole,
  type GroupMemberRole,
} from '../../components/groupmembers/groupMembersViewModels';
import type { Conversation } from '../../domain/conversation';
import { fetchGroupSettingsFromApi } from '../../services/chatApi';
import { useChatGroupSettingsEvent } from '../../services/realtimeClient';

/**
 * 'loading' — the settings row has not answered yet.
 * 'unavailable' — it failed; the composer says so rather than guessing.
 */
export type GroupSendPermission = 'loading' | 'allowed' | 'restricted' | 'unavailable';

export interface UseGroupSendPermissionResult {
  /** The reader's role in this group, resolved through the members owner. */
  currentRole: GroupMemberRole | undefined;
  /** Owner or admin — the server's management tier, which also gates pins and @all. */
  isGroupManager: boolean;
  sendPermission: GroupSendPermission;
  canSendMessages: boolean;
  /** Re-read the settings row after a failed check. */
  retrySendPermissionCheck: () => void;
}

export function useGroupSendPermission({
  conversation,
  currentUserId,
  enabled,
}: {
  conversation: Conversation | undefined;
  currentUserId: string | undefined;
  /** False for a direct message, where no group policy applies. */
  enabled: boolean;
}): UseGroupSendPermissionResult {
  const conversationId = conversation?.id;
  const currentRole = enabled
    ? deriveCurrentRole(currentUserId, conversation?.ownerId, conversation?.memberRoles)
    : undefined;
  const isGroupManager = currentRole === 'owner' || currentRole === 'admin';

  const [sendPermission, setSendPermission] = useState<GroupSendPermission>('allowed');
  // A failed check is re-readable. The composer's recovery action re-runs the
  // fetch rather than asking the reader to leave the thread and come back.
  const [attempt, setAttempt] = useState(0);
  const retrySendPermissionCheck = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!enabled || isGroupManager) {
      setSendPermission('allowed');
      return;
    }
    if (!conversationId) {
      // No conversation row to ask. The composer stays open and truthful: the
      // screen that cannot find the group renders its own error state.
      setSendPermission('allowed');
      return;
    }
    let active = true;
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
  }, [attempt, conversationId, enabled, isGroupManager]);

  useChatGroupSettingsEvent(conversationId, (payload) => {
    if (!enabled) return;
    setSendPermission(
      isGroupManager || payload.settings.sendMessages === 'everyone' ? 'allowed' : 'restricted',
    );
  });

  return {
    currentRole,
    isGroupManager,
    sendPermission,
    // 'loading' is not a refusal. The policy has not been read yet, and the
    // server is the authority on the post itself. 'restricted' is the group's
    // own setting; 'unavailable' means this app could not read it — and says so
    // rather than putting a control in front of someone whose outcome it cannot
    // predict.
    canSendMessages:
      !enabled || sendPermission === 'allowed' || sendPermission === 'loading',
    retrySendPermissionCheck,
  };
}
