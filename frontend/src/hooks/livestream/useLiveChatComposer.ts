/**
 * useLiveChatComposer — chat input state and send for the live stream
 * viewer.
 *
 * Owns:
 * - Composer text state
 * - Authenticated send via the realtime chat contract — the message lands
 *   in the list through the chat subscription, not a local append.
 *
 * One case the subscription cannot cover: a message the content moderator
 * holds for review is stored, deliberately never broadcast to the room, and
 * reads back only for its author. The send response carries that row, so the
 * caller that owns the chat list is handed it — otherwise the viewer's message
 * would vanish with no trace and no explanation.
 */

import { useCallback, useState } from 'react';
import { useHaptic } from '../useHaptic';
import { useSignupWall } from '../useSignupWall';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sendStreamChatMessage, type LiveStreamChatMessage } from '../../services/liveShoppingApi';

export function useLiveChatComposer(
  sessionId: string,
  onHeldMessage?: (message: LiveStreamChatMessage) => void,
) {
  const haptic = useHaptic();
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const { t } = useAppTranslation('liveStreamViewer');

  const [chatInput, setChatInput] = useState('');

  const handleSendChat = useCallback(async () => {
    if (!chatInput.trim()) return;
    if (!requireAuth('message_seller')) return;
    const text = chatInput.trim();
    setChatInput('');
    haptic.light();
    try {
      const result = await sendStreamChatMessage(sessionId, text);
      // The backend wrapper resolves { success: false } on rejection
      // instead of throwing — a failed send must surface, not vanish.
      if (!result.success) {
        // Nothing was stored, so the typed text is still the only copy the
        // viewer has. Put it back unless they have started typing again.
        setChatInput((current) => (current.length === 0 ? text : current));
        show(t('toast.couldNotSend'), 'error');
        return;
      }
      // A held row is stored, belongs to this sender, and was never broadcast
      // to the room — the subscription will not deliver it. Hand it to the
      // owner of the chat list so the sender sees their own message, held.
      if (result.message?.moderationState === 'quarantined') {
        onHeldMessage?.(result.message);
      }
    } catch {
      setChatInput((current) => (current.length === 0 ? text : current));
      show(t('toast.couldNotSend'), 'error');
    }
  }, [chatInput, haptic, sessionId, show, requireAuth, t, onHeldMessage]);

  return { chatInput, setChatInput, handleSendChat };
}
