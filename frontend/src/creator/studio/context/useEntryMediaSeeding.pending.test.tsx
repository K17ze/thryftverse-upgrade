/**
 * useEntryMediaSeeding — pending-flag lifecycle. The entry screen is
 * suppressed while `seedingPending` is true; a rejection anywhere in the
 * localize→seed chain must release the flag instead of wedging the entry
 * overlay over an unseeded document forever.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { useEntryMediaSeeding } from './useEntryMediaSeeding';
import type { CreatorInitialMedia } from '../../../navigation/types';

const localizeEntryMedia = vi.fn(async (media: CreatorInitialMedia[]) => media);
vi.mock('./entryMediaLocalize', () => ({
  localizeEntryMedia: (media: CreatorInitialMedia[]) => localizeEntryMedia(media),
}));

async function mount(initialMedia: CreatorInitialMedia[]) {
  let pending = true;
  function Harness() {
    const [document, setDocumentState] = React.useState(() => createEmptyDocument('poster'));
    pending = useEntryMediaSeeding({
      initialType: 'poster',
      initialMedia,
      setDocumentState,
      resetHistory: vi.fn(),
      setIsDirty: vi.fn(),
    });
    return null;
  }
  await act(async () => { TestRenderer.create(<Harness />); });
  return { pending: () => pending };
}

const asset = (id: string): CreatorInitialMedia =>
  ({ id, uri: `file:///${id}.jpg`, kind: 'image' });

describe('useEntryMediaSeeding — seedingPending lifecycle', () => {
  it('clears the flag after a successful seed', async () => {
    const seeded = await mount([asset('a')]);
    expect(seeded.pending()).toBe(false);
  });

  it('clears the flag when the localize/seed chain rejects', async () => {
    localizeEntryMedia.mockRejectedValueOnce(new Error('localize crashed'));
    const seeded = await mount([asset('b')]);
    expect(seeded.pending()).toBe(false);
  });
});
