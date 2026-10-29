import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, type CreatorDocument, type CreatorLayer } from '../../core/projectStore/composition';
import { useEntryMediaSeeding } from './useEntryMediaSeeding';
import type { CreatorInitialMedia } from '../../../navigation/types';

const copyAsync = vi.fn(async (_opts?: unknown) => {});
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  makeDirectoryAsync: vi.fn(async () => {}),
  copyAsync: (opts: unknown) => copyAsync(opts),
}));
vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => null),
}));

// Seeding localizes imported URIs before mutating the document — an
// async hop — so mount flushes microtasks before assertions run.
async function mount(initialType: 'look' | 'poster', initialMedia: CreatorInitialMedia[]) {
  let doc!: CreatorDocument;
  const resetHistory = vi.fn();
  const setIsDirty = vi.fn();
  function Harness() {
    const [document, setDocumentState] = React.useState(() => createEmptyDocument(initialType));
    doc = document;
    useEntryMediaSeeding({ initialType, initialMedia, setDocumentState, resetHistory, setIsDirty });
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  return {
    doc: () => doc,
    resetHistory,
    setIsDirty,
    unmount: () => act(() => { tree.unmount(); }),
  };
}

const galleryAsset = (id: string, width: number, height: number): CreatorInitialMedia =>
  ({ id, uri: `file:///${id}.jpg`, kind: 'image', width, height, fitNatural: true });

// A camera capture also carries width/height — but NOT fitNatural, so it
// keeps authored full-bleed framing.
const captureAsset = (id: string, width = 3024, height = 4032): CreatorInitialMedia =>
  ({ id, uri: `file:///${id}.jpg`, kind: 'image', width, height });

const mediaLayerOf = (page: { layers: CreatorLayer[] }) => {
  const layer = page.layers[0];
  if (layer.type !== 'media') throw new Error('expected a media layer');
  return layer;
};

describe('useEntryMediaSeeding — poster natural-aspect fit', () => {
  it('letterboxes a landscape gallery asset inside the 9:16 frame', async () => {
    const seeded = await mount('poster', [galleryAsset('a', 1600, 900)]);
    const layer = mediaLayerOf(seeded.doc().pages[0]);
    expect(layer.width).toBeCloseTo(1, 5);
    // height = canvasAspect / imgAspect = (9/16) / (16/9) ≈ 0.3164
    expect(layer.height).toBeCloseTo((9 / 16) / (16 / 9), 4);
    expect(layer.x).toBe(0.5);
    expect(layer.y).toBe(0.5);
    expect(layer.payload.contentFit).toBe('cover');
    seeded.unmount();
  });

  it('pillarboxes an asset taller than 9:16', async () => {
    const seeded = await mount('poster', [galleryAsset('a', 900, 2000)]);
    const layer = mediaLayerOf(seeded.doc().pages[0]);
    expect(layer.height).toBeCloseTo(1, 5);
    // width = imgAspect / canvasAspect = 0.45 / 0.5625 = 0.8
    expect(layer.width).toBeCloseTo(0.45 / 0.5625, 4);
    seeded.unmount();
  });

  it('keeps camera captures full-bleed even though they carry dims', async () => {
    const seeded = await mount('poster', [captureAsset('a')]);
    expect(mediaLayerOf(seeded.doc().pages[0])).toMatchObject({ width: 1, height: 1 });
    seeded.unmount();
  });

  it('keeps dim-less assets full-bleed', async () => {
    const seeded = await mount('poster', [{ id: 'a', uri: 'file:///a.jpg', kind: 'image', fitNatural: true }]);
    expect(mediaLayerOf(seeded.doc().pages[0])).toMatchObject({ width: 1, height: 1 });
    seeded.unmount();
  });
});

describe('useEntryMediaSeeding — look dims propagation', () => {
  it('fits a landscape gallery asset to its natural aspect in the hero cell', async () => {
    const seeded = await mount('look', [galleryAsset('a', 1600, 900)]);
    const layer = mediaLayerOf(seeded.doc().pages[0]);
    expect(layer.x).toBe(0.5);
    expect(layer.y).toBe(0.5);
    expect(layer.width).toBeCloseTo(0.9, 5);
    expect(layer.height).toBeCloseTo((0.9 * 0.8) / (16 / 9), 5);
    expect(layer.payload.contentFit).toBe('cover');
    seeded.unmount();
  });

  it('keeps a camera capture in the full hero cell', async () => {
    const seeded = await mount('look', [captureAsset('a')]);
    expect(mediaLayerOf(seeded.doc().pages[0])).toMatchObject({ width: 0.9, height: 0.9 });
    seeded.unmount();
  });
});

describe('useEntryMediaSeeding — import localization', () => {
  it('copies a content:// picker URI into app-owned storage before seeding', async () => {
    const seeded = await mount('poster', [{
      id: 'picked', uri: 'content://media/picker/photos/42', kind: 'image',
      width: 1600, height: 900, fitNatural: true }]);
    const layer = mediaLayerOf(seeded.doc().pages[0]);
    expect(copyAsync).toHaveBeenCalledWith(expect.objectContaining({
      from: 'content://media/picker/photos/42' }));
    expect(layer.payload.mediaUri).toMatch(/^file:\/\/\/app\/creator_entry\/.+\.jpg$/);
    // Natural-aspect fit survives the copy — dims travel with the asset.
    expect(layer.height).toBeCloseTo((9 / 16) / (16 / 9), 4);
    seeded.unmount();
  });

  it('falls back to the original URI when the copy fails', async () => {
    copyAsync.mockRejectedValueOnce(new Error('grant expired'));
    const seeded = await mount('poster', [{
      id: 'picked', uri: 'content://media/picker/photos/43', kind: 'image',
      width: 1600, height: 900, fitNatural: true }]);
    expect(mediaLayerOf(seeded.doc().pages[0]).payload.mediaUri)
      .toBe('content://media/picker/photos/43');
    seeded.unmount();
  });

  it('leaves file:// and remote URIs untouched — no copy call', async () => {
    copyAsync.mockClear();
    const seeded = await mount('poster', [
      captureAsset('cam'),
      { id: 'r', uri: 'https://cdn.example.com/x.jpg', kind: 'image' },
    ]);
    expect(copyAsync).not.toHaveBeenCalled();
    expect(mediaLayerOf(seeded.doc().pages[0]).payload.mediaUri).toBe('file:///cam.jpg');
    expect(mediaLayerOf(seeded.doc().pages[1]).payload.mediaUri).toBe('https://cdn.example.com/x.jpg');
    seeded.unmount();
  });
});
