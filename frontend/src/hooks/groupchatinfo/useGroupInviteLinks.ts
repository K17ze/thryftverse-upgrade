/**
 * useGroupInviteLinks — invite-link state and actions for the group
 * details screen: the locally created link, the active link fetched from
 * the server, and the generate / revoke / copy / share / quick-share
 * actions (with their toasts and haptics preserved verbatim).
 * Extracted verbatim from GroupChatInfoScreen.
 */

import { useEffect, useState } from 'react';
import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../useHaptic';
import {
  createGroupInviteLinkOnApi,
  fetchGroupInviteLinksOnApi,
  revokeGroupInviteLinkOnApi,
  type GroupInviteLink,
} from '../../services/chatApi';
import { parseApiError } from '../../lib/apiClient';
import type { GroupInfoConfirmSheetSetter } from './types';

export function useGroupInviteLinks({
  conversationId,
  canAddMembers,
  setConfirmSheet,
}: {
  conversationId: string;
  canAddMembers: boolean;
  setConfirmSheet: GroupInfoConfirmSheetSetter;
}) {
  const { show } = useToast();
  const { t } = useAppTranslation('groups');
  const haptic = useHaptic();

  const [isGeneratingInvite, setIsGeneratingInvite] = useState(false);
  const [inviteLink, setInviteLink] = useState<GroupInviteLink | null>(null);
  const [activeInviteSummary, setActiveInviteSummary] = useState<GroupInviteLink | null>(null);
  const displayedInviteSummary = inviteLink ?? activeInviteSummary;

  useEffect(() => {
    if (!canAddMembers) return;
    fetchGroupInviteLinksOnApi(conversationId)
      .then((links) =>
        setActiveInviteSummary(links.find((link) => !link.isExpired && !link.isRevoked) ?? null)
      )
      .catch(() => setActiveInviteSummary(null));
  }, [canAddMembers, conversationId]);

  const generateInviteLink = async () => {
    haptic.light();
    setIsGeneratingInvite(true);
    try {
      const link = await createGroupInviteLinkOnApi(conversationId, {
        expiresInHours: 72,
      });
      setInviteLink(link);
      setActiveInviteSummary(link);
      show(t('toasts.inviteCreated'), 'success');
    } catch (err) {
      show(parseApiError(err, t('toasts.createInviteFailed')).message, 'error');
    } finally {
      setIsGeneratingInvite(false);
    }
  };

  const revokeInviteLink = () => {
    const link = inviteLink ?? activeInviteSummary;
    if (!link?.id) return;
    setConfirmSheet({
      visible: true,
      title: t('confirm.revokeTitle'),
      message: t('confirm.revokeMessage'),
      confirmLabel: t('confirm.revokeLabel'),
      variant: 'danger',
      onConfirm: async () => {
        setConfirmSheet((state) => ({ ...state, visible: false }));
        try {
          await revokeGroupInviteLinkOnApi(conversationId, link.id);
          setInviteLink(null);
          setActiveInviteSummary(null);
          show(t('toasts.inviteRevoked'), 'info');
        } catch (error) {
          show(parseApiError(error, t('toasts.revokeInviteFailed')).message, 'error');
        }
      },
    });
  };

  const copyInviteLink = async () => {
    const link = inviteLink ?? activeInviteSummary;
    if (!link) return;
    haptic.light();
    try {
      await Clipboard.setStringAsync(link.inviteLink);
      show(t('toasts.inviteCopied'), 'success');
    } catch {
      show(t('toasts.copyFailed'), 'error');
    }
  };

  const shareInviteLink = async () => {
    const link = inviteLink ?? activeInviteSummary;
    if (!link) return;
    haptic.light();
    try {
      await Share.share({ message: link.inviteLink });
    } catch {
      // user cancelled
    }
  };

  const shareGroupInvite = async (groupTitle?: string) => {
    haptic.light();
    try {
      if (displayedInviteSummary) {
        await Share.share({
          message: `Join ${groupTitle || 'our group'} on Thryftverse: ${displayedInviteSummary.inviteLink}`,
        });
      } else {
        await Share.share({ message: `Join ${groupTitle || 'our group'} on Thryftverse!` });
      }
    } catch {
      // user cancelled
    }
  };

  return {
    displayedInviteSummary,
    isGeneratingInvite,
    generateInviteLink,
    revokeInviteLink,
    copyInviteLink,
    shareInviteLink,
    shareGroupInvite,
  };
}
