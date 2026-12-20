/**
 * Chat push identity — the one grammar every chat-family fan-out follows.
 *
 * Four sites queue a `chat_message` notification: the message send
 * (routes/chat.ts), the DM-created signal, the group-added signal, and the
 * secure-message send (routes/secureMessages.ts). Before this module they
 * spelled the same claim four ways — "New message" with no sender, "Someone
 * started a conversation with you.", a bare group name. They now share one
 * contract, first landed for message pushes (e8010dc41) and extended here
 * to the whole family:
 *
 *  - The push TITLE carries the sender's identity (display name → username →
 *    neutral 'Someone'), resolved once per fan-out, not per recipient. The
 *    title is what survives the lock-screen preview policy: 'sender_only'
 *    keeps it and replaces the body, so identity survives every policy
 *    except 'hidden'.
 *  - The fan-out passes `actorUserId` + the sender's avatar as `imageUrl` —
 *    the streaming live_started convention. queueUserNotification persists
 *    both on the event row, and the in-app feed resolves the actor's live
 *    name/avatar from `actor_user_id`, so the queued row is the anchor.
 *  - The push BODY carries the message preview when the event has message
 *    content (gated server-side by the recipient's per-category preview
 *    preference in pushHandler); events with no message content — DM
 *    created, group added — carry an honest description of the event
 *    instead, never a fabricated preview.
 */

import type { Pool } from 'pg';

type DbQueryable = Pick<Pool, 'query'>;

/**
 * The sender identity a chat fan-out stamps on its notification: the label
 * for the title and the avatar for imageUrl. 'Someone' is the neutral
 * fallback when the users row is missing — a label the record cannot
 * support is never invented.
 */
export async function resolveChatPushSender(
  db: DbQueryable,
  userId: string,
): Promise<{ label: string; avatar: string | null }> {
  const result = await db.query<{
    display_name: string | null;
    username: string;
    avatar: string | null;
  }>(
    `SELECT display_name, username, avatar FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  const row = result.rows[0];
  return {
    label: row
      ? row.display_name?.trim() || row.username?.trim() || 'Someone'
      : 'Someone',
    avatar: row?.avatar ?? null,
  };
}

/**
 * Lock-screen preview for a chat message push.
 *
 * The push title carries the sender's name (see `resolveChatPushSender`) and
 * the body carries a preview of the message — the same content-in-body shape
 * the support-thread notifications use (`operatorSupport.ts` slices message
 * bodies into the notification body). Whether the preview is actually
 * displayed is NOT decided here: `pushHandler` projects the queued title/body
 * through the recipient's per-category preview preference ('full' shows the
 * preview, 'sender_only' keeps the title and replaces the body, 'hidden'
 * replaces both), so this builder only has to produce honest content.
 *
 * Messages without text (media-only, voice, document, poll-without-question)
 * have no previewable body — the honest fallback names the message type
 * instead of pretending content exists.
 */
/**
 * The honest preview when a message has no previewable content — and, since
 * wave 98, the preview a RECEIVER whose muted words the message hits gets
 * instead of the content: the notification still says who wrote (the title
 * carries it), but the lock screen never previews muted content.
 */
export const CHAT_PUSH_NEUTRAL_BODY = 'New message';

export function buildChatPushPreview(input: {
  bodyText: string;
  messageType: 'text' | 'image' | 'video' | 'voice' | 'document' | 'poll';
  pollQuestion?: string | null;
}): string {
  // One line, capped at the 200-char convention the support-thread fan-out
  // uses — a lock-screen line is a preview, not the message.
  const collapseAndCap = (value: string): string => {
    const single = value.replace(/\s+/g, ' ').trim();
    return single.length > 200 ? `${single.slice(0, 197)}…` : single;
  };
  const text = collapseAndCap(input.bodyText);
  if (text) return text;
  switch (input.messageType) {
    case 'image':
      return 'Sent a photo';
    case 'video':
      return 'Sent a video';
    case 'voice':
      return 'Sent a voice message';
    case 'document':
      return 'Sent a document';
    case 'poll': {
      const question = collapseAndCap(input.pollQuestion ?? '');
      return question ? `Poll: ${question}` : 'Sent a poll';
    }
    default:
      return CHAT_PUSH_NEUTRAL_BODY;
  }
}