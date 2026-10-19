/**
 * Getting a published media file onto the device.
 *
 * The counterpart of `mediaUpload`. Once a Look or Poster is published the
 * backend hands back two renditions of the same thing: an adaptive HLS ladder,
 * which is something to *play*, and a progressive object, which is something
 * to *keep*. Only the second can go into a camera roll — saving an `.m3u8`
 * stores playlist text and looks like a video file until someone opens it.
 *
 * This module owns that rule and the device side-effects around it, so no
 * screen has to restate them. It reports what happened; the calling surface
 * decides what to say.
 */
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';

/** An HLS adaptive playlist, with or without query/fragment suffixes. */
const PLAYLIST_URI = /\.m3u8(\?|#|$)/i;

export function isAdaptivePlaylistUri(uri: string): boolean {
  return PLAYLIST_URI.test(uri);
}

export type PublishedFileSaveCause =
  /** Only an adaptive playlist is available. It is not a file anyone can keep. */
  | 'playlist_only'
  /** The person declined write access to the photo library. */
  | 'permission_denied'
  /** The file could not be fetched, or no cache directory was available. */
  | 'download_failed'
  /** The file arrived but the photo library refused it. */
  | 'library_write_failed';

export type PublishedFileSaveResult =
  | { ok: true; savedUri: string }
  | { ok: false; cause: PublishedFileSaveCause; detail?: string };

export interface SavePublishedFileRequest {
  /** The rendition the backend published for downloads. */
  uri: string;
  /** File name to write into the app cache, without a directory. */
  fileName: string;
}

/** A cache file name stays a name: no separators, no parent escapes. */
export function safeCacheName(fileName: string): string {
  const cleaned = fileName.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned : 'published-media';
}

export async function savePublishedFileToDevice({
  uri,
  fileName,
}: SavePublishedFileRequest): Promise<PublishedFileSaveResult> {
  if (!uri.trim()) return { ok: false, cause: 'download_failed', detail: 'no uri' };

  if (isAdaptivePlaylistUri(uri)) {
    // Attempting this would download a playlist and save it as a media file.
    return { ok: false, cause: 'playlist_only' };
  }

  let permission;
  try {
    permission = await MediaLibrary.requestPermissionsAsync(true);
  } catch (error) {
    return { ok: false, cause: 'permission_denied', detail: describe(error) };
  }
  if (!permission.granted) return { ok: false, cause: 'permission_denied' };

  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory) {
    return { ok: false, cause: 'download_failed', detail: 'no cache directory' };
  }

  const destination = `${cacheDirectory}${safeCacheName(fileName)}`;
  // The downloaded object is used exactly as the platform declares it; the only
  // thing taken from it is the local uri. A hand-written shape here would drift
  // from the module's own.
  let downloadError: unknown = null;
  const downloaded = await FileSystem.downloadAsync(uri, destination).catch((error: unknown) => {
    downloadError = error;
    return null;
  });
  if (downloadError) {
    return { ok: false, cause: 'download_failed', detail: describe(downloadError) };
  }
  if (!downloaded?.uri) {
    return { ok: false, cause: 'download_failed', detail: 'empty download' };
  }

  try {
    await MediaLibrary.saveToLibraryAsync(downloaded.uri);
  } catch (error) {
    return { ok: false, cause: 'library_write_failed', detail: describe(error) };
  }

  return { ok: true, savedUri: downloaded.uri };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
