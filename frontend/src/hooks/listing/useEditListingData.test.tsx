import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchListingByIdFromApi: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../services/listingsApi', () => ({
  fetchListingByIdFromApi: mocks.fetchListingByIdFromApi,
}));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ show: mocks.showToast }) }));
vi.mock('../../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});

import { useEditListingData } from './useEditListingData';
import type { ListingApiItem } from '../../services/listingsApi';
import { setAccountScope } from '../../lib/accountScope';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function listing(id: string) {
  return { ok: true, listing: { id, title: `Listing ${id}` } as ListingApiItem };
}

describe('useEditListingData request ownership', () => {
  beforeEach(() => {
    setAccountScope('seller-a');
    mocks.fetchListingByIdFromApi.mockReset();
    mocks.showToast.mockReset();
  });

  afterEach(() => setAccountScope(null));

  it('ignores an earlier listing response after the route changes', async () => {
    const first = deferred<ReturnType<typeof listing>>();
    const second = deferred<ReturnType<typeof listing>>();
    mocks.fetchListingByIdFromApi.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const hydrated: string[] = [];
    let current: ReturnType<typeof useEditListingData>;

    function Screen({ itemId }: { itemId: string }) {
      const onHydrate = React.useCallback((row: ListingApiItem) => { hydrated.push(row.id); }, []);
      current = useEditListingData({ itemId, onHydrate });
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Screen itemId="old" />); });
    act(() => { renderer.update(<Screen itemId="new" />); });

    await act(async () => { second.resolve(listing('new')); await second.promise; });
    expect(current!.listing?.id).toBe('new');
    expect(hydrated).toEqual(['new']);

    await act(async () => { first.resolve(listing('old')); await first.promise; });
    expect(current!.listing?.id).toBe('new');
    expect(hydrated).toEqual(['new']);
    act(() => renderer.unmount());
  });

  it('lets a later retry own loading and error state', async () => {
    const first = deferred<ReturnType<typeof listing>>();
    const retry = deferred<ReturnType<typeof listing>>();
    mocks.fetchListingByIdFromApi.mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise);
    let current!: ReturnType<typeof useEditListingData>;
    function Screen() {
      const onHydrate = React.useCallback(() => undefined, []);
      current = useEditListingData({ itemId: 'same', onHydrate });
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Screen />); });
    act(() => { current.retry(); });
    await act(async () => { retry.resolve(listing('same')); await retry.promise; });
    expect(current.listing?.id).toBe('same');
    expect(current.isLoading).toBe(false);
    expect(current.loadError).toBe(false);

    await act(async () => { first.reject(new Error('older request failed')); await first.promise.catch(() => undefined); });
    expect(current.loadError).toBe(false);
    expect(mocks.showToast).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('hides a previously loaded listing immediately when the route changes', async () => {
    const next = deferred<ReturnType<typeof listing>>();
    mocks.fetchListingByIdFromApi
      .mockResolvedValueOnce(listing('old'))
      .mockReturnValueOnce(next.promise);
    const renders: Array<ReturnType<typeof useEditListingData>> = [];
    const hydrated: string[] = [];
    function Screen({ itemId }: { itemId: string }) {
      const onHydrate = React.useCallback((row: ListingApiItem) => { hydrated.push(row.id); }, []);
      const value = useEditListingData({ itemId, onHydrate });
      renders.push(value);
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Screen itemId="old" />); });
    await act(async () => { await Promise.resolve(); });
    expect(renders.at(-1)?.listing?.id).toBe('old');

    act(() => { renderer.update(<Screen itemId="new" />); });
    expect(renders.at(-1)?.listing).toBeNull();
    expect(renders.at(-1)?.isLoading).toBe(true);
    expect(hydrated).toEqual(['old']);

    await act(async () => { next.resolve(listing('new')); await next.promise; });
    expect(renders.at(-1)?.listing?.id).toBe('new');
    act(() => renderer.unmount());
  });

  it('hides and re-fetches the editor record when account generation changes', async () => {
    const firstAccount = deferred<ReturnType<typeof listing>>();
    const nextAccount = deferred<ReturnType<typeof listing>>();
    mocks.fetchListingByIdFromApi
      .mockReturnValueOnce(firstAccount.promise)
      .mockReturnValueOnce(nextAccount.promise);
    const renders: Array<ReturnType<typeof useEditListingData>> = [];
    const hydrated: string[] = [];
    function Screen() {
      const onHydrate = React.useCallback((row: ListingApiItem) => { hydrated.push(row.id); }, []);
      const value = useEditListingData({ itemId: 'shared-id', onHydrate });
      renders.push(value);
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Screen />); });
    expect(renders.at(-1)?.listing).toBeNull();

    // A new auth generation for the same owner must not inherit the old request.
    act(() => { setAccountScope('seller-a'); });
    expect(renders.at(-1)?.listing).toBeNull();
    expect(renders.at(-1)?.isLoading).toBe(true);
    expect(mocks.fetchListingByIdFromApi).toHaveBeenCalledTimes(2);

    await act(async () => { firstAccount.resolve(listing('shared-id')); await firstAccount.promise; });
    expect(renders.at(-1)?.listing).toBeNull();
    expect(hydrated).toEqual([]);

    await act(async () => { nextAccount.resolve(listing('shared-id')); await nextAccount.promise; });
    expect(renders.at(-1)?.listing?.id).toBe('shared-id');
    expect(hydrated).toEqual(['shared-id']);
    act(() => renderer.unmount());
  });
});
