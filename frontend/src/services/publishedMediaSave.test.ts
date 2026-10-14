/**
 * The rule about which published rendition may be kept, and the device
 * side-effects around it. These are the two things every surface that offers
 * "save this file" repeats, so they live in one place and are tested once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isAdaptivePlaylistUri,
  savePublishedFileToDevice,
} from './publishedMediaSave';

const device = vi.hoisted(() => ({
  cacheDirectory: 'file:///cache/' as string | null,
  downloadAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  saveToLibraryAsync: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => ({
  get cacheDirectory() { return device.cacheDirectory; },
  downloadAsync: device.downloadAsync,
}));

vi.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: device.requestPermissionsAsync,
  saveToLibraryAsync: device.saveToLibraryAsync,
}));

const PROGRESSIVE = 'https://cdn.example.com/renders/look-1/progressive.mp4';
const PLAYLIST = 'https://cdn.example.com/renders/look-1/index.m3u8';

function allowEverything() {
  device.cacheDirectory = 'file:///cache/';
  device.requestPermissionsAsync.mockResolvedValue({ granted: true });
  device.downloadAsync.mockImplementation(async (uri: string, destination: string) => ({
    uri: destination, status: 200, headers: {}, fields: {},
  }));
  device.saveToLibraryAsync.mockResolvedValue(undefined);
  return { uri: PROGRESSIVE, fileName: 'look-1.mp4' };
}

beforeEach(() => {
  device.downloadAsync.mockReset();
  device.requestPermissionsAsync.mockReset();
  device.saveToLibraryAsync.mockReset();
});

describe('isAdaptivePlaylistUri', () => {
  it('recognises a playlist, with or without a token or fragment', () => {
    expect(isAdaptivePlaylistUri(PLAYLIST)).toBe(true);
    expect(isAdaptivePlaylistUri(`${PLAYLIST}?token=abc`)).toBe(true);
    expect(isAdaptivePlaylistUri(`${PLAYLIST}#segment`)).toBe(true);
  });

  it('does not mistake a progressive file or a path segment for a playlist', () => {
    expect(isAdaptivePlaylistUri(PROGRESSIVE)).toBe(false);
    expect(isAdaptivePlaylistUri('https://cdn.example.com/m3u8/clip.mp4')).toBe(false);
    expect(isAdaptivePlaylistUri('https://cdn.example.com/clip.MP4')).toBe(false);
  });
});

describe('savePublishedFileToDevice', () => {
  it('downloads the progressive file and writes it to the photo library', async () => {
    const req = allowEverything();
    const result = await savePublishedFileToDevice(req);

    expect(result).toEqual({ ok: true, savedUri: 'file:///cache/look-1.mp4' });
    expect(device.requestPermissionsAsync).toHaveBeenCalledWith(true);
    expect(device.downloadAsync).toHaveBeenCalledWith(PROGRESSIVE, 'file:///cache/look-1.mp4');
    expect(device.saveToLibraryAsync).toHaveBeenCalledWith('file:///cache/look-1.mp4');
  });

  it('refuses an adaptive playlist without touching the device', async () => {
    const req = allowEverything();
    const result = await savePublishedFileToDevice({ ...req, uri: `${PLAYLIST}?token=abc` });

    expect(result).toEqual({ ok: false, cause: 'playlist_only' });
    // Saving a playlist stores text that is named like a video. Nothing should
    // be downloaded, and no permission should be asked for.
    expect(device.downloadAsync).not.toHaveBeenCalled();
    expect(device.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(device.saveToLibraryAsync).not.toHaveBeenCalled();
  });

  it('does not download when write access is refused', async () => {
    const req = allowEverything();
    device.requestPermissionsAsync.mockResolvedValue({ granted: false });

    expect(await savePublishedFileToDevice(req)).toEqual({ ok: false, cause: 'permission_denied' });
    expect(device.downloadAsync).not.toHaveBeenCalled();
    expect(device.saveToLibraryAsync).not.toHaveBeenCalled();
  });

  it('reports a permission prompt that itself fails', async () => {
    const req = allowEverything();
    device.requestPermissionsAsync.mockRejectedValue(new Error('service unavailable'));

    const result = await savePublishedFileToDevice(req);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cause).toBe('permission_denied');
      expect(result.detail).toContain('service unavailable');
    }
  });

  it('distinguishes a download that failed from a library that refused the file', async () => {
    const req = allowEverything();
    device.downloadAsync.mockRejectedValue(new Error('404'));
    const download = await savePublishedFileToDevice(req);
    expect(download.ok).toBe(false);
    if (!download.ok) expect(download.cause).toBe('download_failed');

    const req2 = allowEverything();
    device.saveToLibraryAsync.mockRejectedValue(new Error('write failed'));
    const library = await savePublishedFileToDevice(req2);
    expect(library.ok).toBe(false);
    if (!library.ok) {
      expect(library.cause).toBe('library_write_failed');
      expect(library.detail).toContain('write failed');
    }
    // The download really happened before the library refused it.
    expect(device.downloadAsync).toHaveBeenCalled();
  });

  it('does not pretend an empty download is a saved file', async () => {
    const req = allowEverything();
    device.downloadAsync.mockResolvedValue(null);

    const result = await savePublishedFileToDevice(req);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.cause).toBe('download_failed');
    expect(device.saveToLibraryAsync).not.toHaveBeenCalled();
  });

  it('fails honestly when no cache directory is available', async () => {
    const req = allowEverything();
    device.cacheDirectory = null;

    const result = await savePublishedFileToDevice(req);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cause).toBe('download_failed');
      expect(result.detail).toContain('cache');
    }
    expect(device.downloadAsync).not.toHaveBeenCalled();
  });

  it('keeps a cache file name inside the cache directory', async () => {
    allowEverything();
    await savePublishedFileToDevice({ uri: PROGRESSIVE, fileName: '../../escape/id/../look 1.mp4' });

    const destination = device.downloadAsync.mock.calls[0][1] as string;
    // Separators are gone, so nothing in the name can climb out of the cache.
    expect(destination).toBe('file:///cache/-..-escape-id-..-look-1.mp4');
    expect(destination.slice('file:///cache/'.length)).not.toContain('/');
  });

  it('falls back to a usable name rather than an empty one', async () => {
    allowEverything();
    await savePublishedFileToDevice({ uri: PROGRESSIVE, fileName: '...' });
    expect(device.downloadAsync.mock.calls[0][1]).toBe('file:///cache/published-media');
  });

  it('will not save an empty uri', async () => {
    allowEverything();
    const result = await savePublishedFileToDevice({ uri: '   ', fileName: 'look.mp4' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.cause).toBe('download_failed');
    expect(device.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});
