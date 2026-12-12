/**
 * useEditGroupPermission — the edit-permission gate for the edit-group
 * screen. Managers short-circuit to 'allowed'; non-managers stay in
 * 'loading' until the server-reported settings capabilities resolve, so
 * the restricted state is never flashed at a member who can actually edit.
 * Extracted verbatim from EditGroupScreen.
 */

import { useCallback, useEffect, useState } from 'react';
import { fetchGroupSettingsFromApi } from '../../services/chatApi';
import type { Conversation } from '../../domain/conversation';

export type EditGroupPermission = 'loading' | 'allowed' | 'restricted' | 'error';

export function useEditGroupPermission(
  conversation: Conversation | undefined,
  conversationId: string,
  currentUserId: string | undefined
) {
  const role = currentUserId ? conversation?.memberRoles?.[currentUserId] : undefined;
  const isGroupManager = Boolean(
    currentUserId &&
      (conversation?.ownerId === currentUserId || role === 'owner' || role === 'admin')
  );
  const [editPermission, setEditPermission] = useState<EditGroupPermission>(
    isGroupManager ? 'allowed' : 'loading'
  );
  const [retryVersion, setRetryVersion] = useState(0);

  const retryPermissionCheck = useCallback(() => {
    setEditPermission('loading');
    setRetryVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    let active = true;
    if (isGroupManager) {
      setEditPermission('allowed');
      return () => {
        active = false;
      };
    }
    setEditPermission('loading');
    fetchGroupSettingsFromApi(conversationId)
      .then((snapshot) => {
        if (active) setEditPermission(snapshot.capabilities.canEditGroupInfo ? 'allowed' : 'restricted');
      })
      .catch(() => {
        if (active) setEditPermission('error');
      });
    return () => {
      active = false;
    };
  }, [conversationId, isGroupManager, retryVersion]);

  return {
    editPermission,
    canEditGroup: editPermission === 'allowed',
    retryPermissionCheck,
  };
}
