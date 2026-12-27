import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * useGalleriaContent — the Galleria surface's load / error / retry state machine.
 * The gallery is a flagship editorial surface, but its data-state logic had no
 * dedicated coverage. These tests pin the §14 contract: a failed load is an
 * honest error (never fabricated content), a retry clears it, and the derived
 * slices (hero editorial, featured collection, rail remainder) compose correctly.
 */

const api = vi.hoisted(() => ({
  collections: vi.fn(),
  editorials: vi.fn(),
  assets: vi.fn(),
}));

vi.mock('../services/galleriaApi', () => ({
  fetchGalleriaCollections: api.collections,
  fetchGalleriaEditorials: api.editorials,
  fetchFeaturedAssets: api.assets,
}));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});

import { useGalleriaContent } from '../hooks/galleria/useGalleriaContent';

let latest!: ReturnType<typeof useGalleriaContent>;
function Harness() {
  latest = useGalleriaContent();
  return null;
}

async function renderGalleria() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  // Flush the mount-time loadAll() promise fan-out and the setState it lands.
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { renderer, get: () => latest };
}

describe('useGalleriaContent — load / error / retry state machine', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('loads collections, editorials and assets, then clears loading', async () => {
    api.collections.mockResolvedValue([{ id: 'c1' }]);
    api.editorials.mockResolvedValue([{ id: 'e1' }]);
    api.assets.mockResolvedValue([{ id: 'a1' }]);
    const { renderer, get } = await renderGalleria();
    expect(get().loading).toBe(false);
    expect(get().error).toBeNull();
    expect(get().collections).toHaveLength(1);
    expect(get().featuredAssets).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('surfaces an honest error on a failed load — never fabricated content', async () => {
    api.collections.mockRejectedValue(new Error('offline'));
    api.editorials.mockRejectedValue(new Error('offline'));
    api.assets.mockRejectedValue(new Error('offline'));
    const { renderer, get } = await renderGalleria();
    expect(get().error).toBe('error.loadFailed');
    expect(get().loading).toBe(false);
    expect(get().collections).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('retrying after a failure clears the error and loads', async () => {
    api.collections.mockRejectedValue(new Error('offline'));
    api.editorials.mockRejectedValue(new Error('offline'));
    api.assets.mockRejectedValue(new Error('offline'));
    const { renderer, get } = await renderGalleria();
    expect(get().error).toBe('error.loadFailed');
    api.collections.mockResolvedValue([{ id: 'c1' }]);
    api.editorials.mockResolvedValue([]);
    api.assets.mockResolvedValue([]);
    await act(async () => { await get().loadAll(false); });
    expect(get().error).toBeNull();
    expect(get().collections).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('derives the hero editorial, featured collection and rail remainder', async () => {
    api.collections.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]);
    api.editorials.mockResolvedValue([{ id: 'e1' }, { id: 'e2' }]);
    api.assets.mockResolvedValue([]);
    const { renderer, get } = await renderGalleria();
    expect(get().heroEditorial?.id).toBe('e1');
    expect(get().remainingEditorials.map((e) => e.id)).toEqual(['e2']);
    expect(get().featuredCollection?.id).toBe('c1');
    expect(get().railCollections.map((c) => c.id)).toEqual(['c2', 'c3']);
    act(() => renderer.unmount());
  });
});
