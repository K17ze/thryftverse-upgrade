import { useCallback, useState } from 'react';

import type { SupportConversation } from '../../contracts/support';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  requestSupportHandoff,
  confirmSupportResolution,
  submitSupportFeedback } from '../../services/supportConversationApi';

interface UseSupportConversationActionsOptions {
  conversationId: string;
  conversation: SupportConversation | null;
  setConversation: React.Dispatch<React.SetStateAction<SupportConversation | null>>;
  show: (msg: string, type: 'success' | 'error' | 'info') => void;
  haptic: { light: () => void; medium: () => void };
}

/**
 * useSupportConversationActions — owns the non-message actions on a
 * support conversation: human handoff request, resolution confirmation
 * (which also arms the feedback prompt on resolve), and the
 * helpful/unhelpful feedback submission.
 */
export function useSupportConversationActions({
  conversationId,
  conversation,
  setConversation,
  show,
  haptic }: UseSupportConversationActionsOptions) {
  const { t } = useAppTranslation('support');
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  // Set once a resolution-confirmation call succeeds. The route keeps the
  // conversation in 'resolved' regardless of the answer, so without this
  // the banner would re-ask "Did this resolve your issue?" forever.
  const [resolutionAnswered, setResolutionAnswered] = useState(false);

  // ── Request handoff ──
  const handleHandoff = useCallback(async () => {
    if (!conversation || isHandingOff) return;
    setIsHandingOff(true);
    haptic.medium();
    try {
      await requestSupportHandoff(conversationId, t('conversation.handoffReason'));
      // createHandoff transitions ownership to 'human_queued' server-side.
      setConversation(prev => prev ? { ...prev, ownershipState: 'human_queued' } : prev);
      show(t('conversation.handoffQueued'), 'info');
    } catch {
      show(t('conversation.handoffError'), 'error');
    } finally {
      setIsHandingOff(false);
    }
  }, [conversation, conversationId, isHandingOff, haptic, show, setConversation, t]);

  // ── Confirm resolution ──
  const handleConfirmResolution = useCallback(async (resolved: boolean) => {
    if (!conversation || isConfirming) return;
    setIsConfirming(true);
    haptic.medium();
    try {
      // The route returns the authoritative updated conversation — render
      // that ownership state rather than guessing the transition locally.
      const updated = await confirmSupportResolution(conversationId, resolved);
      setConversation(updated);
      setResolutionAnswered(true);
      if (resolved) {
        setShowFeedback(true);
        show(t('conversation.resolvedMarked'), 'success');
      } else {
        show(t('conversation.continueHelp'), 'info');
      }
    } catch {
      show(t('conversation.resolutionError'), 'error');
    } finally {
      setIsConfirming(false);
    }
  }, [conversation, conversationId, isConfirming, haptic, show, setConversation, t]);

  // ── Submit feedback ──
  const handleFeedback = useCallback(async (rating: 'helpful' | 'unhelpful') => {
    haptic.light();
    try {
      await submitSupportFeedback(conversationId, rating);
      setShowFeedback(false);
      show(t('conversation.feedbackThanks'), 'success');
    } catch {
      show(t('conversation.feedbackError'), 'error');
    }
  }, [conversationId, haptic, show, t]);

  return {
    isHandingOff,
    handleHandoff,
    showFeedback,
    resolutionAnswered,
    isConfirming,
    handleConfirmResolution,
    handleFeedback };
}
