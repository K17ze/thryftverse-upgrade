import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyDocument,
  createMediaLayer,
  type CreatorDocument,
  type CreatorPage,
} from '../projectStore/composition';
import { MAX_PAGES } from './constants';
import { usePosterFrames, type UsePosterFrames } from './usePosterFrames';
import { localizeEntryMedia } from './entryMediaLocalize';

vi.mock('./entryMediaLocalize', () => ({
  localizeEntryMedia: vi.fn(async (media: Array<{ uri: string }>) => {
    await Promise.resolve();
    await Promise.resolve();
    return media.map((item) => ({ uri: item.uri }));
  }),
}));

// localizeEntryMedia reads expo-file-system / expo-media-library — mock
// them so the module loads in the test env. file:// URIs pass straight
// through without touching either API.
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  makeDirectoryAsync: vi.fn(async () => {}),
  copyAsync: vi.fn(async () => {}),
}));
vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => null),
}));

interface Harness {
  frames: () => UsePosterFrames;
  doc: () => CreatorDocument;
  setDoc: (next: CreatorDocument | ((prev: CreatorDocument) => CreatorDocument)) => void;
  setActivePageIndex: ReturnType<typeof vi.fn>;
  setSelectedLayerId: ReturnType<typeof vi.fn>;
  unmount: () => Promise<void>;
}

async function mount(initial: CreatorDocument): Promise<Harness> {
  let frames!: UsePosterFrames;
  let doc = initial;
  const setActivePageIndex = vi.fn();
  const setSelectedLayerId = vi.fn();
  let setDocumentState!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
  function Probe() {
    const [document, setDocState] = React.useState(initial);
    setDocumentState = setDocState;
    doc = document;
    const documentRef = React.useRef(document);
    documentRef.current = document;
    frames = usePosterFrames({
      document,
      documentRef,
      setDocumentState,
      pushHistory: vi.fn(),
      setIsDirty: vi.fn(),
      setActivePageIndex,
      setSelectedLayerId,
      reorderPages: vi.fn(),
    });
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe />); });
  return {
    frames: () => frames,
    doc: () => doc,
    setDoc: (next) => act(() => {
      setDocumentState((prev) => (typeof next === 'function' ? next(prev) : next));
    }),
    setActivePageIndex,
    setSelectedLayerId,
    unmount: async () => { await act(async () => { tree.unmount(); }); },
  };
}

const fullDoc = (): CreatorDocument => {
  const doc = createEmptyDocument('poster');
  const pages: CreatorPage[] = Array.from({ length: MAX_PAGES }, (_, i) => ({
    id: `page_${i}`,
    layers: [],
  }));
  return { ...doc, pages };
};

