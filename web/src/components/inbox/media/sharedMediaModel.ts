import type { Conversation, Message } from '@/lib/contracts/domain';
import { isVideoUri } from '@/lib/utils/media';
import { senderLabelFor } from '../inboxModel';

export interface SharedMediaItem {
  id: string;
  uri: string;
  isVideo: boolean;
  senderLabel: string;
  timestamp?: string;
}

export const isLocalUri = (uri: string) =>
  uri.startsWith('blob:') || uri.startsWith('data:');

export function isMine(m: Message): boolean {
  return m.sender === 'me' || m.senderId === 'me';
}

/**
 * Whether a media row is the reader's own.
 *
 * The same rule the thread's bubbles use (chat-realtime.ts:69-71): a locally
 * attributed row says so itself, and a server row is the reader's when its
 * sender id is the reader's. An empty viewer id — a guest — matches nobody.
 * The default `'me'` is the fixture viewer id the inbox model already assumes
 * (`mosaicMembers`, `isMine`).
 */
export function isViewerMedia(
  row: { sender?: string; senderId?: string | null },
  viewerId = 'me',
): boolean {
  if (row.sender === 'me' || row.senderId === 'me') return true;
  return viewerId !== '' && !!row.senderId && row.senderId === viewerId;
}

/**
 * The name a media item carries.
 *
 * Both sources of this library used to answer this question differently. A
 * message the conversation store held resolved through the participant profiles
 * — "You", or the other person's name. The same message arriving through the
 * server media index was labelled `'Member'` for everyone, the reader included.
 * The lightbox said "You · 12 Nov" for one photo and "Member · 12 Nov" for the
 * next one from the same thread, and a group's own members became anonymous
 * strangers to each other. One question, one answer.
 */
export function mediaSenderLabel(
  c: Conversation,
  row: { sender?: string; senderId?: string | null },
  viewerId = 'me',
): string {
  if (isViewerMedia(row, viewerId)) return 'You';
  return senderLabelFor(c, row.senderId ?? '');
}

/**
 * sharedMediaItemFor — one Message → SharedMediaItem mapping for every
 * media surface (the info grid and the inline thread lightbox share it,
 * so a deleted message's payload can't survive in either).
 */
export function sharedMediaItemFor(
  c: Conversation,
  m: Message,
  viewerId?: string,
): SharedMediaItem | null {
  if (m.isDeleted) return null;
  if (!m.mediaUri) return null;
  return {
    id: m.id,
    uri: m.mediaUri,
    isVideo: m.mediaType === 'video' || isVideoUri(m.mediaUri),
    senderLabel: mediaSenderLabel(
      c,
      { sender: m.sender, senderId: m.senderId },
      viewerId ?? 'me',
    ),
    timestamp: m.timestamp,
  };
}

export function sharedMediaItemsFor(
  c: Conversation,
  viewerId?: string,
): SharedMediaItem[] {
  return (c.messages ?? [])
    .map((m) => sharedMediaItemFor(c, m, viewerId))
    .filter((x): x is SharedMediaItem => x !== null);
}

/** The row shape `GET /chat/conversations/:id/media` returns. */
export interface RemoteMediaRow {
  id: string;
  mediaUri: string;
  mediaType?: string;
  senderUserId?: string | null;
  createdAt?: string;
}

/**
 * A server media-index row, mapped. Documents are excluded from the media grid
 * on purpose — they render as document rows in the thread, and a document's
 * thumbnail in a photo grid is not the thing the person is looking for. The
 * sender is resolved from the row's own `senderUserId` through the same
 * resolver the local path uses.
 */
export function remoteMediaItemFor(
  c: Conversation,
  row: RemoteMediaRow,
  viewerId?: string,
): SharedMediaItem | null {
  if (row.mediaType === 'document') return null;
  if (!row.mediaUri) return null;
  return {
    id: row.id,
    uri: row.mediaUri,
    isVideo: row.mediaType === 'video' || isVideoUri(row.mediaUri),
    senderLabel: mediaSenderLabel(c, { senderId: row.senderUserId }, viewerId ?? 'me'),
    timestamp: row.createdAt,
  };
}

function mediaInstantMs(item: SharedMediaItem): number | null {
  if (!item.timestamp) return null;
  const at = new Date(item.timestamp).getTime();
  return Number.isFinite(at) ? at : null;
}

/**
 * Order a media library newest-first.
 *
 * An item whose timestamp cannot be read is kept and placed after the dated
 * ones: media the reader actually sent is real media even when its clock is
 * unreadable, and dropping it would hide a message the conversation still
 * holds. Undated items keep the order they arrived in.
 */
export function sortMediaNewestFirst(items: SharedMediaItem[]): SharedMediaItem[] {
  return items
    .map((item, index) => ({ item, index, at: mediaInstantMs(item) }))
    .sort((a, b) => {
      if (a.at === null && b.at === null) return a.index - b.index;
      if (a.at === null) return 1;
      if (b.at === null) return -1;
      return b.at - a.at || a.index - b.index;
    })
    .map((entry) => entry.item);
}

/**
 * Merge the local thread's media with the server media index, deduplicating by
 * message id, and settle the order here — the one place both sources are in
 * scope at once.
 *
 * They arrive in opposite directions: the conversation store keeps messages
 * oldest-first because the thread renders inverted, and the server index is
 * keyset-paginated newest-first. Concatenating them produced a library that
 * changed direction at the seam — the oldest cached media, then the newest
 * server media — which is not a library anyone can read by date.
 *
 * Local wins on an id collision: a message whose poster and attribution the
 * store already hydrated must not be regressed by the thinner index payload.
 * This is the same rule the native media library applies
 * (`frontend/src/utils/conversationMedia.ts`); the two clients show the same
 * conversation's media in the same order, under the same names.
 */
export function mergeSharedMedia(
  local: SharedMediaItem[],
  remote: SharedMediaItem[],
): SharedMediaItem[] {
  const byId = new Map<string, SharedMediaItem>();
  for (const item of local) byId.set(item.id, item);
  for (const item of remote) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return sortMediaNewestFirst([...byId.values()]);
}

export function formatStamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
