/**
 * entryMediaLocalize batch tests — the same-source dedup that keeps a
 * double-picked asset from writing two byte-identical copies.
 */
import { describe, expect, it, vi } from 'vitest';
import { localizeEntryMedia, type EntryLocalizableMedia } from './entryMediaLocalize';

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
      { uri: 'file:///already-local.jpg', kind: 'image' as const },
      { uri: 'content://media/x', kind: 'image' as const },
      { uri: 'file:///already-local.jpg', kind: 'image' as const },
      { uri: 'content://media/x', kind: 'image' as const },
    ];
    const out = await localizeEntryMedia(media);
    expect(out).toHaveLength(4);
    expect(out[0]!.uri).toBe('file:///already-local.jpg');
    expect(out[2]!.uri).toBe(out[0]!.uri);
    expect(out[1]!.uri).toBe(out[3]!.uri);
  });
});
