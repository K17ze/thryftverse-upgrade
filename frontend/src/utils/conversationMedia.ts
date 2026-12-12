import type { Conversation, Message } from '../domain/conversation';
import { formatDaySeparator, localDayKey, parseServerDate } from './dateFormat';
import { isVideoUri } from './media';

/**
 * Shared-media (photos & videos grid) view-model helpers.
 *
 * The screen merges two sources of truth:
 *  - locally hydrated conversation messages (recent window), and
 *  - the server media index (`GET /chat/conversations/:id/media`) which
 *    reaches media that has scrolled out of the local cache.
 * These helpers keep that merge and the sender attribution honest and
 * unit-testable.
 */

export interface SharedMediaItem {
  id: string;
  mediaUri: string;
  isVideo: boolean;
  senderLabel: string;
  timestamp?: string;
  /** Poster still for videos whose mediaUri an image loader cannot decode. */
  thumbnailUri?: string;
}

export interface MediaSenderLabels {
  you: string;
  unknown: string;
}

/**
 * Resolve who sent a media message without inventing a name. The current
 * user maps to the localized "you"; any other participant resolves through
 * the server-provided participantProfiles; anything unresolvable falls back
 * to the generic placeholder — never a guessed name.
 */
export function resolveMediaSenderLabel(
  senderUserId: string | null | undefined,
  currentUserId: string | undefined,
  participantProfiles: Conversation['participantProfiles'],
  labels: MediaSenderLabels,
): string {
  if (!senderUserId) return labels.unknown;
  if (senderUserId === 'me' || (currentUserId && senderUserId === currentUserId)) {
    return labels.you;
  }
  const profile = participantProfiles?.find((p) => p.id === senderUserId);
  return profile?.displayName || profile?.username || labels.unknown;
}

/** Map a stored message to a grid item — only real attachments qualify. */
export function toLocalMediaItem(
  message: Message,
  currentUserId: string | undefined,
  participantProfiles: Conversation['participantProfiles'],
  labels: MediaSenderLabels,
): SharedMediaItem | null {
  if (!message.mediaUri) return null;
  return {
    id: message.id,
    mediaUri: message.mediaUri,
    isVideo: message.mediaType === 'video' || isVideoUri(message.mediaUri),
    senderLabel: resolveMediaSenderLabel(message.senderId, currentUserId, participantProfiles, labels),
    timestamp: message.timestamp,
    thumbnailUri: message.posterUri ?? undefined,
  };
}

export interface RemoteMediaPayloadItem {
  id: string;
  mediaUri: string;
  mediaType: 'image' | 'video' | 'document';
  posterUri?: string;
  senderUserId: string | null;
  createdAt: string;
}

/** Map a server media-index entry to a grid item; documents are excluded. */
export function toRemoteMediaItem(
  item: RemoteMediaPayloadItem,
  currentUserId: string | undefined,
  participantProfiles: Conversation['participantProfiles'],
  labels: MediaSenderLabels,
): SharedMediaItem | null {
  if (item.mediaType === 'document') return null;
  return {
    id: item.id,
    mediaUri: item.mediaUri,
    isVideo: item.mediaType === 'video' || isVideoUri(item.mediaUri),
    senderLabel: resolveMediaSenderLabel(item.senderUserId, currentUserId, participantProfiles, labels),
    timestamp: item.createdAt,
    thumbnailUri: item.posterUri,
  };
}

/**
 * Merge local + remote media, deduplicating by message id. Local wins so a
 * message whose poster/attribution the store already hydrated is not
 * regressed by the thinner index payload.
 *
 * The merged library is ordered newest-first here, once, because this is the
 * only place both sources are in scope at the same time — and they arrive in
 * opposite directions. The conversation store keeps messages oldest-first
 * because the thread itself renders inverted; the server media index is
 * keyset-paginated newest-first. Concatenating them produced a library that
 * changed direction at the seam: the oldest cached media, then the newest
 * server media. A grid with no single order cannot be grouped by date at all,
 * so the order is settled where the two sources meet.
 */
