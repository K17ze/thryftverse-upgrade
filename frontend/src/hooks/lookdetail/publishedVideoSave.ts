/**
 * Whether a published video can be brought onto this device, and what stops it
 * when it cannot.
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
 * older row can have a playable `mediaUrl` and nothing to keep. The same pair
 * is published per carousel slide (`mediaUrls[]`), which is why the plan takes
 * a media source rather than a Look: the rules for keeping a video are the
 * rules for keeping the one you are looking at.
 */
import { isAdaptivePlaylistUri } from '../../services/publishedMediaSave';

export type PublishedVideoSaveCause =
  /** The media asked about is not a video. */
  | 'not_video'
  /** The video is someone else's work; the in-app answers are Save and Repost. */
  | 'not_owner'
  /** There is no media to save. */
  | 'no_media'
  /** Only an adaptive playlist exists; a playlist is not a file to keep. */
  | 'playlist_only';

export type PublishedVideoSavePlan =
  | { ok: true; uri: string }
  | { ok: false; cause: PublishedVideoSaveCause };

/** A video the app may be asked to keep: a Look's own media, or one slide of
 *  its carousel. Both carry a rendition to play and, when one exists, a
 *  progressive file. */
export interface PublishedVideoSource {
  mediaType?: 'image' | 'video';
  mediaUrl?: string | null;
  downloadUrl?: string | null;
}

export function planPublishedVideoSave(
  source: PublishedVideoSource | null,
  isOwner: boolean,
): PublishedVideoSavePlan {
  if (!source) return { ok: false, cause: 'no_media' };
  if ((source.mediaType ?? 'image') !== 'video') return { ok: false, cause: 'not_video' };
  if (!isOwner) return { ok: false, cause: 'not_owner' };

  // The progressive object first. A playback rendition may be a playlist.
  const progressive = source.downloadUrl?.trim();
  const fallback = source.mediaUrl?.trim();
  const uri = progressive || fallback || '';
  if (!uri) return { ok: false, cause: 'no_media' };
  if (isAdaptivePlaylistUri(uri)) return { ok: false, cause: 'playlist_only' };

  return { ok: true, uri };
}
