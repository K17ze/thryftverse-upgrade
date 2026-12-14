/**
 * sellResumeHonestState — a resumed publish must never write into a row the
 * server refuses, and must never leak the transport line to the seller.
 *
 * The retry trap (2026-12-14 audit): the publish resume unconditionally
 * PATCHed status:'active'. A row that landed 'risk_pending' (held by
 * risk/moderation) answers LISTING_STATUS_HELD; a 'scheduled' row has no
 * owner transitions at all (the scheduled publication sweep owns
 * activation) and answers LISTING_INVALID_TRANSITION. Either way the
 * failure copy said "your listing was created. Tap Publish to retry
 * attaching media" — the retry looped forever and the honest
 * under-review/queued state never showed. The attach route (POST
 * /listing-images) only accepts draft/active rows, so attaching on a
 * frozen row 409s the same way.
 *
 * The fix: the resume reads the row's FRESH status before any write.
 * Owner-frozen states route to the outcome surface (ListingSuccess states
 * the status per state — under review / queued) with ZERO writes; the
 * resumable 'draft' path PATCHes with the fresh `expectedUpdatedAt`, and
 * 409s map through parseApiError + code-specific copy — LISTING_STALE is
 * a rebase prompt (never a silent overwrite), LISTING_STATUS_HELD states
 * the hold, and no user-facing string is the transport's own
 * "Request failed (409) for https://…" line.
 *
 * Covered:
 *   - risk_pending resume: under-review outcome, zero status PATCH writes,
 *     retry does not loop (second attempt takes the same honest path);
 *   - scheduled resume: queued outcome, no 409 from attach or PATCH;
 *   - resumed PATCH carries expectedUpdatedAt from the fresh read;
 *   - LISTING_STALE on the resumed PATCH → rebase prompt, draft kept, no
 *     navigation — not a silent overwrite;
 *   - LISTING_INVALID_TRANSITION race → server's own text, no transport
 *     string, no false "retry attaching media" appendage;
 *   - handleSaveDraft on a frozen row refuses honestly and writes nothing.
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
  haptics: { tap: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), press: vi.fn() },
}));
vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'images' },
  launchImageLibraryAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
}));

import { useListingPublishPipeline } from '../hooks/sell/useListingPublishPipeline';
import { ApiRequestError } from '../lib/apiClient';
import type { PublicationContext } from '../services/listingPublication';

type PublishPipelineParams = Parameters<typeof useListingPublishPipeline>[0];

const setMediaDraftItems = vi.fn();
const setErrors = vi.fn();
const setErrorMsg = vi.fn();
const navigationReplace = vi.fn();

const fakeQueue = {
  getResultMap: () => new Map(),
  reset: vi.fn(),
};

/** The transport line the audit forbids surfacing — fetchJson's own
 *  machine message, which names the request URL. */
const TRANSPORT_LINE = /^Request failed \(\d{3}\) for /;

/** Error copy only — handlePublish opens by clearing the slot with
 *  setErrorMsg(null), which is not a statement to the seller. */
function errorCopyCalls(): string[] {
  return setErrorMsg.mock.calls
    .map(([msg]) => msg)
    .filter((msg): msg is string => typeof msg === 'string');
}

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

/** A sell draft already linked to a server row — the resume starting point. */
function seedLinkedDraft(listingStatus: string): void {
  mocks.storeState.sellDraft = {
    serverListingId: 'listing_9',
    serverPublication: makeContext({
      clientPublicationId: 'pub_old',
      listingId: 'listing_9',
      listingCreated: true,
      stage: 'attaching_media',
      listingStatus,
      attachedAssetIds: [],
    }),
  };
}

function renderHook() {
  const result = { current: undefined as unknown as ReturnType<typeof useListingPublishPipeline> };
  function TestComponent() {
    result.current = useListingPublishPipeline(makeParams());
    return null;
  }
  act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });
  return { result };
}

beforeEach(() => {
  mocks.storeState.sellDraft = {};
  mocks.executePublication.mockReset();
  mocks.patchListingOnApi.mockReset();
  mocks.fetchListingByIdFromApi.mockReset();
  mocks.fetchListingByIdFromApi.mockResolvedValue({
    ok: true,
    listing: { status: 'draft', updatedAt: '2026-12-14T09:00:00.000Z' },
  });
  mocks.show.mockReset();
  setMediaDraftItems.mockClear();
  setErrors.mockClear();
  setErrorMsg.mockClear();
  navigationReplace.mockClear();
  fakeQueue.reset.mockClear();
});

