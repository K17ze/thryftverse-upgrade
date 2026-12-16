/**
 * pushChatReply — the iOS notification "Reply" action's send path.
 *
 * The action (App.tsx's 'message' category) carries a `textInput`, so the OS
 * collects the user's text and delivers it on the response as `userText`.
 * This module performs the send with the SAME grammar the chat composer owns
 * (useConversationMessages.sendMessage): a stable `clientMessageId` generated
 * before the first attempt and reused on every retry, an optimistic store row
 * that names the truth while the outcome is unknown, terminal refusals
 * (400 scam block / 403 block-or-membership-loss) settled as failed, and an
 * unknown outcome durably enqueued to the chat outbox (bd9aa2c0) so the
 * drain replays it with the same id instead of the app inventing a success.
 *
 * It exists apart from the composer hook because a notification reply runs
 * outside React — the app may be backgrounded or cold-starting from the
 * tap — yet it must not fork the send grammar: one clientMessageId contract,
 * one outbox, one settlement path. The optimistic append is a no-op when the
 * conversation is not in the store yet (cold start); the thread refetch
 * reconciles by clientMessageId either way, so nothing is fabricated and
 * nothing is lost.
 */
import { createStableId, makeStableId } from '../utils/createStableId';
import { sendConversationMessageOnApi } from './chatApi';
import { enqueueChatMessage, isDeviceOffline } from './chatOutbox';
import { ApiRequestError } from '../lib/apiClient';
import { useStore } from '../store/useStore';

/**
 * What the device knows about the reply after the attempt:
 *  - 'sent'        — the server confirmed (or replayed) the message.
 *  - 'failed'      — a terminal refusal; retrying can never succeed.
 *  - 'queued'      — the device is offline; the message is durably enqueued
 *                    and waits for the connection (the send never left).
 *  - 'reconciling' — the outcome is genuinely unknown (link up, no reply);
 *                    the message is durably enqueued for idempotent replay.
 */
export type PushChatReplyOutcome = 'sent' | 'failed' | 'queued' | 'reconciling';

/**
 * Send a reply typed on a chat push notification.
 *
 * Precondition: `conversationId` and a non-empty `text` — the caller
 * (usePushNotificationTap) has already resolved both from the response and
 * degrades to navigation when either is missing, so this function never
 * sends on the user's behalf without their text.
 */
export async function sendPushChatReply(
  conversationId: string,
  text: string,
): Promise<PushChatReplyOutcome> {
  const trimmed = text.trim();
  if (!conversationId || !trimmed) {
    // Guarded by the caller; a call that slips past here sends nothing and
    // claims nothing.
    return 'failed';
  }

  const store = useStore.getState();
  const clientMessageId = createStableId('cmsg');
  const localId = makeStableId('msg', 7);
  const sentAt = new Date().toISOString();

  // Optimistic row — the same lifecycle fields the composer persists, so an
  // open thread shows "Sending" and a later settlement (here, or the outbox
  // drain's) patches it in place by clientMessageId.
  store.appendConversationMessage(conversationId, {
    id: localId,
    senderId: store.currentUser?.id ?? 'me',
    text: trimmed,
    timestamp: sentAt,
    date: sentAt,
    type: 'text',
    sender: 'me',
    status: 'sending',
    clientMessageId,
  });

  try {
    const serverMsg = await sendConversationMessageOnApi(
      conversationId,
      trimmed,
      undefined,
      clientMessageId,
      undefined,
      store.currentUser?.id,
    );
    useStore.getState().patchConversationMessage(
      conversationId,
      { clientMessageId },
      {
        id: serverMsg.id,
        status: 'sent',
        readStatus: 'sent',
        date: serverMsg.date,
        moderationState: serverMsg.moderationState,
      },
    );
    return 'sent';
  } catch (error: unknown) {
    // Terminal refusals — never reconciling, never outbox-queued. Retrying a
    // scam block or a revoked-membership send can never succeed.
    if (error instanceof ApiRequestError && (error.status === 400 || error.status === 403)) {
      useStore.getState().patchConversationMessage(
        conversationId,
        { clientMessageId },
        { status: 'failed' },
      );
      return 'failed';
    }
    // Unknown outcome — the send may or may not have landed. The outbox
    // grammar: durably enqueue with the SAME clientMessageId so the drain
    // replays it idempotently, and the row's status names what the device
    // knows (offline → queued, link up → reconciling). Never a success.
    const pendingStatus: PushChatReplyOutcome = (await isDeviceOffline()) ? 'queued' : 'reconciling';
    useStore.getState().patchConversationMessage(
      conversationId,
      { clientMessageId },
      { status: pendingStatus },
    );
    // The enqueue itself is best-effort (the composer guards it the same
    // way): a failure here must not reject the caller's fire-and-forget —
    // the reported outcome still names what the device knows about the
    // SEND, which is the unknown-outcome truth either way.
    await enqueueChatMessage({
      conversationId,
      clientMessageId,
      text: trimmed,
    }).catch(() => undefined);
    return pendingStatus;
  }
}