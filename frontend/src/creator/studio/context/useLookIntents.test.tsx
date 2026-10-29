import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyDocument,
  type CreatorDocument,
  type CreatorLayer,
} from '../../core/projectStore/composition';
import { createMediaLayer } from './mediaBuilders';
import { useLookIntents, type UseLookIntents } from './useLookIntents';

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
      setDocumentState,
      pushHistory: vi.fn(),
      setIsDirty: vi.fn(),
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
