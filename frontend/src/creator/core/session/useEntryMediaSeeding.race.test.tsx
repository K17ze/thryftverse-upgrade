import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, type CreatorDocument } from '../projectStore/composition';
import { useEntryMediaSeeding } from './useEntryMediaSeeding';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { setAccountScope } from '../../../lib/accountScope';

const localizationResolvers: Array<(media: CreatorInitialMedia[]) => void> = [];
function resolveLocalization(media: CreatorInitialMedia[]) {
  const resolve = localizationResolvers.shift();
  if (!resolve) throw new Error('no pending localization');
  resolve(media);
}
vi.mock('./entryMediaLocalize', () => ({
  localizeEntryMedia: () => new Promise<CreatorInitialMedia[]>((resolve) => {
    localizationResolvers.push(resolve);
  }),
}));

describe('useEntryMediaSeeding async ownership', () => {
  beforeEach(() => { localizationResolvers.length = 0; setAccountScope('owner-a'); });
  it('does not seed over a draft that loads while media is localizing', async () => {
    const entryDocument = createEmptyDocument('poster');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    let document!: CreatorDocument;
    const resetHistory = vi.fn();
    const setIsDirty = vi.fn();
    let seedingState!: ReturnType<typeof useEntryMediaSeeding>;
    let setDocument!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
    function Harness() {
      const [current, update] = React.useState(() => entryDocument);
      document = current;
      setDocument = update;
      seedingState = useEntryMediaSeeding({
        initialType: 'poster',
        initialMedia,
        entryDocument,
        currentDocument: current,
        setDocumentState: update,
        resetHistory,
        setIsDirty,
        commitDocument: vi.fn(),
        getDocumentRevision: () => 0,
      });
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    // Same empty page shape as the seed target, but a distinct loaded draft.
    const draft = createEmptyDocument('poster');
    await act(async () => {
      // Queue a draft restore and resolve localization in one React batch.
      setDocument(draft);
      resolveLocalization([{ id: 'incoming', uri: 'content://incoming', kind: 'image' }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document).toBe(draft);
    expect(resetHistory).not.toHaveBeenCalled();
    expect(setIsDirty).not.toHaveBeenCalled();
    expect(seedingState.failedMediaCount).toBe(0);
    act(() => tree.unmount());
  });

  it('ignores localization completion after this editor unmounts', async () => {
    const setDocumentState = vi.fn();
    const entryDocument = createEmptyDocument('look');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    function Harness() {
      useEntryMediaSeeding({
        initialType: 'look',
        initialMedia,
        entryDocument,
        currentDocument: entryDocument,
        setDocumentState,
        resetHistory: vi.fn(),
        setIsDirty: vi.fn(),
        commitDocument: vi.fn(),
        getDocumentRevision: () => 0,
      });
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    act(() => tree.unmount());
    await act(async () => { resolveLocalization([{ id: 'incoming', uri: 'file:///localized.jpg', kind: 'image' }]); });
    expect(setDocumentState).not.toHaveBeenCalled();
  });

  it('does not seed media selected under an earlier account generation', async () => {
    const setDocumentState = vi.fn();
    const entryDocument = createEmptyDocument('look');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    function Harness() {
      useEntryMediaSeeding({
        initialType: 'look', initialMedia, entryDocument, currentDocument: entryDocument,
        setDocumentState, resetHistory: vi.fn(), setIsDirty: vi.fn(), commitDocument: vi.fn(), getDocumentRevision: () => 0,
      });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    setAccountScope('owner-b');
    setAccountScope('owner-a');
    await act(async () => { resolveLocalization([{ ...initialMedia[0], uri: 'file:///late-copy.jpg' }]); });
    expect(setDocumentState).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('clears pending when media props are removed during localization', async () => {
    const entryDocument = createEmptyDocument('poster');
    let document = entryDocument;
    let pending = false;
    let replaceMedia!: (media: CreatorInitialMedia[] | undefined) => void;
    function Harness() {
      const [media, setMedia] = React.useState<CreatorInitialMedia[] | undefined>([
        { id: 'incoming', uri: 'content://incoming', kind: 'image' },
      ]);
      const [current, setDocument] = React.useState(entryDocument);
      replaceMedia = setMedia;
      document = current;
      pending = useEntryMediaSeeding({
        initialType: 'poster',
        initialMedia: media,
        entryDocument,
        currentDocument: current,
        setDocumentState: setDocument,
        resetHistory: vi.fn(),
        setIsDirty: vi.fn(),
        commitDocument: vi.fn(),
        getDocumentRevision: () => 0,
      }).pending;
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    expect(pending).toBe(true);
    await act(async () => { replaceMedia(undefined); });
    expect(pending).toBe(false);
    await act(async () => {
      resolveLocalization([{ id: 'incoming', uri: 'file:///localized.jpg', kind: 'image' }]);
    });
    expect(document).toBe(entryDocument);
    act(() => tree.unmount());
  });

  it('does not apply a retry result after A→B→A document replacement', async () => {
    const entryDocument = createEmptyDocument('poster');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    let document = entryDocument;
    let updateDocument!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
    let revision = 0;
    let state!: ReturnType<typeof useEntryMediaSeeding>;
    const commitDocument = vi.fn();
    function Harness() {
      const [current, update] = React.useState(entryDocument);
      document = current;
      updateDocument = update;
      state = useEntryMediaSeeding({
        initialType: 'poster',
        initialMedia,
        entryDocument,
        currentDocument: current,
        setDocumentState: update,
        resetHistory: vi.fn(),
        setIsDirty: vi.fn(),
        commitDocument,
        getDocumentRevision: () => revision,
      });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    await act(async () => {
      resolveLocalization([{ id: 'incoming', uri: 'content://incoming', kind: 'image' }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const seededDocument = document;
    expect(seededDocument.pages[0]?.layers[0]?.type).toBe('media');
    expect(state.failedMediaCount).toBe(1);
    await act(async () => { void state.retryLocalization(); });

    const otherDocument = createEmptyDocument('poster');
    await act(async () => { revision++; updateDocument(otherDocument); });
    expect(state.failedMediaCount).toBe(0);
    await act(async () => { revision++; updateDocument(seededDocument); });
    await act(async () => {
      resolveLocalization([{ id: 'incoming', uri: 'file:///late-copy.jpg', kind: 'image' }]);
      await Promise.resolve();
    });

    expect(document).toBe(seededDocument);
    expect(commitDocument).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('preserves editor changes made while a localization retry is running', async () => {
    const entryDocument = createEmptyDocument('poster');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    let document = entryDocument;
    let updateDocument!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
    let state!: ReturnType<typeof useEntryMediaSeeding>;
    const commitDocument = vi.fn((next: CreatorDocument) => updateDocument(next));
    function Harness() {
      const [current, update] = React.useState(entryDocument);
      document = current;
      updateDocument = update;
      state = useEntryMediaSeeding({
        initialType: 'poster',
        initialMedia,
        entryDocument,
        currentDocument: current,
        setDocumentState: update,
        resetHistory: vi.fn(),
        setIsDirty: vi.fn(),
        commitDocument,
        getDocumentRevision: () => 0,
      });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    await act(async () => {
      resolveLocalization([{ id: 'incoming', uri: 'content://incoming', kind: 'image' }]);
      await Promise.resolve();
    });
    await act(async () => { void state.retryLocalization(); });
    await act(async () => {
      updateDocument((current) => ({
        ...current,
        metadata: { ...current.metadata, title: 'Edited during retry' },
      }));
    });
    await act(async () => {
      resolveLocalization([{ id: 'incoming', uri: 'file:///localized.jpg', kind: 'image' }]);
      await Promise.resolve();
    });

    expect(commitDocument).toHaveBeenCalledOnce();
    expect(document.metadata.title).toBe('Edited during retry');
    act(() => tree.unmount());
  });

  it('does not apply a retry result after an account switch', async () => {
    const entryDocument = createEmptyDocument('poster');
    const initialMedia: CreatorInitialMedia[] = [{ id: 'incoming', uri: 'content://incoming', kind: 'image' }];
    const commitDocument = vi.fn();
    let state!: ReturnType<typeof useEntryMediaSeeding>;
    function Harness() {
      const [document, setDocument] = React.useState(entryDocument);
      state = useEntryMediaSeeding({
        initialType: 'poster', initialMedia, entryDocument, currentDocument: document,
        setDocumentState: setDocument, resetHistory: vi.fn(), setIsDirty: vi.fn(),
        commitDocument, getDocumentRevision: () => 0,
      });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    await act(async () => { resolveLocalization(initialMedia); await Promise.resolve(); });
    expect(state.failedMediaCount).toBe(1);
    await act(async () => { void state.retryLocalization(); });
    setAccountScope('owner-b');
    setAccountScope('owner-a');
    await act(async () => { resolveLocalization([{ ...initialMedia[0], uri: 'file:///late-copy.jpg' }]); });
    expect(commitDocument).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('keeps recovery for remaining failed media when another layer is removed', async () => {
    const entryDocument = createEmptyDocument('poster');
    const initialMedia: CreatorInitialMedia[] = [
      { id: 'one', uri: 'content://one', kind: 'image' },
      { id: 'two', uri: 'content://two', kind: 'image' },
    ];
    let state!: ReturnType<typeof useEntryMediaSeeding>;
    let edit!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
    function Harness() {
      const [document, setDocument] = React.useState(entryDocument);
      edit = setDocument;
      state = useEntryMediaSeeding({
        initialType: 'poster', initialMedia, entryDocument, currentDocument: document,
        setDocumentState: setDocument, resetHistory: vi.fn(), setIsDirty: vi.fn(),
        commitDocument: vi.fn(), getDocumentRevision: () => 0,
      });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    await act(async () => { resolveLocalization(initialMedia); await Promise.resolve(); });
    expect(state.failedMediaCount).toBe(2);
    await act(async () => { edit(document => ({ ...document, pages: document.pages.slice(1) })); });
    expect(state.failedMediaCount).toBe(1);
    act(() => tree.unmount());
  });
});
