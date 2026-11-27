/**
 * useEditListingSave — revision payload parity and save recovery.
 *
 * `patchListingOnApi` accepts subcategory, sustainabilityTags,
 * materialComposition and weightKg (backend listingPatchSchema), and the
 * create flow already publishes them. The edit save used to send a PATCH
 * without them, silently freezing the create-authored values. These tests
 * pin the four fields into the PATCH body — including the empty-input
 * semantics ([] clears tags; '' omits material/weight).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn<(path: string, init?: RequestInit, options?: object) => Promise<unknown>>(),
  invalidateQueries: vi.fn(),
  refreshListings: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../lib/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/apiClient')>(),
  fetchJson: mocks.fetchJson,
}));
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) };
});
vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.showToast }),
}));
vi.mock('../../context/BackendDataContext', () => ({
  useBackendData: () => ({ refreshListings: mocks.refreshListings }),
}));
vi.mock('../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (k: string) => k }),
}));

import { useEditListingSave } from './useEditListingSave';
import { ApiRequestError } from '../../lib/apiClient';
import { setAccountScope } from '../../lib/accountScope';
import { appStorage } from '../../storage/mmkv';
import { listingRevisionKey } from '../../services/listingRevision';
import type { EditListingFieldValues } from '../../components/listing/editListingViewModels';
import type { MediaUploadQueue } from '../../services/mediaUploadQueue';

// ── House renderHook (mirrors hooks/useInfiniteList.test.ts) ──
function renderHook<TResult, TProps>(render: (props: TProps) => TResult) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent({ hookProps }: { hookProps: TProps }) {
    result.current = render(hookProps);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(
      React.createElement(TestComponent, { hookProps: {} as TProps }));
  });
  return { result, unmount: () => act(() => testRenderer.unmount()) };
}

const baseValues = (over: Partial<EditListingFieldValues> = {}): EditListingFieldValues => ({
  title: 'Vintage trainers',
  description: 'Barely worn vintage trainers',
  price: '45',
  originalPrice: '',
  minOfferPct: '',
  acceptsOffers: true,
  category: 'Women',
  subcategory: 'Shoes',
  brand: 'Nike',
  size: '7',
  condition: 'Very good',
  sustainabilityTags: ['vintage', 'pre-loved'],
  materialComposition: '80% leather, 20% rubber',
  weightKg: '0.9',
  shippingMethod: 'standard',
  shippingPayer: 'buyer',
  ...over,
});

function makeQueueRef() {
  return { current: {
    addAssets: vi.fn(async () => []),
    run: vi.fn(async () => ({})),
    getItems: () => [],
    reset: vi.fn(async () => {}),
    destroy: vi.fn() } as unknown as MediaUploadQueue };
}

function makeParams(values: EditListingFieldValues) {
  return {
    itemId: 'lst-1',
    isOwner: true,
    expectedUpdatedAt: '2026-11-19T00:10:00.000Z',
    values,
    mediaItems: [],
    removedRemoteIds: [] as string[],
    initialRemoteOrder: [] as string[],
    uploadQueueRef: makeQueueRef(),
    setMediaItems: vi.fn(),
    setErrorMsg: vi.fn(),
    validate: vi.fn(() => ''),
  };
}

function receipt(revisionId: string) {
  return { ok: true, listingId: 'lst-1', revisionId, status: 'active', updatedAt: '2026-11-19T00:15:00.000Z' };
}

function submittedRevision() {
  const [path, init] = mocks.fetchJson.mock.calls[0];
  expect(path).toBe('/listings/lst-1/revisions');
  expect(init?.method).toBe('POST');
  return JSON.parse(String(init?.body));
}

describe('useEditListingSave — revision and receipt', () => {
  beforeEach(() => {
    appStorage.clearAll();
    setAccountScope('seller-1');
    mocks.fetchJson.mockReset();
    mocks.fetchJson.mockImplementation(async (_path, init) => receipt(JSON.parse(String(init?.body)).revisionId));
    mocks.invalidateQueries.mockClear();
    mocks.refreshListings.mockClear();
    mocks.showToast.mockClear();
  });

  it('sends subcategory, tags, material and weight on the PATCH', async () => {
    const { result } = renderHook(() => useEditListingSave(makeParams(baseValues())));
    await act(async () => {
      await result.current.handleSave();
    });

    expect(mocks.fetchJson).toHaveBeenCalledTimes(1);
    const { changes: body } = submittedRevision();
    expect(body).toMatchObject({
      category: 'Women',
      subcategory: 'Shoes',
      size: '7',
      sustainabilityTags: ['vintage', 'pre-loved'],
      materialComposition: '80% leather, 20% rubber',
      weightKg: 0.9 });
    expect(result.current.saveStage).toBe('completed');
    expect(result.current.isSaving).toBe(false);
  });

  it('omits empty material/weight and sends [] for cleared tags', async () => {
    const { result } = renderHook(() =>
      useEditListingSave(
        makeParams(baseValues({ sustainabilityTags: [], materialComposition: '  ', weightKg: '' }))));
    await act(async () => {
      await result.current.handleSave();
    });

    const { changes: body } = submittedRevision();
    // [] clears the stored tag set (the field is still PATCHed).
    expect(body.sustainabilityTags).toEqual([]);
    // Optional-not-nullable fields are omitted, never sent as '' or 0.
    expect(body.materialComposition).toBeUndefined();
    expect(body.weightKg).toBeUndefined();
  });

  it('keeps the edit recoverable when the server rejects the save', async () => {
    mocks.fetchJson.mockRejectedValueOnce(new ApiRequestError('Request rejected', 422));
    const params = makeParams(baseValues());
    const { result } = renderHook(() => useEditListingSave(params));

    await act(async () => {
      await result.current.handleSave();
    });

    expect(result.current.saveStage).toBe('failed_recoverable');
    expect(result.current.isSaving).toBe(false);
    expect(params.setErrorMsg).toHaveBeenLastCalledWith('listing:edit.updateFailed');
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });

  it('keeps a lost response unconfirmed and prevents a second write', async () => {
    mocks.fetchJson.mockRejectedValueOnce(new ApiRequestError('Connection dropped', undefined, { status: 'unknown' }));
    const params = makeParams(baseValues());
    const { result } = renderHook(() => useEditListingSave(params));
    await act(async () => {
      await Promise.all([result.current.handleSave(), result.current.handleSave()]);
    });
    expect(result.current.saveStage).toBe('unconfirmed');
    expect(result.current.pendingRevision).toBe(true);
    await act(async () => { await result.current.handleSave(); });
    expect(mocks.fetchJson).toHaveBeenCalledTimes(1);
    expect(mocks.fetchJson).toHaveBeenCalledWith(expect.any(String), expect.any(Object), expect.objectContaining({
      immediateWrite: true, accountScope: expect.objectContaining({ ownerId: 'seller-1' }),
    }));
  });

  it('checks the committed receipt after leaving and reopening without another write', async () => {
    mocks.fetchJson.mockRejectedValueOnce(new Error('response lost'));
    const params = makeParams(baseValues());
    const first = renderHook(() => useEditListingSave(params));
    await act(async () => { await first.result.current.handleSave(); });
    const { revisionId } = submittedRevision();
    first.unmount();

    const resumed = renderHook(() => useEditListingSave(makeParams(baseValues({ title: 'New local values' }))));
    expect(resumed.result.current.saveStage).toBe('unconfirmed');
    expect(resumed.result.current.canRetryRevision).toBe(false);
    mocks.fetchJson.mockResolvedValueOnce(receipt(revisionId));
    await act(async () => { await resumed.result.current.checkSave(); });
    expect(mocks.fetchJson.mock.calls.map(([path]) => path)).toEqual([
      '/listings/lst-1/revisions',
      `/listings/lst-1/revisions/${revisionId}`,
    ]);
    expect(resumed.result.current.saveStage).toBe('completed');
    expect(appStorage.getString(listingRevisionKey('seller-1', 'lst-1'))).toBeUndefined();
    resumed.unmount();
  });

  it('retains a receipt that arrives after the editor has closed', async () => {
    let complete!: (value: unknown) => void;
    mocks.fetchJson.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const first = renderHook(() => useEditListingSave(makeParams(baseValues())));
    let saving!: Promise<void>;
    act(() => { saving = first.result.current.handleSave(); });
    const { revisionId } = submittedRevision();
    first.unmount();
    complete(receipt(revisionId));
    await act(async () => { await saving; });
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(appStorage.getString(listingRevisionKey('seller-1', 'lst-1'))).toContain(revisionId);
  });

  it('resends the original version and media after a confirmed missing receipt', async () => {
    const params = makeParams(baseValues());
    params.initialRemoteOrder.push('remote_lst-1_0', 'replaced');
    params.removedRemoteIds.push('replaced');
    const pendingMedia = {
      id: 'picked',
      uri: 'file:///picked.jpg',
      kind: 'image' as const,
      source: 'local' as const,
      status: 'uploaded' as const,
    };
    const first = renderHook(() => useEditListingSave({
      ...params,
      mediaItems: [pendingMedia, {
        id: 'remote_lst-1_0',
        kind: 'image',
        uri: 'https://media.example/legacy.jpg',
        source: 'remote',
        status: 'uploaded',
      }],
      uploadQueueRef: { current: {
        ...params.uploadQueueRef.current,
        getItems: () => [{
          id: 'picked',
          state: 'uploaded',
          publicUrl: 'https://media.example/picked.jpg',
          finalizationId: 'upload-1',
          asset: { kind: 'image' },
        }],
      } as unknown as MediaUploadQueue },
    }));
    mocks.fetchJson.mockRejectedValueOnce(new Error('response lost'));
    await act(async () => { await first.result.current.handleSave(); });
    const revision = submittedRevision();
    expect(revision).toMatchObject({
      legacyCoverId: 'remote_lst-1_0',
      changes: { attachmentOrder: ['lst-1_media_picked', 'remote_lst-1_0'], coverMediaId: 'lst-1_media_picked', removedAttachmentIds: ['replaced'] },
      attachments: [{ id: 'lst-1_media_picked', sortOrder: 0, finalizationId: 'upload-1' }],
    });
    first.unmount();
    const resumed = renderHook(() => useEditListingSave(makeParams(baseValues({ title: 'A later title' }))));
    mocks.fetchJson.mockRejectedValueOnce(new ApiRequestError('Missing', 404, { code: 'LISTING_REVISION_NOT_FOUND' }));
    await act(async () => { await resumed.result.current.checkSave(); });
    expect(resumed.result.current.canRetryRevision).toBe(true);
    await act(async () => { await resumed.result.current.retrySameSave(); });
    expect(mocks.fetchJson.mock.calls[2][1]?.body).toBe(mocks.fetchJson.mock.calls[0][1]?.body);
    expect(resumed.result.current.saveStage).toBe('completed');
    resumed.unmount();
  });
});