describe('sell resume honest state', () => {
  it('risk_pending resume: shows under review with zero writes — retry does not loop', async () => {
    // Session 1 landed the create as 'risk_pending' (held by risk) and the
    // attach failed; the linkage persisted with that status. Session 2 taps
    // Publish: the fresh read sees the hold, so NOTHING may be written —
    // the attach route and the status transition both refuse a held row.
    seedLinkedDraft('risk_pending');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'risk_pending', updatedAt: '2026-12-14T09:00:00.000Z' },
    });

    const { result } = renderHook();
    await act(async () => {
      await result.current.handlePublish();
    });

    // The honest outcome surface, stated per status.
    expect(navigationReplace).toHaveBeenCalledWith(
      'ListingSuccess',
      expect.objectContaining({ listingId: 'listing_9', status: 'risk_pending' }),
    );
    // Zero status PATCH writes — and zero media writes either.
    expect(mocks.patchListingOnApi).not.toHaveBeenCalled();
    expect(mocks.executePublication).not.toHaveBeenCalled();
    // No error copy — the row is not failed, it is held; the outcome screen
    // says so. The draft is cleared so the linkage cannot outlive the row.
    expect(errorCopyCalls()).toHaveLength(0);
    expect(mocks.storeState.sellDraft).toEqual({});

    // Retry does not loop: the old failure copy ("Tap Publish to retry
    // attaching media") invited a retry that 409ed forever. With the hold
    // stated, a retry — modelled as the fresh session the replace() leads
    // to, re-reading the same linked row — takes the identical zero-write
    // honest path: no accumulating writes, no error copy.
    seedLinkedDraft('risk_pending');
    setErrorMsg.mockClear();
    navigationReplace.mockClear();
    const retry = renderHook();
    await act(async () => {
      await retry.result.current.handlePublish();
    });
    expect(mocks.patchListingOnApi).not.toHaveBeenCalled();
    expect(mocks.executePublication).not.toHaveBeenCalled();
    expect(errorCopyCalls()).toHaveLength(0);
    expect(navigationReplace).toHaveBeenCalledWith(
      'ListingSuccess',
      expect.objectContaining({ listingId: 'listing_9', status: 'risk_pending' }),
    );
  });

  it('scheduled resume: routes to the queued outcome without a 409', async () => {
    // A scheduled row has no owner transitions at all — the sweep owns
    // activation — and the attach route refuses it. The resume must not
    // write into either; the outcome surface states the queue.
    seedLinkedDraft('scheduled');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'scheduled', updatedAt: '2026-12-14T09:00:00.000Z' },
    });

    const { result } = renderHook();
    await act(async () => {
      await result.current.handlePublish();
    });

    expect(navigationReplace).toHaveBeenCalledWith(
      'ListingSuccess',
      expect.objectContaining({ listingId: 'listing_9', status: 'scheduled' }),
    );
    expect(mocks.patchListingOnApi).not.toHaveBeenCalled();
    expect(mocks.executePublication).not.toHaveBeenCalled();
    expect(errorCopyCalls()).toHaveLength(0);
  });

  it('resumed draft row: the activation PATCH carries the fresh expectedUpdatedAt', async () => {
    // The resumable path still works — and the PATCH now carries the
    // concurrency token the resume read, so a row edited elsewhere 409s
    // instead of being silently overwritten.
    seedLinkedDraft('draft');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'draft', updatedAt: '2026-12-14T10:30:00.000Z' },
    });
    mocks.executePublication.mockResolvedValue({
      ok: true,
      listingId: 'listing_9',
      status: 'draft',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'draft',
        attachedAssetIds: ['a1'],
        uploadedMediaByAssetId: { a1: 'https://cdn.example/a1.jpg' },
        uploadedFinalizationByAssetId: { a1: 'fin_a1' },
        coverImageUrl: 'https://cdn.example/a1.jpg',
      }),
    });
    mocks.patchListingOnApi.mockResolvedValue({ status: 'active' });

    const { result } = renderHook();
    await act(async () => {
      await result.current.handlePublish();
    });

    expect(mocks.fetchListingByIdFromApi).toHaveBeenCalledWith('listing_9');
    expect(mocks.patchListingOnApi).toHaveBeenCalledWith(
      'listing_9',
      expect.objectContaining({
        status: 'active',
        expectedUpdatedAt: '2026-12-14T10:30:00.000Z',
      }),
    );
    expect(navigationReplace).toHaveBeenCalledWith(
      'ListingSuccess',
      expect.objectContaining({ listingId: 'listing_9' }),
    );
  });

  it('LISTING_STALE on the resumed PATCH: rebase prompt, draft kept — never a silent overwrite', async () => {
    // The row moved between the resume read and the write (another
    // device/session edited it). The write must refuse, the seller must be
    // told to rebase, and the local draft (their work) must survive.
    seedLinkedDraft('draft');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'draft', updatedAt: '2026-12-14T10:30:00.000Z' },
    });
    mocks.executePublication.mockResolvedValue({
      ok: true,
      listingId: 'listing_9',
      status: 'draft',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'draft',
      }),
    });
    mocks.patchListingOnApi.mockRejectedValue(
      new ApiRequestError(
        'Request failed (409) for https://api.thryftverse.test/listings/listing_9',
        409,
        {
          ok: false,
          error: 'Listing was modified since it was loaded',
          code: 'LISTING_STALE',
        },
      ),
    );

    const { result } = renderHook();
    await act(async () => {
      await result.current.handlePublish();
    });

    // A rebase prompt — the transport line never reaches the seller.
    const messages = errorCopyCalls();
    expect(messages.length).toBeGreaterThan(0);
    for (const msg of messages) {
      expect(msg).not.toMatch(TRANSPORT_LINE);
    }
    expect(messages.join(' ')).toContain('changed while you were editing');
    // No silent overwrite: no navigation, and the local draft survives so
    // the seller's work is not lost.
    expect(navigationReplace).not.toHaveBeenCalled();
    expect(
      (mocks.storeState.sellDraft as { serverListingId?: string }).serverListingId,
    ).toBe('listing_9');
  });

  it('LISTING_INVALID_TRANSITION race: server text, no transport line, no false retry-attach appendage', async () => {
    // The row moved into a state that refuses the transition between the
    // resume read and the PATCH. The server's own reason stands; the
    // "Tap Publish to retry attaching media" appendage is false here (the
    // media step succeeded — retrying the same write 409s again).
    seedLinkedDraft('draft');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'draft', updatedAt: '2026-12-14T10:30:00.000Z' },
    });
    mocks.executePublication.mockResolvedValue({
      ok: true,
      listingId: 'listing_9',
      status: 'draft',
      context: makeContext({
        listingId: 'listing_9',
        listingCreated: true,
        stage: 'completed',
        listingStatus: 'draft',
      }),
    });
    mocks.patchListingOnApi.mockRejectedValue(
      new ApiRequestError(
        'Request failed (409) for https://api.thryftverse.test/listings/listing_9',
        409,
        {
          ok: false,
          error: 'Transition draft -> active is not allowed',
          code: 'LISTING_INVALID_TRANSITION',
        },
      ),
    );

    const { result } = renderHook();
    await act(async () => {
      await result.current.handlePublish();
    });

    const messages = errorCopyCalls();
    expect(messages.length).toBeGreaterThan(0);
    for (const msg of messages) {
      expect(msg).not.toMatch(TRANSPORT_LINE);
      expect(msg).not.toContain('retry attaching media');
    }
    expect(messages.join(' ')).toContain('not allowed');
    expect(navigationReplace).not.toHaveBeenCalled();
  });

  it('handleSaveDraft on a risk_pending row refuses honestly and writes nothing', async () => {
    seedLinkedDraft('risk_pending');
    mocks.fetchListingByIdFromApi.mockResolvedValue({
      ok: true,
      listing: { status: 'risk_pending', updatedAt: '2026-12-14T09:00:00.000Z' },
    });

    const { result } = renderHook();
    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.handleSaveDraft();
    });

    expect(saved).toBe(false);
    expect(mocks.patchListingOnApi).not.toHaveBeenCalled();
    expect(mocks.executePublication).not.toHaveBeenCalled();
    const messages = errorCopyCalls();
    expect(messages.join(' ')).toContain('under review');
    for (const msg of messages) {
      expect(msg).not.toMatch(TRANSPORT_LINE);
    }
    // The local draft survives — the seller may await the review or manage
    // the listing elsewhere; nothing is cleared by a refusal.
    expect(
      (mocks.storeState.sellDraft as { serverListingId?: string }).serverListingId,
    ).toBe('listing_9');
  });
});