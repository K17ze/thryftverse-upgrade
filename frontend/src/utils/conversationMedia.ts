import type { Conversation, Message } from '../domain/conversation';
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
 */
export function mergeMediaItems(local: SharedMediaItem[], remote: SharedMediaItem[]): SharedMediaItem[] {
  const seen = new Set(local.map((m) => m.id));
  const remoteOnly = remote.filter((m) => !seen.has(m.id));
  return [...local, ...remoteOnly];
}