export function mergeMediaItems(local: SharedMediaItem[], remote: SharedMediaItem[]): SharedMediaItem[] {
  const seen = new Set(local.map((m) => m.id));
  const remoteOnly = remote.filter((m) => !seen.has(m.id));
  return sortMediaNewestFirst([...local, ...remoteOnly]);
}

/**
 * Order a media library newest-first.
 *
 * An item whose timestamp cannot be read is kept and placed after the dated
 * ones: media the user actually sent is real media even when its clock is
 * unreadable, and dropping it would hide a message the conversation still
 * holds. Undated items keep the order they arrived in.
 */
export function sortMediaNewestFirst(items: SharedMediaItem[]): SharedMediaItem[] {
  return items
    .map((item, index) => ({ item, index, at: mediaInstant(item) }))
    .sort((a, b) => {
      if (a.at === null && b.at === null) return a.index - b.index;
      if (a.at === null) return 1;
      if (b.at === null) return -1;
      return b.at - a.at || a.index - b.index;
    })
    .map((entry) => entry.item);
}

function mediaInstant(item: SharedMediaItem): number | null {
  const parsed = parseServerDate(item.timestamp ?? null);
  return parsed ? parsed.getTime() : null;
}

export interface MediaDaySection {
  /** The reader's calendar day, or '' for the section that has no date to claim. */
  dayKey: string;
  /**
   * A locale-aware day heading ("Today", "Thursday", "30 Oct") — or '' when the items
   * carry no readable timestamp. An empty label is not a missing translation:
   * it is the honest answer for media whose date cannot be read, and the
   * surface renders no heading rather than inventing one. It is the heading a
   * chat thread uses for the same day, because both are the same conversation
   * read at the same distance.
   */
  label: string;
  items: SharedMediaItem[];
}

/**
 * Split a media library into the day sections a person actually reads it in.
 *
 * A shared-media grid is a library, not a feed: the question is "the photo
 * from last month", and an undifferentiated grid of a hundred thumbnails
 * answers it only by scrolling. Grouping is also what makes the headings
 * truthful — a section header can only be written when the items in it belong
 * to the same day, which requires the single ordering `mergeMediaItems`
 * establishes.
 */
export function groupMediaByDay(items: SharedMediaItem[]): MediaDaySection[] {
  const sections: MediaDaySection[] = [];
  let currentKey: string | undefined;
  let current: MediaDaySection | undefined;

  for (const item of sortMediaNewestFirst(items)) {
    // The day is the date authority's definition (`localDayKey`), so a message
    // the chat thread counts as one day cannot land in another day here.
    const dayKey = localDayKey(item.timestamp ?? null);
    // Same key — including two undated items, whose key is both null.
    if (current && currentKey === (dayKey ?? '')) {
      current.items.push(item);
      continue;
    }
    current = {
      dayKey: dayKey ?? '',
      label: dayKey && item.timestamp ? formatDaySeparator(item.timestamp) : '',
      items: [item],
    };
    currentKey = current.dayKey;
    sections.push(current);
  }

  return sections;
}

/**
 * The list the grid renders: one entry per media item, with a full-width
 * heading at the start of every dated section. The grid gives a heading
 * `span = numColumns`; the media entries keep the default single-column span.
 */
export type MediaGridEntry =
  | { kind: 'heading'; key: string; label: string }
  | { kind: 'media'; key: string; item: SharedMediaItem };

export function buildMediaGridEntries(items: SharedMediaItem[]): MediaGridEntry[] {
  const entries: MediaGridEntry[] = [];
  for (const section of groupMediaByDay(items)) {
    if (section.label) {
      entries.push({ kind: 'heading', key: `day:${section.dayKey}`, label: section.label });
    }
    for (const item of section.items) {
      entries.push({ kind: 'media', key: item.id, item });
    }
  }
  return entries;
}
