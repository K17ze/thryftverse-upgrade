/**
 * useEditListingSave — PATCH payload parity with create (F4).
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
  // Typed parameters so `mock.calls` exposes the arguments under test
  // (an untyped `vi.fn` infers an empty tuple and the destructuring below
  // becomes a compile error rather than an assertion).
  patchListingOnApi: vi.fn(async (_itemId: string, _body: Record<string, unknown>) => ({})),
  createListingImageOnApi: vi.fn(async (_itemId: string, _payload: Record<string, unknown>) => ({})),
  invalidateQueries: vi.fn(),
  refreshListings: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../services/listingsApi', () => ({
  patchListingOnApi: mocks.patchListingOnApi,
  createListingImageOnApi: mocks.createListingImageOnApi,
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
  return { result };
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
    expectedUpdatedAt: null,
    values,
    mediaItems: [],
    removedRemoteIds: [],
    uploadQueueRef: makeQueueRef(),
    setMediaItems: vi.fn(),
    setErrorMsg: vi.fn(),
    validate: vi.fn(() => ''),
  };
}

describe('useEditListingSave — PATCH carries the create-parity fields', () => {
  beforeEach(() => {
    mocks.patchListingOnApi.mockClear();
    mocks.createListingImageOnApi.mockClear();
    mocks.invalidateQueries.mockClear();
    mocks.refreshListings.mockClear();
    mocks.showToast.mockClear();
  });

  it('sends subcategory, tags, material and weight on the PATCH', async () => {
    const { result } = renderHook(() => useEditListingSave(makeParams(baseValues())));
    await act(async () => {
      await result.current.handleSave();
    });

    expect(mocks.patchListingOnApi).toHaveBeenCalledTimes(1);
    const [itemId, body] = mocks.patchListingOnApi.mock.calls[0];
    expect(itemId).toBe('lst-1');
    expect(body).toMatchObject({
      category: 'Women',
      subcategory: 'Shoes',
      size: '7',
      sustainabilityTags: ['vintage', 'pre-loved'],
      materialComposition: '80% leather, 20% rubber',
      weightKg: 0.9 });
  });

  it('omits empty material/weight and sends [] for cleared tags', async () => {
    const { result } = renderHook(() =>
      useEditListingSave(
        makeParams(baseValues({ sustainabilityTags: [], materialComposition: '  ', weightKg: '' }))));
    await act(async () => {
      await result.current.handleSave();
    });

    const [, body] = mocks.patchListingOnApi.mock.calls[0];
    // [] clears the stored tag set (the field is still PATCHed).
    expect(body.sustainabilityTags).toEqual([]);
    // Optional-not-nullable fields are omitted, never sent as '' or 0.
    expect(body.materialComposition).toBeUndefined();
    expect(body.weightKg).toBeUndefined();
  });
});
