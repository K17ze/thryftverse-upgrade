import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { Listing } from '../services/listingsApi';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import { useItemDetailMedia, type ItemDetailMediaContext, type ItemDetailMediaResult } from '../hooks/itemDetail/useItemDetailMedia';
import { resolveProductDestination } from '../platform/product/openProductDetail';

const { mediaZoom } = vi.hoisted(() => ({ mediaZoom: vi.fn() }));
vi.mock('../platform/product', async () => {
  const { mediaFromListing } = await import('../platform/product/productDetailViewModel');
  return { mediaFromListing, ProductAnalytics: { mediaZoom } };
});

const record = (uri: string, sortOrder: number, extra: Partial<ListingMediaRecord> = {}): ListingMediaRecord => ({
  id: uri, uri, url: uri, sortOrder, kind: 'image', width: 800, height: 1000,
  focalPoint: null, poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [], ...extra,
});
const item: Listing = {
  id: 'jacket', sellerId: 'seller', title: 'Wool jacket', description: '', price: 40, likes: 0,
  brand: null, size: null, condition: 'Good', category: 'Outerwear', images: [],
  media: [record('detail.jpg', 3), record('', 0), record('cover.jpg', 1), record('label.jpg', 2)],
};

async function mount(context: ItemDetailMediaContext) {
  let result!: ItemDetailMediaResult;
  function Probe(props: ItemDetailMediaContext) {
    result = useItemDetailMedia(props);
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe {...context} />); });
  return {
    get current() { return result; },
    update: async (next: ItemDetailMediaContext) => {
      await act(async () => { tree.update(<Probe {...next} />); });
    },
    close: async () => { await act(async () => tree.unmount()); },
  };
}

describe('discovery to detail photo continuity', () => {
  it('resolves a route hint after loading against the same sorted, usable media as the gallery', async () => {
    const destination = resolveProductDestination({ referenceKind: 'listing', canonicalId: 'jacket', initialMediaUri: 'detail.jpg' });
    expect(destination.route).toBe('ItemDetail');
    expect(destination.params.initialMediaUri).toBe('detail.jpg');
    const context = { listingId: 'jacket', initialMediaUri: 'detail.jpg' };
    const hook = await mount({ ...context, listing: null });
    expect(hook.current.activeIndex).toBe(0);
    await hook.update({ ...context, listing: item });
    expect(hook.current.activeIndex).toBe(2);
    await hook.close();
  });

  it('retains the user-selected photo across refresh and reordering, then falls back when removed', async () => {
    const context = { listingId: 'jacket', initialMediaUri: 'detail.jpg' };
    const hook = await mount({ ...context, listing: item });
    await act(async () => hook.current.setActiveIndex(1));
    const reordered = { ...item, media: [record('label.jpg', 0), record('detail.jpg', 1), record('cover.jpg', 2)] };
    await hook.update({ ...context, listing: reordered });
    expect(hook.current.activeIndex).toBe(0);
    await hook.update({ ...context, listing: { ...item, media: [record('cover.jpg', 0), record('detail.jpg', 1)] } });
    expect(hook.current.activeIndex).toBe(0);
    await hook.update({ ...context, listing: reordered });
    expect(hook.current.activeIndex).toBe(2);
    await hook.close();
  });

  it('ignores unknown route URLs and resolves only published media aliases', async () => {
    const hook = await mount({ listing: item, initialMediaUri: 'https://untrusted.example/photo.jpg' });
    expect(hook.current.activeIndex).toBe(0);
    await hook.update({ listing: { ...item, media: [record('cover.jpg', 0), record('canonical.jpg', 1, { url: 'published-alias.jpg' })] }, initialMediaUri: 'published-alias.jpg' });
    expect(hook.current.activeIndex).toBe(1);
    await hook.close();
  });

  it('follows the canonical media id after a URL rotates and preserves the nearest page if it is withdrawn', async () => {
    const hook = await mount({ listing: item, listingId: 'jacket' });
    await act(async () => hook.current.openViewer(1));
    const cover = record('cover.jpg', 0);
    const detail = record('detail.jpg', 1);
    const rotated = record('new-label-url.jpg', 2, { id: 'label.jpg' });
    await hook.update({ listing: { ...item, media: [cover, detail, rotated] }, listingId: 'jacket' });
    expect(hook.current.activeIndex).toBe(2);
    expect(hook.current.isViewerVisible).toBe(true);
    await hook.update({ listing: { ...item, media: [cover, detail] }, listingId: 'jacket' });
    expect(hook.current.activeIndex).toBe(1);
    await hook.update({ listing: { ...item, media: [record('new-label-url.jpg', 0, { id: 'label.jpg' }), cover, record('detail.jpg', 2)] }, listingId: 'jacket' });
    expect(hook.current.activeIndex).toBe(2);
    await hook.close();
  });

  it('closes the viewer on route changes and prevents stale listing data or empty galleries from opening it', async () => {
    const hook = await mount({ listing: item, listingId: 'jacket' });
    await act(async () => hook.current.openViewer(999));
    expect(hook.current.activeIndex).toBe(2);
    expect(hook.current.isViewerVisible).toBe(true);
    expect(mediaZoom).toHaveBeenLastCalledWith('jacket');
    await hook.update({ listing: item, listingId: 'shoes' });
    expect(hook.current.isViewerVisible).toBe(false);
    await act(async () => hook.current.openViewer(0));
    expect(hook.current.isViewerVisible).toBe(false);
    await hook.update({ listing: { ...item, id: 'shoes', media: [], images: [] }, listingId: 'shoes' });
    await act(async () => hook.current.openViewer(0));
    expect(hook.current.isViewerVisible).toBe(false);
    await hook.close();
  });

  it('does not resurrect a fullscreen viewer when returning to an earlier route identity', async () => {
    const hook = await mount({ listing: item, listingId: 'jacket' });
    await act(async () => hook.current.openViewer(1));
    expect(hook.current.isViewerVisible).toBe(true);

    await hook.update({ listing: item, listingId: 'shoes' });
    expect(hook.current.isViewerVisible).toBe(false);
    await hook.update({ listing: item, listingId: 'jacket' });
    expect(hook.current.isViewerVisible).toBe(false);
    await hook.close();
  });

  it('supports legacy galleries and clamps selections without accepting non-finite indices', async () => {
    const hook = await mount({ listing: { ...item, media: [], images: ['', 'cover.jpg', 'detail.jpg'] }, initialMediaUri: 'detail.jpg' });
    expect(hook.current.activeIndex).toBe(1);
    await act(async () => hook.current.setActiveIndex(Number.NaN));
    expect(hook.current.activeIndex).toBe(1);
    await act(async () => hook.current.openViewer(-2));
    expect(hook.current.activeIndex).toBe(0);
    expect(hook.current.isViewerVisible).toBe(true);
    await act(async () => hook.current.closeViewer());
    expect(hook.current.isViewerVisible).toBe(false);
    await hook.close();
  });
});
