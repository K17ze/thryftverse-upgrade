/**
 * Whether a published Look's video can be brought onto this device, and what
 * stops it when it cannot.
 *
 * The decision is separated from the effect that uses it (
 * `services/publishedMediaSave`) so that the affordance a person is shown and
 * the action they get are decided by the same rules — a row that cannot be
 * honoured is a dead button, and a refusal with no name is a shrug.
 *
 * What the backend publishes for a video Look (routes/looks.ts):
 *   - `mediaUrl`      the rendition to play — an HLS ladder once a render ran
 *   - `downloadUrl`   the progressive object — the file that may be kept
 * `download_media_url` is written for renders and for original uploads, so an
 * older row can have a playable `mediaUrl` and nothing to keep.
 */
import type { LookApiItem } from '../../services/looksApi';
import { isAdaptivePlaylistUri } from '../../services/publishedMediaSave';

export type PublishedVideoSaveCause =
  /** This Look's primary media is not a video. */
  | 'not_video'
  /** The video is someone else's work; the in-app answers are Save and Repost. */
  | 'not_owner'
  /** There is no primary media to save. */
  | 'no_media'
  /** Only an adaptive playlist exists; a playlist is not a file to keep. */
  | 'playlist_only';

export type PublishedVideoSavePlan =
  | { ok: true; uri: string }
  | { ok: false; cause: PublishedVideoSaveCause };

export function planPublishedVideoSave(
  look: LookApiItem | null,
  isOwner: boolean,
): PublishedVideoSavePlan {
  if (!look) return { ok: false, cause: 'no_media' };
  if ((look.mediaType ?? 'image') !== 'video') return { ok: false, cause: 'not_video' };
  if (!isOwner) return { ok: false, cause: 'not_owner' };

  // The progressive object first. A playback rendition may be a playlist.
  const progressive = look.downloadUrl?.trim();
  const fallback = look.mediaUrl?.trim();
  const uri = progressive || fallback || '';
  if (!uri) return { ok: false, cause: 'no_media' };
  if (isAdaptivePlaylistUri(uri)) return { ok: false, cause: 'playlist_only' };

  return { ok: true, uri };
}
