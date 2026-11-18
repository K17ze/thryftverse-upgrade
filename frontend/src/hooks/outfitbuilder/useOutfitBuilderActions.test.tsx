import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  createCollection: vi.fn(),
  addToCollection: vi.fn(),
  addOutfit: vi.fn(),
  goBack: vi.fn(),
  navigate: vi.fn(),
  success: vi.fn(),
}));

vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: h.goBack, navigate: h.navigate }) }));
vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: unknown) => unknown) => selector({
    createCollectionOnApi: h.createCollection,
    addToCollectionOnApi: h.addToCollection,
    addOutfit: h.addOutfit,
  }),
}));
vi.mock('../../services/styleGraph', () => ({ createOutfit: () => ({
  id: 'outfit-local-1', name: 'Curated Everyday Outfit', score: 82, tags: [], createdAt: 100,
}) }));
vi.mock('../../utils/haptics', () => ({ haptics: { success: h.success, press: vi.fn(), error: vi.fn() } }));

import { setAccountScope } from '../../lib/accountScope';
import { useOutfitBuilderActions } from './useOutfitBuilderActions';
import type { OutfitItemsMap } from '../../components/outfitbuilder/outfitBuilderViewModels';

const outfitItems: OutfitItemsMap = {
  top: { id: 'listing-top', title: 'Top', category: 'shirts', color: 'navy' },
  bottom: { id: 'listing-bottom', title: 'Bottom', category: 'jeans', color: 'denim' },
  shoes: undefined,
  outerwear: undefined,
  accessory: undefined,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function renderHook() {
  const result = { current: undefined as unknown as ReturnType<typeof useOutfitBuilderActions> };
  function Subject() {
    result.current = useOutfitBuilderActions({
      outfitItems,
      backgroundColor: undefined,
      filledCount: 2,
      clearSelection: vi.fn(),
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Subject />); });
  return { result, unmount: () => act(() => renderer.unmount()) };
}

beforeEach(() => {
  vi.clearAllMocks();
  setAccountScope('outfit-owner-a');
  h.createCollection.mockResolvedValue('collection-1');
  h.addToCollection.mockResolvedValue(undefined);
});

describe('outfit save outcomes', () => {
  it('stores locally once and waits for collection and item confirmations', async () => {
    const create = deferred<string>();
    h.createCollection.mockReturnValueOnce(create.promise);
    const { result, unmount } = renderHook();
    let first!: Promise<void>;
    let second!: Promise<void>;

    act(() => {
      first = result.current.handleSave();
      second = result.current.handleSave();
    });

    expect(h.createCollection).toHaveBeenCalledOnce();
    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(result.current.isSaving).toBe(true);
    expect(result.current.confirmSheet).toMatchObject({ visible: true, title: 'Saving outfit' });
    await act(async () => {
      create.resolve('collection-1');
      await Promise.all([first, second]);
    });

    expect(h.addToCollection).toHaveBeenCalledTimes(2);
    expect(result.current.confirmSheet).toMatchObject({
      title: 'Outfit saved',
      message: '“Curated Everyday Outfit” is saved on this device and in your collections.',
    });
    expect(h.success).toHaveBeenCalledOnce();
    unmount();
  });

  it('waits for each item sync to settle before dispatching the next membership update', async () => {
    const firstAddition = deferred<void>();
    const secondAddition = deferred<void>();
    h.addToCollection
      .mockReturnValueOnce(firstAddition.promise)
      .mockReturnValueOnce(secondAddition.promise);
    const { result, unmount } = renderHook();
    let save!: Promise<void>;

    act(() => { save = result.current.handleSave(); });
    await act(async () => {
      await vi.waitFor(() => expect(h.addToCollection).toHaveBeenCalledTimes(1));
    });
    expect(h.addToCollection).toHaveBeenNthCalledWith(1, 'collection-1', 'listing-top');

    await act(async () => {
      firstAddition.resolve();
      await vi.waitFor(() => expect(h.addToCollection).toHaveBeenCalledTimes(2));
    });
    expect(h.addToCollection).toHaveBeenNthCalledWith(2, 'collection-1', 'listing-bottom');

    await act(async () => {
      secondAddition.resolve();
      await save;
    });
    expect(result.current.confirmSheet.title).toBe('Outfit saved');
    unmount();
  });

  it('keeps the local outfit and reports partial membership without claiming full success', async () => {
    h.addToCollection
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(Object.assign(new Error('Listing is no longer available'), { status: 404 }));
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });

    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(result.current.confirmSheet.title).toBe('Outfit saved on this device');
    expect(result.current.confirmSheet.message).toBe('The collection was created. 1 item confirmed; 1 item could not be added.');
    expect(h.success).not.toHaveBeenCalled();
    unmount();
  });

  it('reports an item-add timeout as unconfirmed rather than a definite failure', async () => {
    h.addToCollection
      .mockRejectedValueOnce(Object.assign(new Error('Request timed out'), { status: 408 }))
      .mockResolvedValueOnce(undefined);
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });

    expect(result.current.confirmSheet).toMatchObject({
      title: 'Outfit saved on this device',
      message: 'The collection was created. 1 item confirmed; 1 item could not be confirmed.',
    });
    expect(h.success).not.toHaveBeenCalled();
    unmount();
  });

  it('labels queued item additions as pending sync instead of confirmed membership', async () => {
    h.addToCollection
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(Object.assign(new Error('Queued'), { details: { status: 'queued' } }));
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });

    expect(result.current.confirmSheet).toMatchObject({
      title: 'Outfit saved on this device',
      message: 'The collection was created. 1 item confirmed; 1 item queued to sync.',
    });
    expect(h.success).not.toHaveBeenCalled();
    unmount();
  });

  it('does not retry an unknown collection-create outcome', async () => {
    h.createCollection.mockRejectedValueOnce(Object.assign(new Error('Dropped response'), {
      details: { status: 'unknown' },
    }));
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });

    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(h.addToCollection).not.toHaveBeenCalled();
    expect(result.current.confirmSheet).toMatchObject({
      title: 'Outfit saved on this device',
      message: 'We could not confirm whether the collection was created. Check your collections before retrying.',
      confirmLabel: 'Done',
    });
    expect(h.success).not.toHaveBeenCalled();
    unmount();
  });

  it('treats a collection-create timeout as unknown and asks the user to check collections', async () => {
    h.createCollection.mockRejectedValueOnce(Object.assign(new Error('Request timed out'), { status: 408 }));
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });

    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(h.addToCollection).not.toHaveBeenCalled();
    expect(result.current.confirmSheet).toMatchObject({
      title: 'Outfit saved on this device',
      message: 'We could not confirm whether the collection was created. Check your collections before retrying.',
    });
    expect(h.success).not.toHaveBeenCalled();
    unmount();
  });

  it('offers a safe retry when collection creation was definitely not sent, without duplicating the local outfit', async () => {
    h.createCollection
      .mockRejectedValueOnce(Object.assign(new Error('Offline'), { details: { status: 'not_sent' } }))
      .mockResolvedValueOnce('collection-1');
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.handleSave(); });
    expect(result.current.confirmSheet.confirmLabel).toBe('Retry sync');
    expect(h.addOutfit).toHaveBeenCalledOnce();

    let retry!: Promise<void>;
    await act(async () => {
      retry = Promise.resolve(result.current.confirmSheet.onConfirm());
      await vi.waitFor(() => expect(h.addToCollection).toHaveBeenCalledTimes(2));
    });
    await retry;

    expect(h.createCollection).toHaveBeenCalledTimes(2);
    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(result.current.confirmSheet.title).toBe('Outfit saved');
    unmount();
  });

  it('stops an old account operation before adding items or publishing its outcome', async () => {
    const create = deferred<string>();
    h.createCollection.mockReturnValueOnce(create.promise);
    const { result, unmount } = renderHook();
    let save!: Promise<void>;
    act(() => { save = result.current.handleSave(); });
    setAccountScope('outfit-owner-b');
    await act(async () => {
      create.resolve('collection-1');
      await save;
    });

    expect(h.addOutfit).toHaveBeenCalledOnce();
    expect(h.addToCollection).not.toHaveBeenCalled();
    expect(result.current.confirmSheet.visible).toBe(false);
    expect(result.current.isSaving).toBe(false);
    unmount();
  });
});
