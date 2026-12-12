import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, createMediaLayer, type CreatorDocument } from '../../core/projectStore/composition';
import { localizeEntryMedia } from '../../core/session/entryMediaLocalize';
import { usePosterLayerEditFlow, type PosterLayerEditFlow } from './usePosterLayerEditFlow';

vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));
vi.mock('../../core/session/entryMediaLocalize', () => ({
  localizeEntryMedia: vi.fn(async (media: Array<{ uri: string; kind: 'image' | 'video' }>) => media.map((asset) => ({
    ...asset,
    uri: asset.uri.replace('content://', 'file:///localized/'),
  }))),
}));

interface Harness {
  edit: () => PosterLayerEditFlow;
  setDoc: (next: CreatorDocument | ((prev: CreatorDocument) => CreatorDocument)) => void;
  updateLayerOnPage: ReturnType<typeof vi.fn>;
  unmount: () => void;
}

function mount(initial: CreatorDocument): Harness {
  let edit!: PosterLayerEditFlow;
  let setDocument!: React.Dispatch<React.SetStateAction<CreatorDocument>>;
  const updateLayerOnPage = vi.fn();
  const addLayer = vi.fn(() => true);
  function Probe() {
    const [document, setDoc] = React.useState(initial);
    setDocument = setDoc;
    edit = usePosterLayerEditFlow({
      document,
      updateLayerOnPage,
      addLayer,
      setEditingTextLayerId: vi.fn(),
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    edit: () => edit,
    setDoc: (next) => act(() => {
      setDocument((prev) => typeof next === 'function' ? next(prev) : next);
    }),
    updateLayerOnPage,
    unmount: () => act(() => renderer.unmount()),
  };
}

function posterWithMedia(uri = 'file:///old.jpg'): CreatorDocument {
  const doc = createEmptyDocument('poster');
  const media = createMediaLayer({ uri, kind: 'image' }, { id: 'media-target' });
  return { ...doc, pages: [{ ...doc.pages[0], layers: [media] }] };
}

describe('usePosterLayerEditFlow live edit target', () => {
  it('commits a picker replacement against the live layer and its original page once', async () => {
    const doc = posterWithMedia();
    const target = doc.pages[0].layers[0];
    if (target.type !== 'media') throw new Error('Expected media layer');
    const h = mount(doc);
    act(() => { h.edit().handleEditLayer(target); });
    const pickerCallback = h.edit().handlePickerAddLayer;
    const moved = { ...target, x: 0.24, y: 0.72, rotation: 19, zIndex: 8 };
    h.setDoc((prev) => ({ ...prev, pages: [{ ...prev.pages[0], layers: [moved] }] }));

    const replacement = createMediaLayer({ uri: 'content://replacement.mp4', kind: 'video', durationMs: 4200 });
    await act(async () => { await pickerCallback(replacement); });

    expect(h.updateLayerOnPage).toHaveBeenCalledTimes(1);
    expect(h.updateLayerOnPage.mock.calls[0][0]).toBe(0);
    expect(h.updateLayerOnPage.mock.calls[0][1]).toBe(target.id);
    const updates = h.updateLayerOnPage.mock.calls[0][2];
    expect(updates).toMatchObject({ x: 0.24, y: 0.72, rotation: 19, zIndex: 8 });
    expect(updates.payload?.mediaUri).toBe('file:///localized/replacement.mp4');
    expect(localizeEntryMedia).toHaveBeenCalledWith([expect.objectContaining({
      uri: 'content://replacement.mp4',
      kind: 'video',
      durationMs: 4200,
      videoDurationMs: 4200,
    })]);
    h.unmount();
  });

  it('follows a timeline replace target after page reorder instead of mutating the active page', async () => {
    const doc = posterWithMedia();
    const target = doc.pages[0].layers[0];
    if (target.type !== 'media') throw new Error('Expected media layer');
    const otherPage = { ...doc.pages[0], id: 'other-page', layers: [] };
    const h = mount(doc);
    // useClipOps.handleReplace uses the exposed setter rather than the
    // canvas double-tap handler, so exercise that production entrypoint.
    act(() => { h.edit().setEditingLayer(target); });
    h.setDoc((prev) => ({ ...prev, pages: [otherPage, prev.pages[0]] }));
    await act(async () => { await h.edit().handlePickerAddLayer(createMediaLayer({ uri: 'file:///next.jpg', kind: 'image' })); });
    expect(h.updateLayerOnPage.mock.calls[0][0]).toBe(1);
    h.unmount();
  });

  it('ignores picker completion after the draft changes or its source is replaced', async () => {
    const doc = posterWithMedia();
    const target = doc.pages[0].layers[0];
    if (target.type !== 'media') throw new Error('Expected media layer');
    const h = mount(doc);
    act(() => { h.edit().handleEditLayer(target); });
    const stalePickerCallback = h.edit().handlePickerAddLayer;
    h.setDoc((prev) => ({ ...prev, id: 'reopened-draft' }));
    await act(async () => { await stalePickerCallback(createMediaLayer({ uri: 'file:///picked.jpg', kind: 'image' })); });
    expect(h.updateLayerOnPage).not.toHaveBeenCalled();
    h.unmount();

    const second = mount(doc);
    act(() => { second.edit().handleEditLayer(target); });
    second.setDoc((prev) => ({ ...prev, pages: [{ ...prev.pages[0], layers: [createMediaLayer({ uri: 'file:///newer.jpg', kind: 'image' }, { id: target.id })] }] }));
    await act(async () => { await second.edit().handlePickerAddLayer(createMediaLayer({ uri: 'file:///stale.jpg', kind: 'image' })); });
    expect(second.updateLayerOnPage).not.toHaveBeenCalled();
    second.unmount();
  });

  it('revalidates the original target after picker media localization resolves', async () => {
    const doc = posterWithMedia();
    const target = doc.pages[0].layers[0];
    if (target.type !== 'media') throw new Error('Expected media layer');
    const h = mount(doc);
    act(() => { h.edit().handleEditLayer(target); });
    let resolveLocalization!: (value: Array<{ uri: string; kind: 'video' }>) => void;
    vi.mocked(localizeEntryMedia).mockImplementationOnce(() => new Promise((resolve) => {
      resolveLocalization = resolve;
    }));

    let pending!: Promise<void>;
    act(() => { pending = h.edit().handlePickerAddLayer(createMediaLayer({
      uri: 'content://pending.mp4', kind: 'video', durationMs: 5000,
    })); });
    h.setDoc((prev) => ({ ...prev, id: 'new-draft' }));
    await act(async () => {
      resolveLocalization([{ uri: 'file:///localized/pending.mp4', kind: 'video' }]);
      await pending;
    });

    expect(h.updateLayerOnPage).not.toHaveBeenCalled();
    h.unmount();
  });

  it('treats multi-pick replacement as one intent and commits the latest selected asset', async () => {
    const doc = posterWithMedia();
    const target = doc.pages[0].layers[0];
    if (target.type !== 'media') throw new Error('Expected media layer');
    const h = mount(doc);
    act(() => { h.edit().handleEditLayer(target); });
    let resolveFirst!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    let resolveSecond!: (value: Array<{ uri: string; kind: 'image' }>) => void;
    vi.mocked(localizeEntryMedia)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = h.edit().handlePickerAddLayer(createMediaLayer({ uri: 'content://first.jpg', kind: 'image' }));
      second = h.edit().handlePickerAddLayer(createMediaLayer({ uri: 'content://second.jpg', kind: 'image' }));
    });
    await act(async () => {
      resolveSecond([{ uri: 'file:///localized/second.jpg', kind: 'image' }]);
      await second;
    });
    await act(async () => {
      resolveFirst([{ uri: 'file:///localized/first.jpg', kind: 'image' }]);
      await first;
    });

    expect(h.updateLayerOnPage).toHaveBeenCalledTimes(1);
    expect(h.updateLayerOnPage.mock.calls[0][2].payload?.mediaUri).toBe('file:///localized/second.jpg');
    h.unmount();
  });
});