describe('usePosterFrames — addPosterFrame', () => {
  it('replaces the lone empty page and lands on it (index 0, not +1)', async () => {
    const h = await mount(createEmptyDocument('poster'));
    await act(async () => {
      h.frames().addPosterFrame({ id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    });
    expect(h.doc().pages).toHaveLength(1);
    expect(h.doc().pages[0].layers).toHaveLength(1);
    // The old +1 step pointed past the only page on the single-page
    // replace path — the nav target must stay inside the document.
    expect(h.setActivePageIndex).toHaveBeenCalledWith(0);
    await h.unmount();
  });

  it('is a no-op at the page cap — no write, no nav, no selection clear', async () => {
    const h = await mount(fullDoc());
    await act(async () => {
      h.frames().addPosterFrame({ id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    });
    expect(h.doc().pages).toHaveLength(MAX_PAGES);
    expect(h.setActivePageIndex).not.toHaveBeenCalled();
    expect(h.setSelectedLayerId).not.toHaveBeenCalled();
    await h.unmount();
  });

  it('is a no-op when the document stops being a poster mid-copy', async () => {
    const h = await mount(createEmptyDocument('poster'));
    h.frames().addPosterFrame({ id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    h.setDoc(createEmptyDocument('look'));
    await act(async () => { await Promise.resolve(); });
    expect(h.doc().type).toBe('look');
    expect(h.setActivePageIndex).not.toHaveBeenCalled();
    await h.unmount();
  });
});

describe('usePosterFrames — addPosterFrames / replacePosterFrameMedia', () => {
  it('keeps the latest frame replacement when localization resolves out of order', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    let resolveFirst!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    let resolveSecond!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    vi.mocked(localizeEntryMedia)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    h.frames().replacePosterFrameMedia(pageId, { id: 'first', uri: 'content://first.jpg', kind: 'image' });
    h.frames().replacePosterFrameMedia(pageId, { id: 'second', uri: 'content://second.jpg', kind: 'image' });
    await act(async () => {
      resolveSecond([{ uri: 'file:///second.jpg', kind: 'image' }]);
      await Promise.resolve();
    });
    await act(async () => {
      resolveFirst([{ uri: 'file:///first.jpg', kind: 'image' }]);
      await Promise.resolve();
    });

    const replacedLayer = h.doc().pages[0].layers[0];
    expect(h.doc().pages[0].layers).toHaveLength(1);
    expect(replacedLayer.type).toBe('media');
    if (replacedLayer.type === 'media') {
      expect(replacedLayer.payload.mediaUri).toBe('file:///second.jpg');
    }
    await h.unmount();
  });

  it('does not apply an import to a different poster document with a reused page id', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    h.frames().replacePosterFrameMedia(pageId, { id: 'a', uri: 'content://a.jpg', kind: 'image' });
    h.setDoc((prev) => ({ ...prev, id: 'replacement-document' }));
    await act(async () => { await Promise.resolve(); });
    expect(h.doc().id).toBe('replacement-document');
    expect(h.doc().pages[0].layers).toHaveLength(0);
    await h.unmount();
  });

  it('does not overwrite a newer frame source while the import is in flight', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    h.frames().replacePosterFrameMedia(pageId, { id: 'a', uri: 'content://stale.jpg', kind: 'image' });
    h.setDoc((prev) => ({
      ...prev,
      pages: [{ ...prev.pages[0], layers: [createMediaLayer({ uri: 'file:///newer.jpg', kind: 'image' })] }],
    }));
    await act(async () => { await Promise.resolve(); });
    const current = h.doc().pages[0].layers[0];
    expect(current.type).toBe('media');
    if (current.type === 'media') expect(current.payload.mediaUri).toBe('file:///newer.jpg');
    await h.unmount();
  });

  it('appends one page per imported asset', async () => {
    const h = await mount(createEmptyDocument('poster'));
    await act(async () => {
      h.frames().addPosterFrames([
        { id: 'a', uri: 'file:///a.jpg', kind: 'image' },
        { id: 'b', uri: 'file:///b.jpg', kind: 'image' },
      ]);
    });
    expect(h.doc().pages).toHaveLength(2);
    await h.unmount();
  });

  it('does not replace media after the provider unmounts mid-copy', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    h.frames().replacePosterFrameMedia(pageId, { id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    await h.unmount();
    await act(async () => { await Promise.resolve(); });
    // Unmounted harness — the state setter is unreachable; the assertion
    // is that no crash/rejection surfaced and nothing was written back.
    expect(h.doc().pages[0].layers).toHaveLength(0);
  });

  it('is a no-op when the target page is deleted before the copy resolves', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    h.frames().replacePosterFrameMedia(pageId, { id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    // The frame leaves the document while the copy is in flight — the
    // updater re-resolves by pageId inside `prev` and must not write.
    h.setDoc((prev) => ({ ...prev, pages: [] }));
    await act(async () => { await Promise.resolve(); });
    expect(h.doc().pages).toHaveLength(0);
    await h.unmount();
  });

  it('applies the replacement on the live document when nothing changed', async () => {
    const doc = createEmptyDocument('poster');
    const h = await mount(doc);
    const pageId = doc.pages[0].id;
    await act(async () => {
      h.frames().replacePosterFrameMedia(pageId, { id: 'a', uri: 'file:///a.jpg', kind: 'image' });
    });
    expect(h.doc().pages[0].layers).toHaveLength(1);
    expect(h.doc().pages[0].layers[0].type).toBe('media');
    await h.unmount();
  });
});
