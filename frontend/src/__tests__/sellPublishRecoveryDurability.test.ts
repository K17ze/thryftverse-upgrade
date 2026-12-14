/**
 * sellPublishRecoveryDurability — the publish path must not mint twin listing
 * rows across an interruption (Depop parity: a publish that cannot double-fire
 * and survives interruption).
 *
 * The server-draft linkage (sellDraft.serverListingId + serverPublication) is
 * what lets a resumed session PATCH/activate the SAME listing row instead of
 * creating a twin (store contract: useStore.ts DraftListing.serverListingId;
 * resume path: useListingPublishPipeline.serverRecoveryContext). Before this
 * regression's fix, only Save draft persisted that linkage — a publish failure
 * after the server confirmed the row kept the recovery context in memory
 * alone, so an app kill / unmount / reload before retry lost it and the next
 * Publish cold-started executePublication (listingCreated: false → fresh
 * listing id → twin row).
 *
 * Covered:
 *   - publish failure with a server-confirmed row persists the linkage, with
 *     honest "your listing was created" copy;
 *   - publish failure with only a reserved id (offline-queued create) persists
 *     NOTHING — fail-closed, no fabricated server state;
 *   - a later session resumes against the SAME row: existingRecovery carries
 *     the persisted id, activation PATCHes to 'active' (never recreates) with
 *     the fresh `expectedUpdatedAt` concurrency token, and success clears the
 *     draft so the linkage cannot outlive the listing;
 *   - a draft-save PATCH failure after the create still leaves the linkage
 *     durable (persisted before the PATCH, not after);
 *   - the zombie draft: publish success clears the store draft and unmounts
 *     the screen — the persistence hook's unmount flush must NOT re-commit
 *     its stale pending patch (old fields, empty media) back into the store.
 *     This test mounts useSellDraftPersistence alongside the pipeline so the
 *     flush path is actually exercised; before the suppression fix it failed.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const storeState = {
    sellDraft: {} as Record<string, unknown>,
    updateSellDraft: vi.fn((updates: Record<string, unknown>) => {
      storeState.sellDraft = { ...storeState.sellDraft, ...updates };
    }),
    clearSellDraft: vi.fn(() => {
      storeState.sellDraft = {};
    }),
  };
  return {
    storeState,
    executePublication: vi.fn(),
    patchListingOnApi: vi.fn(),
    fetchListingByIdFromApi: vi.fn(),
    show: vi.fn(),
  };
});

vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: typeof mocks.storeState) => unknown) =>
    selector(mocks.storeState),
}));
vi.mock('../services/listingPublication', () => ({
  executePublication: mocks.executePublication,
}));
vi.mock('../services/listingsApi', () => ({
  patchListingOnApi: mocks.patchListingOnApi,
  fetchListingByIdFromApi: mocks.fetchListingByIdFromApi,
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.show }),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../analytics', () => ({
  track: vi.fn(),
  trackFunnelStep: vi.fn(),
}));
vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
// listingDraftModel value-imports mediaUploadAsset, which imports
// expo-image-picker. Nothing here exercises the picker — the mock keeps the
// module graph loadable in the node test environment.
vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'images' },
  launchImageLibraryAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
}));

import { useListingPublishPipeline } from '../hooks/sell/useListingPublishPipeline';
import { useSellDraftPersistence } from '../hooks/sell/useSellDraftPersistence';
import type { PublicationContext } from '../services/listingPublication';

type PublishPipelineParams = Parameters<typeof useListingPublishPipeline>[0];
type PersistenceValues = Parameters<typeof useSellDraftPersistence>[0];

const setMediaDraftItems = vi.fn();
const setErrors = vi.fn();
const setErrorMsg = vi.fn();
const navigationReplace = vi.fn();

const fakeQueue = {
  getResultMap: () => new Map(),
  reset: vi.fn(),
};

function makeContext(overrides: Partial<PublicationContext> = {}): PublicationContext {
  return {
    clientPublicationId: 'pub_1',
    mode: 'sell_now',
    stage: 'failed_recoverable',
    listingCreated: false,
    offlineQueued: false,
    uploadedMediaByAssetId: {},
    uploadedFinalizationByAssetId: {},
    attachedAssetIds: [],
    ...overrides,
  };
}

function makeParams(): PublishPipelineParams {
  return {
    listingMode: 'sell_now',
    title: 'Vintage denim jacket',
    desc: 'A well-loved vintage denim jacket in great condition.',
    tags: [],
    sustainabilityTags: [],
    price: '25',
    originalPrice: '',
    minOfferPct: '25',
    acceptsOffers: true,
    category: 'cat_women',
    subcategory: '',
    brand: '',
    size: 'M',
    condition: 'good',
    startingBid: '',
    reservePrice: '',
    auctionDurationHours: 0,
    shareCountInput: '',
    sharePriceInput: '',
    offeringWindowHours: 0,
    authPhotos: [],
    shippingMethod: null,
    shippingPayer: null,
    dispatchDays: null,
    deliveryEstimate: null,
    localPickup: false,
    returnPolicy: null,
    scheduledAt: '',
    autoRelist: false,
    mediaDraftItems: [
      { id: 'a1', uri: 'file:///a1.jpg', kind: 'image', source: 'local', status: 'draft' },
    ],
    completeness: { missingRequired: [], canActivate: true } as unknown as PublishPipelineParams['completeness'],
    isOffline: false,
    currentUser: { id: 'user_1' },
    navigation: { replace: navigationReplace } as unknown as PublishPipelineParams['navigation'],
    uploadQueueRef: { current: fakeQueue } as unknown as PublishPipelineParams['uploadQueueRef'],
    setMediaDraftItems,
    setErrors,
    setErrorMsg,
  };
}

// ── Persistence-hook fixtures (zombie-draft test) ──

function makePersistenceValues(
  over: Partial<PersistenceValues> = {},
): PersistenceValues {
  return {
    title: 'Vintage denim jacket',
    desc: 'A well-loved vintage denim jacket in great condition.',
    price: '25',
    originalPrice: '',
    minOfferPct: '25',
    acceptsOffers: true,
    brand: '',
    size: 'M',
    condition: 'good',
    category: 'cat_women',
    subcategory: '',
    tags: [],
    sustainabilityTags: [],
    listingMode: 'sell_now',
    shippingMethod: null,
    shippingPayer: null,
    dispatchDays: null,
    deliveryEstimate: null,
    localPickup: false,
    returnPolicy: null,
    startingBid: '',
    reservePrice: '',
    auctionDurationHours: 0,
    coOwnEnabled: false,
    shareCountInput: '',
    sharePriceInput: '',
    offeringWindowHours: 0,
    authPhotos: [],
    attributes: {},
    scheduledAt: '',
    autoRelist: false,
    mediaDraftItems: [
      { id: 'a1', uri: 'file:///a1.jpg', kind: 'image', source: 'local', status: 'draft' },
    ],
    ...over,
  } as PersistenceValues;
}

// The persistence hook's setter bag — every dispatch is a no-op spy; the
// zombie path is driven through the store mock and the unmount flush, not
// through real React state.
const persistenceSetters = Object.fromEntries(
  [
    'setMediaDraftItems', 'setTitle', 'setDesc', 'setPrice', 'setOriginalPrice',
    'setMinOfferPct', 'setAcceptsOffers', 'setBrand', 'setSize', 'setCondition',
    'setCategory', 'setSubcategory', 'setTags', 'setSustainabilityTags',
    'setListingMode', 'setShippingMethod', 'setShippingPayer', 'setDispatchDays',
    'setDeliveryEstimate', 'setLocalPickup', 'setReturnPolicy', 'setStartingBid',
    'setReservePrice', 'setAuctionDurationHours', 'setCoOwnEnabled',
    'setShareCountInput', 'setSharePriceInput', 'setOfferingWindowHours',
    'setAuthPhotos', 'setAttributes', 'setScheduledAt', 'setAutoRelist',
  ].map((name) => [name, vi.fn()]),
) as unknown as Parameters<typeof useSellDraftPersistence>[1];

// ── House renderHook (mirrors hooks/wallet/useConvertSubmission.test.ts) ──
function renderHook<TResult>(render: () => TResult) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent() {
    result.current = render();
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });

  return {
    result,
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

beforeEach(() => {
  mocks.storeState.sellDraft = {};
  mocks.executePublication.mockReset();
  mocks.patchListingOnApi.mockReset();
  mocks.fetchListingByIdFromApi.mockReset();
  // Default: a plain resumable 'draft' row with a stable concurrency token.
  mocks.fetchListingByIdFromApi.mockResolvedValue({
    ok: true,
    listing: {
      status: 'draft',
      updatedAt: '2026-12-14T09:00:00.000Z',
      createdAt: '2026-12-14T08:00:00.000Z',
    },
  });
  mocks.show.mockReset();
  setMediaDraftItems.mockClear();
  setErrors.mockClear();
  setErrorMsg.mockClear();
  navigationReplace.mockClear();
  fakeQueue.reset.mockClear();
});

describe('sell publish recovery durability', () => {
  it('persists the resumable linkage when publish fails after the server confirmed the row', async () => {
    mocks.executePublication.mockResolvedValue({
      ok: false,
      error: 'Media verification failed.',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'attaching_media',
      }),
    });

    const { result } = renderHook(() => useListingPublishPipeline(makeParams()));
    await act(async () => {
      await result.current.handlePublish();
    });

    const draft = mocks.storeState.sellDraft as {
      serverListingId?: string;
      serverPublication?: PublicationContext;
    };
    // The server row must outlive the component: the linkage is persisted so
    // any later session resumes the SAME listing instead of minting a twin.
    expect(draft.serverListingId).toBe('listing_9');
    expect(draft.serverPublication?.listingId).toBe('listing_9');
    expect(draft.serverPublication?.listingCreated).toBe(true);
    // Honest failure copy — the row exists, retry attaches the missing media.
    expect(setErrorMsg).toHaveBeenCalledWith(
      expect.stringContaining('your listing was created'),
    );
    expect(result.current.publicationStage).toBe('failed_recoverable');
    expect(result.current.isPublishing).toBe(false);
  });

  it('persists nothing when the publish failed before the server confirmed a row (fail-closed)', async () => {
    // Offline-queued create: the id is reserved client-side but NO server row
    // exists. Linking to it would fabricate server state.
    mocks.executePublication.mockResolvedValue({
      ok: false,
      error: 'You are offline. Your listing has been saved and will be published when you reconnect.',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: false,
        offlineQueued: true,
      }),
    });

    const { result } = renderHook(() => useListingPublishPipeline(makeParams()));
    await act(async () => {
      await result.current.handlePublish();
    });

    expect(mocks.storeState.sellDraft).toEqual({});
    expect(setErrorMsg).toHaveBeenCalled();
    expect(result.current.publicationStage).toBe('failed_recoverable');
  });

  it('a later session resumes the SAME row — activation PATCHes, never recreates', async () => {
    // Session 1: publish fails after the row is confirmed (media attach dies).
    mocks.executePublication.mockResolvedValueOnce({
      ok: false,
      error: 'attach failed',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'attaching_media',
        attachedAssetIds: ['a1'],
        uploadedMediaByAssetId: { a1: 'https://cdn.example/a1.jpg' },
        uploadedFinalizationByAssetId: { a1: 'fin_a1' },
      }),
    });
    const session1 = renderHook(() => useListingPublishPipeline(makeParams()));
    await act(async () => {
      await session1.result.current.handlePublish();
    });
    session1.unmount();
    expect(
      (mocks.storeState.sellDraft as { serverListingId?: string }).serverListingId,
    ).toBe('listing_9');

    // Session 2 — app restart. The persisted draft is the ONLY recovery
    // source; the hook must hand it to the orchestrator as existingRecovery.
    mocks.executePublication.mockResolvedValueOnce({
      ok: true,
      listingId: 'listing_9',
      status: 'active',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'active',
        attachedAssetIds: ['a1'],
        uploadedMediaByAssetId: { a1: 'https://cdn.example/a1.jpg' },
        uploadedFinalizationByAssetId: { a1: 'fin_a1' },
        coverImageUrl: 'https://cdn.example/a1.jpg',
      }),
    });
    mocks.patchListingOnApi.mockResolvedValue({ status: 'active' });

    const session2 = renderHook(() => useListingPublishPipeline(makeParams()));
    await act(async () => {
      await session2.result.current.handlePublish();
    });

    const secondCall = mocks.executePublication.mock.calls[1];
    expect(secondCall).toBeDefined();
    const resumeInput = secondCall?.[0] as
      | { existingRecovery?: { listingId?: string; listingCreated?: boolean } }
      | undefined;
    expect(resumeInput?.existingRecovery?.listingId).toBe('listing_9');
    expect(resumeInput?.existingRecovery?.listingCreated).toBe(true);
    // The resumed row is PATCHed to 'active' — not recreated — carrying the
    // fresh concurrency token the resume read, so a row edited elsewhere
    // 409s instead of being silently overwritten.
    expect(mocks.fetchListingByIdFromApi).toHaveBeenCalledWith('listing_9');
    expect(mocks.patchListingOnApi).toHaveBeenCalledWith(
      'listing_9',
      expect.objectContaining({
        status: 'active',
        expectedUpdatedAt: '2026-12-14T09:00:00.000Z',
      }),
    );
    // Success clears the draft — the linkage must not outlive the listing.
    expect(mocks.storeState.sellDraft).toEqual({});
    expect(navigationReplace).toHaveBeenCalledWith(
      'ListingSuccess',
      expect.objectContaining({ listingId: 'listing_9' }),
    );
  });

  it('keeps the linkage durable when the resumed draft-save PATCH fails', async () => {
    // An earlier save already linked the draft to server row 'listing_5'.
    mocks.storeState.sellDraft = {
      serverListingId: 'listing_5',
      serverPublication: makeContext({
        clientPublicationId: 'pub_old',
        listingId: 'listing_5',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'draft',
      }),
    };
    mocks.executePublication.mockResolvedValue({
      ok: true,
      listingId: 'listing_5',
      status: 'draft',
      context: makeContext({
        clientPublicationId: 'pub_new',
        listingId: 'listing_5',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'draft',
      }),
    });
    mocks.patchListingOnApi.mockRejectedValue(new Error('patch boom'));

    const { result } = renderHook(() => useListingPublishPipeline(makeParams()));
    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.handleSaveDraft();
    });

    expect(saved).toBe(false);
    // The linkage was refreshed with the fresh context BEFORE the PATCH ran —
    // so the PATCH failure cannot strand the next save on the old linkage
    // (which would mint a twin draft row).
    const draft = mocks.storeState.sellDraft as { serverPublication?: PublicationContext };
    expect(draft.serverPublication?.clientPublicationId).toBe('pub_new');
    expect(setErrorMsg).toHaveBeenCalledWith('patch boom');
  });

  it('does not resurrect the draft when publish success clears it and the screen unmounts', async () => {
    // Zombie-draft regression: publish success clears the store draft, then
    // navigation.replace unmounts the screen. The persistence hook's unmount
    // flush must NOT re-commit its stale pending patch — that resurrected the
    // draft with the old fields and empty media on the next visit. This test
    // mounts useSellDraftPersistence ALONGSIDE the pipeline (the durability
    // harness above never did, which is why the regression shipped): the
    // edit arms the pending patch, the publish clears the store, and the
    // unmount must leave the store empty.
    mocks.executePublication.mockResolvedValue({
      ok: true,
      listingId: 'listing_9',
      status: 'active',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'active',
        coverImageUrl: 'https://cdn.example/a1.jpg',
      }),
    });

    const valuesRef = { current: makePersistenceValues() };
    let testRenderer!: TestRenderer.ReactTestRenderer;
    const pipeline = {
      current: undefined as unknown as ReturnType<typeof useListingPublishPipeline>,
    };
    function ZombieHarness() {
      useSellDraftPersistence(valuesRef.current, persistenceSetters);
      pipeline.current = useListingPublishPipeline(makeParams());
      return null;
    }
    act(() => {
      testRenderer = TestRenderer.create(React.createElement(ZombieHarness));
    });

    // The mount commit persisted the restored values; a user edit now arms
    // the pending patch that the unmount flush would write.
    expect(mocks.storeState.sellDraft).not.toEqual({});
    valuesRef.current = makePersistenceValues({ title: 'Edited jacket' });
    act(() => {
      testRenderer.update(React.createElement(ZombieHarness));
    });

    // Publish succeeds: the pipeline suppresses the persistence generation,
    // clears the store draft, and replaces the screen.
    await act(async () => {
      await pipeline.current.handlePublish();
    });
    expect(mocks.storeState.sellDraft).toEqual({});

    // Unmount (the replace): the stale pending patch must be discarded, not
    // flushed — the store stays cleared.
    act(() => {
      testRenderer.unmount();
    });
    expect(mocks.storeState.sellDraft).toEqual({});
  });
});