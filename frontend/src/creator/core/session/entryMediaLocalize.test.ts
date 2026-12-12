/**
 * entryMediaLocalize batch tests — the same-source dedup that keeps a
 * double-picked asset from writing two byte-identical copies.
 */
import { describe, expect, it, vi } from 'vitest';
import { localizeEntryMedia, type EntryLocalizableMedia } from './entryMediaLocalize';
import * as MediaLibrary from 'expo-media-library/legacy';

const copyAsync = vi.fn(async (_opts?: unknown) => {});
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  makeDirectoryAsync: vi.fn(async () => {}),
  copyAsync: (opts: unknown) => copyAsync(opts),
}));
vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => null),
}));

describe('localizeEntryMedia — same-source dedup', () => {
  it('shares one copy when the same content:// URI appears twice in a batch', async () => {
    copyAsync.mockClear();
    const media: EntryLocalizableMedia[] = [
      { id: 'a', uri: 'content://media/picker/photos/7', kind: 'image' as const, width: 100 },
      { id: 'b', uri: 'content://media/picker/photos/7', kind: 'image' as const, width: 200 },
      { id: 'c', uri: 'content://media/picker/photos/9', kind: 'image' as const },
    ];
    const [a, b, c] = await localizeEntryMedia(media);
    // One copy per distinct source — two unique URIs → two copies total.
    expect(copyAsync).toHaveBeenCalledTimes(2);
    // Both same-source picks carry the shared localized destination while
    // their per-pick fields stay independent.
    expect(a.uri).toMatch(/^file:\/\/\/app\/creator_entry\//);
    expect(b.uri).toBe(a.uri);
    expect(b.width).toBe(200);
    expect(c.uri).toMatch(/^file:\/\/\/app\/creator_entry\//);
    expect(c.uri).not.toBe(a.uri);
  });

  it('order and count are preserved even with duplicates', async () => {
    const media = [
      { uri: 'file:///app/documents/already-local.jpg', kind: 'image' as const },
      { uri: 'content://media/x', kind: 'image' as const },
      { uri: 'file:///app/documents/already-local.jpg', kind: 'image' as const },
      { uri: 'content://media/x', kind: 'image' as const },
    ];
    const out = await localizeEntryMedia(media);
    expect(out).toHaveLength(4);
    expect(out[0]!.uri).toBe('file:///app/documents/already-local.jpg');
    expect(out[2]!.uri).toBe(out[0]!.uri);
    expect(out[1]!.uri).toBe(out[3]!.uri);
  });

  it('promotes a camera capture from the purgeable cache into app-owned storage', async () => {
    // VisionCamera writes captures with saveToTemporaryFileAsync into the
    // cache directory — a sibling of the document directory, OS-purgeable.
    // The scheme alone must not prove ownership: the copy is what makes the
    // capture survive a cache eviction before the first autosave.
    copyAsync.mockClear();
    const [localized] = await localizeEntryMedia([
      { uri: 'file:///data/user/0/com.thryftverse/cache/VisionCamera/capture.jpg', kind: 'image' as const },
    ]);
    expect(copyAsync).toHaveBeenCalledWith(expect.objectContaining({
      from: 'file:///data/user/0/com.thryftverse/cache/VisionCamera/capture.jpg',
      to: expect.stringMatching(/^file:\/\/\/app\/creator_entry\/.+\.jpg$/),
    }));
    expect(localized!.uri).toContain('file:///app/creator_entry/');
  });

  it('leaves document-directory paths untouched — no copy call', async () => {
    copyAsync.mockClear();
    const out = await localizeEntryMedia([
      { uri: 'file:///app/creator_projects/p1/assets/a.jpg', kind: 'image' as const },
      { uri: 'file:///app/creator_entry/previous.jpg', kind: 'image' as const },
    ]);
    expect(copyAsync).not.toHaveBeenCalled();
    expect(out[0]!.uri).toBe('file:///app/creator_projects/p1/assets/a.jpg');
    expect(out[1]!.uri).toBe('file:///app/creator_entry/previous.jpg');
  });

  it('copies a Photos-managed file into app-owned storage', async () => {
    vi.mocked(MediaLibrary.getAssetInfoAsync).mockResolvedValueOnce({
      localUri: 'file:///photos/cache/temporary.jpg',
    } as never);
    copyAsync.mockClear();
    const [localized] = await localizeEntryMedia([
      { uri: 'ph://asset-id', kind: 'image' as const },
    ]);

    expect(copyAsync).toHaveBeenCalledWith(expect.objectContaining({
      from: 'file:///photos/cache/temporary.jpg',
    }));
    expect(localized!.uri).toContain('file:///app/creator_entry/');
    expect(localized!.uri).not.toBe('file:///photos/cache/temporary.jpg');
  });
});
