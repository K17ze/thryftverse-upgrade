import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyDocument,
  createMediaLayer,
  type CreatorDocument,
  type CreatorLayer,
} from '../projectStore/composition';
import { useLookIntents, type UseLookIntents } from './useLookIntents';
import { localizeEntryMedia } from './entryMediaLocalize';

vi.mock('./entryMediaLocalize', () => ({
  localizeEntryMedia: vi.fn(async (media: Array<{ uri: string }>) => {
    // Keep the async hop visible to tests that unmount before localization ends.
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

function docWithMediaLayer(id = 'media_1'): { doc: CreatorDocument; layer: CreatorLayer } {
  const doc = createEmptyDocument('look');
  const layer = createMediaLayer({ uri: 'file:///old.jpg', kind: 'image' }, { id });
  return {
    doc: { ...doc, pages: [{ ...doc.pages[0], layers: [layer] }] },
    layer,
  };
}

interface Harness {
  intents: () => UseLookIntents;
  doc: () => CreatorDocument;
  setDoc: (next: CreatorDocument | ((prev: CreatorDocument) => CreatorDocument)) => void;
  updateLayer: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  unmount: () => Promise<void>;
}

async function mount(initial: CreatorDocument): Promise<Harness> {
  let intents!: UseLookIntents;
  let doc = initial;
  const updateLayer = vi.fn();
  const addLayer = vi.fn(() => true);
  let setDocumentState!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
  function Probe() {
    const [document, setDocState] = React.useState(initial);
    setDocumentState = setDocState;
    doc = document;
    // Same live-mirror grammar as CreatorContext — documentRef.current
    // always holds the last committed document.
    const documentRef = React.useRef(document);
    documentRef.current = document;
    intents = useLookIntents({
      document,
      documentRef,
      addLayer,
      updateLayer,
    });
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe />); });
  return {
    intents: () => intents,
    doc: () => doc,
    setDoc: (next) => act(() => {
      setDocumentState((prev) => (typeof next === 'function' ? next(prev) : next));
    }),
    updateLayer,
    addLayer,
    unmount: async () => { await act(async () => { tree.unmount(); }); },
  };
}

const swap = (h: Harness, layerId: string) =>
  h.intents().swapLookAsset(layerId, { mediaUri: 'file:///new.jpg' });

describe('useLookIntents — swapLookAsset failure surface', () => {
  it('does not let a slower earlier replacement overwrite the latest selection', async () => {
    const { doc, layer } = docWithMediaLayer();
    if (layer.type !== 'media') throw new Error('Expected media layer');
    const h = await mount(doc);
    let resolveFirst!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    let resolveSecond!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    vi.mocked(localizeEntryMedia)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    h.intents().swapLookAsset(layer.id, { mediaUri: 'content://first.jpg' });
    h.intents().swapLookAsset(layer.id, { mediaUri: 'content://second.jpg' });
    await act(async () => {
      resolveSecond([{ uri: 'file:///second.jpg', kind: 'image' }]);
      await Promise.resolve();
    });
    await act(async () => {
      resolveFirst([{ uri: 'file:///first.jpg', kind: 'image' }]);
      await Promise.resolve();
    });

    expect(h.updateLayer).toHaveBeenCalledTimes(1);
    expect(h.updateLayer.mock.calls[0][1].payload?.mediaUri).toBe('file:///second.jpg');
    await h.unmount();
  });

  it('applies the swap to the live layer when nothing changed mid-copy', async () => {
    const { doc, layer } = docWithMediaLayer();
    const h = await mount(doc);
    await act(async () => { swap(h, layer.id); });
    expect(h.updateLayer).toHaveBeenCalledTimes(1);
    const [id, updates, label] = h.updateLayer.mock.calls[0];
    expect(id).toBe(layer.id);
    expect(label).toBe('Swap asset');
    expect(updates.payload.mediaUri).toBe('file:///new.jpg');
    await h.unmount();
  });

  it('is a no-op when the layer is deleted before the localize hop resolves', async () => {
    const { doc, layer } = docWithMediaLayer();
    const h = await mount(doc);
    swap(h, layer.id);
    // The layer leaves the document while the copy is in flight — the
    // continuation must not resurrect it or write to a gone id.
    h.setDoc((prev) => ({ ...prev, pages: [{ ...prev.pages[0], layers: [] }] }));
    await act(async () => { await Promise.resolve(); });
    expect(h.updateLayer).not.toHaveBeenCalled();
    expect(h.doc().pages[0].layers).toHaveLength(0);
    await h.unmount();
  });

  it('is a no-op when the document is no longer a look by resolve time', async () => {
    const { doc, layer } = docWithMediaLayer();
    const h = await mount(doc);
    swap(h, layer.id);
    h.setDoc(createEmptyDocument('poster'));
    await act(async () => { await Promise.resolve(); });
    expect(h.updateLayer).not.toHaveBeenCalled();
    await h.unmount();
  });

  it('does not apply a replacement to a different look document with the same layer id', async () => {
    const { doc, layer } = docWithMediaLayer();
    const h = await mount(doc);
    h.intents().swapLookAsset(layer.id, { mediaUri: 'content://new.jpg' });
    h.setDoc((prev) => ({ ...prev, id: 'replacement-document' }));
    await act(async () => { await Promise.resolve(); });
    expect(h.doc().id).toBe('replacement-document');
    expect(h.updateLayer).not.toHaveBeenCalled();
    await h.unmount();
  });

  it('does not overwrite a newer source change made while the import is in flight', async () => {
    const { doc, layer } = docWithMediaLayer();
    if (layer.type !== 'media') throw new Error('Expected media layer');
    const h = await mount(doc);
    h.intents().swapLookAsset(layer.id, { mediaUri: 'content://stale.jpg' });
    h.setDoc((prev) => ({
      ...prev,
      pages: [{ ...prev.pages[0], layers: [{ ...layer, payload: { ...layer.payload, mediaUri: 'file:///newer.jpg' } }] }],
    }));
    await act(async () => { await Promise.resolve(); });
    expect(h.updateLayer).not.toHaveBeenCalled();
    await h.unmount();
  });

  it('never touches state after the provider unmounts mid-copy', async () => {
    const { doc, layer } = docWithMediaLayer();
    const h = await mount(doc);
    swap(h, layer.id);
    await h.unmount();
    await act(async () => { await Promise.resolve(); });
    expect(h.updateLayer).not.toHaveBeenCalled();
  });
});

describe('useLookIntents — addLookCutout failure surface', () => {
  it('adds the localized cutout layer on the live document', async () => {
    const h = await mount(createEmptyDocument('look'));
    await act(async () => {
      h.intents().addLookCutout({ mediaUri: 'file:///cutout.png' });
    });
    expect(h.addLayer).toHaveBeenCalledTimes(1);
    const [layer] = h.addLayer.mock.calls[0];
    expect(layer.payload.mediaUri).toBe('file:///cutout.png');
    await h.unmount();
  });

  it('does not add after unmount', async () => {
    const h = await mount(createEmptyDocument('look'));
    h.intents().addLookCutout({ mediaUri: 'file:///cutout.png' });
    await h.unmount();
    await act(async () => { await Promise.resolve(); });
    expect(h.addLayer).not.toHaveBeenCalled();
  });
});
