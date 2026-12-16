import type { Conversation, Message } from '../../domain';
import type { InboxSegment } from '../../hooks/inbox/types';
import { classifyConversation } from '../../utils/conversationClassification';
import type { InboxDeliveryStatus } from '../chat/InboxConversationRow';
import { formatActivityTimestamp } from '../../utils/dateFormat';

interface InboxFolderSelection {
  conversations: Conversation[];
  archivedIds: string[];
  requestIds: string[];
  segment: InboxSegment;
  searchQuery: string;
  currentUserId?: string;
  participantNames: ReadonlyMap<string, string>;
}

export function selectInboxConversations({
  conversations, archivedIds, requestIds, segment, searchQuery, currentUserId, participantNames,
}: InboxFolderSelection): Conversation[] {
  const query = searchQuery.trim().toLowerCase();
  const archived = new Set(archivedIds);
  const requests = new Set(requestIds);

  return conversations.filter((conversation) => {
    if (requests.has(conversation.id) !== (segment === 'requests')) return false;
    if (segment !== 'requests' && archived.has(conversation.id) !== (segment === 'archived')) return false;
    if (segment === 'unread' && !conversation.unread) return false;
    if (segment === 'groups' && conversation.type !== 'group') return false;
    if (segment === 'buying' && !classifyConversation(conversation, currentUserId).isBuying) return false;
    if (segment === 'selling' && !classifyConversation(conversation, currentUserId).isSelling) return false;
    if (!query) return true;

    const counterpartyId = conversation.participantIds?.find((id) => id !== 'me' && id !== currentUserId);
    const title = conversation.type === 'group'
      ? conversation.title ?? ''
      : (counterpartyId ? participantNames.get(counterpartyId) ?? '' : '');
    return [
      title,
      conversation.context?.listing?.title ?? '',
      conversation.lastMessage ?? '',
      ...conversation.messages.slice(-10).map((message) => message.text ?? message.systemTitle ?? ''),
    ].some((text) => text.toLowerCase().includes(query));
  }).sort((a, b) => {
    const byPin = Number(!!b.isPinned) - Number(!!a.isPinned);
    if (byPin) return byPin;
    const byUnread = Number(!!b.unread) - Number(!!a.unread);
    return byUnread || b.lastMessageTime.localeCompare(a.lastMessageTime);
  });
}

// Inbox timestamps arrive in mixed formats: ISO strings from the API and
// optimistic labels like "just now" written by local appends. Render a
// compact relative timestamp (time-of-day today, short date otherwise) and
// pass through any non-parseable label verbatim rather than showing nothing.
export function formatInboxTimestamp(value: string): string {
  if (!value) return '';
  return formatActivityTimestamp(value) || value;
}

// Delivery state is only shown when it is provable: the last stored message
// must be authored by the current user and carry a lifecycle status or read
// receipt. A synthetic preview row (system placeholder from the list fetch)
// or a message from the other participant yields no glyph — the row never
// claims "sent"/"read" for state it cannot verify.
export function deriveInboxDeliveryStatus(message?: Message): InboxDeliveryStatus | undefined {
  if (!message || message.sender !== 'me') return undefined;
  if (message.status === 'failed' || message.uploadStatus === 'failed') return 'failed';
  if (
    message.status === 'sending' ||
    message.status === 'reconciling' ||
    // Offline-queued is still an unconfirmed send — the row is in the
    // durable outbox waiting for the connection, not delivered.
    message.status === 'queued' ||
    message.status === 'draft' ||
    message.uploadStatus === 'uploading'
  ) {
    return 'sending';
  }
  if (message.readStatus === 'read') return 'read';
  if (message.readStatus === 'delivered') return 'delivered';
  return message.status === 'sent' ? 'sent' : undefined;
}
