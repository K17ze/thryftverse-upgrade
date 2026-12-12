/**
 * useEntryMediaSeeding — pending-flag lifecycle. The entry screen is
 * suppressed while `seedingPending` is true; a rejection anywhere in the
 * localize→seed chain must release the flag instead of wedging the entry
 * overlay over an unseeded document forever.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../projectStore/composition';
import { useEntryMediaSeeding } from './useEntryMediaSeeding';
import type { CreatorInitialMedia } from '../../../navigation/types';

const localizeEntryMedia = vi.fn(async (media: CreatorInitialMedia[]) => media);
vi.mock('./entryMediaLocalize', () => ({
  localizeEntryMedia: (media: CreatorInitialMedia[]) => localizeEntryMedia(media),
}));

async function mount(initialMedia: CreatorInitialMedia[]) {
  let pending = true;
  const entryDocument = createEmptyDocument('poster');
  let currentDocument = entryDocument;
  let failedMediaCount = 0;
  function Harness() {
    const [document, setDocumentState] = React.useState(() => entryDocument);
    currentDocument = document;
    const state = useEntryMediaSeeding({
      initialType: 'poster',
      initialMedia,
      entryDocument,
      currentDocument: document,
      setDocumentState,
      resetHistory: vi.fn(),
      setIsDirty: vi.fn(),
      commitDocument: vi.fn(),
      getDocumentRevision: () => 0,
    });
    pending = state.pending;
    failedMediaCount = state.failedMediaCount;
    return null;
  }
  await act(async () => { TestRenderer.create(<Harness />); });
  return { pending: () => pending, document: () => currentDocument, failedMediaCount: () => failedMediaCount };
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
    const seeded = await mount([{ id: 'b', uri: 'content://b', kind: 'image' }]);
    expect(seeded.pending()).toBe(false);
    expect(seeded.document().pages[0].layers[0]).toMatchObject({ type: 'media', payload: { mediaUri: 'content://b' } });
    expect(seeded.failedMediaCount()).toBe(1);
  });
});
